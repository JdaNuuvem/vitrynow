"use client";

import { PLATFORM_ROLES, type PlatformRoleName, type PlatformTeamMember } from "@meucardapio/shared-types";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { HttpResult } from "@/core/http/HttpClient";
import { Button } from "@/shared/design/components";
import { Modal } from "@/shared/ui/Modal";
import type { PlatformChallenge } from "../platformApi";
import { usePlatform } from "../PlatformShell";
import { teamApi } from "./teamApi";
import {
  actionHint,
  actionsFor,
  actionTitle,
  linkSentMessage,
  NEEDS_REASON,
  REASON_PLACEHOLDER,
  ROLE_HINT,
  ROLE_LABEL,
  type TeamAction,
} from "./teamModel";

type Draft =
  | { action: "invite"; email: string; role: PlatformRoleName }
  | { action: "role"; role: PlatformRoleName }
  | { action: "password_link" }
  | { action: "disable" | "enable" | "reset_2fa"; reason: string };
type Step = TeamAction | "invite";

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * Mudança na equipe (só ADMIN): escolher o que fazer → preencher (papel, motivo, e-mail) → confirmar com o código do e-mail e a
 * própria senha. `member` null = convite de pessoa nova.
 */
export function TeamActionDialog({ member, onClose, onDone }: {
  member: PlatformTeamMember | null; onClose: () => void; onDone: (message: string) => void;
}) {
  const { request } = usePlatform();
  const [step, setStep] = useState<Step | null>(member ? null : "invite");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [prefill, setPrefill] = useState<Draft | null>(null); // volta da confirmação com o que já foi digitado
  const [challenge, setChallenge] = useState<PlatformChallenge | null>(null);
  const [verified, setVerified] = useState(false);
  const [password, setPassword] = useState("");
  const [resendSeconds, setResendSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);
  const close = () => { if (!running.current) onClose(); };

  useEffect(() => {
    if (!resendSeconds) return;
    const timer = window.setTimeout(() => setResendSeconds((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendSeconds]);

  function choose(action: TeamAction) {
    setError(null);
    setStep(action);
    if (action === "password_link") setDraft({ action });
  }

  function back() {
    setError(null);
    setChallenge(null);
    setVerified(false);
    setPassword("");
    if (draft && draft.action !== "password_link") { setPrefill(draft); setDraft(null); }
    else if (member) { setDraft(null); setPrefill(null); setStep(null); }
    else onClose();
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!step) return;
    const fields = new FormData(event.currentTarget);
    const role = String(fields.get("role") ?? "") as PlatformRoleName;
    const reason = String(fields.get("reason") ?? "").trim();
    if (step === "invite") {
      const email = String(fields.get("email") ?? "").trim().toLowerCase();
      if (!EMAIL.test(email)) return setError("Informe um e-mail válido.");
      if (!PLATFORM_ROLES.includes(role)) return setError("Escolha o papel.");
      setDraft({ action: "invite", email, role });
    } else if (step === "role") {
      if (!PLATFORM_ROLES.includes(role) || role === member?.role) return setError("Escolha um papel diferente do atual.");
      setDraft({ action: "role", role });
    } else if (step === "disable" || step === "enable" || step === "reset_2fa") {
      if (reason.length < 5) return setError("Escreva o motivo com pelo menos cinco caracteres.");
      setDraft({ action: step, reason });
    }
    setError(null);
  }

  async function sendCode() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    const result = await request(teamApi.challenge);
    if (result.ok) {
      setChallenge(result.data);
      setVerified(false);
      setResendSeconds(60);
    } else setError(result.error);
    running.current = false;
    setBusy(false);
  }

  async function run(current: Draft, proof: string): Promise<HttpResult<string>> {
    const id = member?.id ?? "";
    const email = member?.email ?? "";
    const as = <T,>(result: HttpResult<T>, message: (data: T) => string): HttpResult<string> =>
      result.ok ? { ok: true, data: message(result.data) } : result;
    switch (current.action) {
      case "invite":
        return as(await request(() => teamApi.invite(current.email, current.role, password, proof)),
          (data) => linkSentMessage(current.email, data.emailSent, true));
      case "role":
        return as(await request(() => teamApi.changeRole(id, current.role, password, proof)),
          () => `${email} agora é ${ROLE_LABEL[current.role]}.`);
      case "password_link":
        return as(await request(() => teamApi.passwordLink(id, password, proof)),
          (data) => linkSentMessage(email, data.emailSent, data.purpose === "invite"));
      case "disable":
        return as(await request(() => teamApi.disable(id, current.reason, password, proof)),
          () => `${email} está sem acesso. As sessões abertas foram encerradas.`);
      case "enable":
        return as(await request(() => teamApi.enable(id, current.reason, password, proof)),
          (data) => data.needsLink ? `${email} tem acesso de novo. Ainda falta criar a senha: use “Reenviar convite”.` : `${email} tem acesso de novo.`);
      case "reset_2fa":
        return as(await request(() => teamApi.resetApp(id, current.reason, password, proof)),
          () => `App autenticador de ${email} zerado. Na próxima entrada aparece um QR novo para ler.`);
    }
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || !challenge || running.current) return;
    const fields = new FormData(event.currentTarget);
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      if (!verified) {
        const checked = await request(() => teamApi.verify(challenge.challengeId, String(fields.get("code") ?? "")));
        if (!checked.ok) {
          setError(checked.error);
          if (["MFA_LOCKED", "MFA_EXPIRED"].includes(checked.code ?? "")) { setChallenge(null); setResendSeconds(0); }
          return;
        }
        setVerified(true);
      }
      const result = await run(draft, challenge.challengeId);
      setPassword("");
      if (result.ok) {
        running.current = false;
        onDone(result.data);
        return;
      }
      // O código já foi gasto (ou venceu): a próxima tentativa pede outro, sem esperar o intervalo de reenvio.
      if (result.code !== "REAUTH_FAILED") {
        setVerified(false);
        setChallenge(null);
        setResendSeconds(0);
      }
      setError(result.error);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  const title = step === "invite" ? "Convidar para a equipe" : step && member ? actionTitle(step, member) : "Gerenciar acesso";
  return <Modal open onClose={close} labelledBy="platform-team-title" width={520} closeOnScrim={false}>
    <div className="platform-dialog">
      <header><h2 id="platform-team-title">{title}</h2>{member && <p>{member.email}</p>}</header>

      {!step && member && <div className="tm-choices">
        {actionsFor(member).map((action) => <div key={action} className="tm-choice">
          <Button variant={action === "disable" ? "danger" : "secondary"} onClick={() => choose(action)}>{actionTitle(action, member)}</Button>
          <p>{actionHint(action, member)}</p>
        </div>)}
        <div className="platform-actions"><Button onClick={close}>Fechar</Button></div>
      </div>}

      {step && !draft && <form className="platform-form" onSubmit={review} noValidate>
        {step === "invite" && <>
          <p className="platform-muted">A pessoa recebe um link por e-mail para criar a própria senha. Na primeira entrada ela liga o app autenticador.</p>
          <label className="platform-field">E-mail<input name="email" type="email" autoComplete="off" maxLength={200} required
            defaultValue={prefill?.action === "invite" ? prefill.email : undefined} /></label>
        </>}
        {(step === "invite" || step === "role") && <RoleChoice
          initial={prefill && "role" in prefill ? prefill.role : step === "role" && member?.role === "SUPPORT" ? "ADMIN" : "SUPPORT"}
          current={step === "role" ? member?.role : undefined} />}
        {step !== "invite" && step !== "role" && member && <p className="platform-muted">{actionHint(step, member)}</p>}
        {NEEDS_REASON.includes(step as TeamAction) && <label className="platform-field">Motivo
          <textarea name="reason" rows={2} minLength={5} maxLength={300} required placeholder={REASON_PLACEHOLDER[step as TeamAction]}
            defaultValue={prefill && "reason" in prefill ? prefill.reason : undefined} />
        </label>}
        {error && <p className="platform-message platform-message--error" role="alert">{error}</p>}
        <div className="platform-actions"><Button onClick={back}>{member ? "Voltar" : "Cancelar"}</Button><Button type="submit" variant="primary">Continuar</Button></div>
      </form>}

      {draft && <form className="platform-form" onSubmit={confirm}>
        <dl className="platform-details" aria-label="Resumo da mudança">
          <div><dt>Pessoa</dt><dd>{draft.action === "invite" ? draft.email : member?.email}</dd></div>
          <div><dt>O que muda</dt><dd>{summary(draft, member)}</dd></div>
          {"reason" in draft && <div><dt>Motivo</dt><dd>{draft.reason}</dd></div>}
        </dl>
        {challenge && !verified && <label className="platform-field">Código enviado para {challenge.maskedEmail}
          <input key={challenge.challengeId} name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required disabled={busy} />
        </label>}
        {challenge && <label className="platform-field">Sua senha
          <input name="password" type="password" autoComplete="current-password" required maxLength={200} disabled={busy} value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>}
        {error && <p className="platform-message platform-message--error" role="alert">{error}</p>}
        {(!challenge || !verified) && <Button variant={challenge ? "quiet" : "secondary"} disabled={busy || resendSeconds > 0} onClick={() => void sendCode()}>
          {resendSeconds > 0 ? `Novo código em ${resendSeconds}s` : challenge ? "Reenviar código" : "Enviar código de segurança"}
        </Button>}
        <div className="platform-actions">
          <Button disabled={busy} onClick={back}>Voltar</Button>
          {challenge && <Button type="submit" variant={draft.action === "disable" ? "danger" : "primary"} busy={busy}>Confirmar</Button>}
        </div>
      </form>}
    </div>
  </Modal>;
}

function RoleChoice({ initial, current }: { initial: PlatformRoleName; current?: PlatformRoleName }) {
  return <fieldset className="tm-roles">
    <legend>Papel</legend>
    {PLATFORM_ROLES.map((role) => <label key={role} className="tm-role">
      <input type="radio" name="role" value={role} defaultChecked={role === initial} disabled={role === current} />
      <span><strong>{ROLE_LABEL[role]}{role === current ? " (atual)" : ""}</strong><small>{ROLE_HINT[role]}</small></span>
    </label>)}
  </fieldset>;
}

function summary(draft: Draft, member: PlatformTeamMember | null): string {
  switch (draft.action) {
    case "invite":
      return `Convite como ${ROLE_LABEL[draft.role]}`;
    case "role":
      return `${member ? ROLE_LABEL[member.role] : "?"} → ${ROLE_LABEL[draft.role]}`;
    default:
      return member ? actionTitle(draft.action, member) : "";
  }
}
