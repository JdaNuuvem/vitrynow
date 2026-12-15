"use client";

import "./cobranca.css";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Button } from "@/shared/design/components";
import { Modal } from "@/shared/ui/Modal";
import { formatDay } from "../gestao/businessModel";
import type { PlatformChallenge } from "../platformApi";
import { usePlatform } from "../PlatformShell";
import { usePlatformResource } from "../usePlatformResource";
import { billingApi, type CourtesyDraft } from "./billingApi";
import { addYearsInput, courtesyUntilFromInput, todayInput } from "./billingModel";

/** Dia seguinte a "AAAA-MM-DD" (a cortesia termina depois de hoje e depois do período já pago). */
function nextDay(day: string): string {
  const date = new Date(`${day}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

/**
 * CONCEDER CORTESIA (só ADMIN): a loja fica no plano escolhido, sem cobrança, até a data escolhida (até 5 anos). Vale para loja em teste
 * ou ativa; nunca encurta o período já pago (a API confere). Não registra pagamento. Motivo obrigatório, código por e-mail e senha.
 */
export function CourtesyDialog({ storeId, storeName, currentPlanCode, periodEnd, onClose, onDone }: {
  storeId: string; storeName: string; currentPlanCode: string | null; periodEnd: string | null; onClose: () => void; onDone: (message: string) => void;
}) {
  const { request } = usePlatform();
  const plans = usePlatformResource(billingApi.plans);
  const choices = useMemo(() => (plans.data?.plans ?? []).filter((p) => p.active), [plans.data]);
  const today = todayInput();
  const paidEndDay = periodEnd && Date.parse(periodEnd) > Date.now() ? todayInput(new Date(periodEnd)) : null;
  const minDay = nextDay(paidEndDay && paidEndDay > today ? paidEndDay : today);
  const maxDay = addYearsInput(today, 5);
  const [planCode, setPlanCode] = useState("");
  const [untilDay, setUntilDay] = useState("");
  const [draft, setDraft] = useState<CourtesyDraft | null>(null);
  const [challenge, setChallenge] = useState<PlatformChallenge | null>(null);
  const [verified, setVerified] = useState(false);
  const [password, setPassword] = useState("");
  const [resendSeconds, setResendSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);
  const close = () => { if (!running.current) onClose(); };
  const plan = choices.find((p) => p.code === planCode) ?? null;

  useEffect(() => {
    if (planCode || !choices.length) return;
    setPlanCode((choices.find((p) => p.code === currentPlanCode) ?? choices[choices.length - 1]).code);
  }, [choices, currentPlanCode, planCode]);
  useEffect(() => {
    if (!resendSeconds) return;
    const timer = window.setTimeout(() => setResendSeconds((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendSeconds]);

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = String(new FormData(event.currentTarget).get("reason") ?? "").trim();
    if (!plan) return setError("Escolha o plano.");
    if (!untilDay || untilDay < minDay || untilDay > maxDay) return setError(`Escolha uma data entre ${formatDay(courtesyUntilFromInput(minDay))} e ${formatDay(courtesyUntilFromInput(maxDay))}.`);
    if (reason.length < 5) return setError("Escreva o motivo com pelo menos cinco caracteres.");
    setError(null);
    setDraft({ planCode: plan.code, until: courtesyUntilFromInput(untilDay), reason });
  }

  async function sendCode() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    const result = await request(billingApi.challenge);
    if (result.ok) {
      setChallenge(result.data);
      setVerified(false);
      setResendSeconds(60);
    } else setError(result.error);
    running.current = false;
    setBusy(false);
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
        const checked = await request(() => billingApi.verify(challenge.challengeId, String(fields.get("code") ?? "")));
        if (!checked.ok) {
          setError(checked.error);
          if (["MFA_LOCKED", "MFA_EXPIRED"].includes(checked.code ?? "")) setChallenge(null);
          return;
        }
        setVerified(true);
      }
      const result = await request(() => billingApi.grantCourtesy(storeId, draft, password, challenge.challengeId));
      setPassword("");
      if (result.ok) {
        onDone(`Cortesia concedida: plano ${plan?.name ?? draft.planCode} sem cobrança até ${formatDay(result.data.currentPeriodEnd)}.`);
        return;
      }
      // O comprovante do código é de uso único: depois de qualquer recusa da cortesia, pede um código novo.
      setVerified(false);
      setChallenge(null);
      setError(result.error);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return <Modal open onClose={close} labelledBy="platform-courtesy-title" width={560} closeOnScrim={false}>
    <div className="platform-dialog">
      <header><h2 id="platform-courtesy-title">{draft ? "Confirmar cortesia" : "Conceder cortesia"}</h2><p>{storeName}</p></header>
      {!draft ? <form className="platform-form" onSubmit={review}>
        <p className="platform-muted">A loja fica no plano escolhido, sem cobrança, até o fim do dia escolhido (no máximo 5 anos). Vale para loja em teste ou ativa; não registra pagamento nem gera comissão.</p>
        {paidEndDay && <p className="platform-muted">Período já pago até {formatDay(periodEnd)}: a cortesia precisa terminar depois disso.</p>}
        {plans.error && <p className="platform-message platform-message--error" role="alert">{plans.error}</p>}
        <div className="platform-form__pair">
          <label className="platform-field">Plano<select value={planCode} onChange={(e) => setPlanCode(e.target.value)} required disabled={plans.loading}>
            {plans.loading && <option value="">Carregando…</option>}
            {choices.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
          </select></label>
          <label className="platform-field">Sem cobrança até<input type="date" required min={minDay} max={maxDay} value={untilDay} onChange={(e) => setUntilDay(e.target.value)} /></label>
        </div>
        <label className="platform-field">Motivo<textarea name="reason" rows={2} minLength={5} maxLength={300} required placeholder="Ex.: loja parceira de lançamento, combinado com a diretoria" /></label>
        {error && <p className="platform-message platform-message--error" role="alert">{error}</p>}
        <div className="platform-actions"><Button type="button" onClick={close}>Cancelar</Button><Button type="submit" variant="primary" disabled={!plan}>Revisar cortesia</Button></div>
      </form> : <form className="platform-form" onSubmit={confirm}>
        <dl className="platform-details" aria-label="Resumo da cortesia">
          <div><dt>Plano</dt><dd>{plan?.name ?? draft.planCode}</dd></div>
          <div><dt>Sem cobrança até</dt><dd>{formatDay(draft.until)}</dd></div>
          <div><dt>Motivo</dt><dd>{draft.reason}</dd></div>
        </dl>
        {challenge && !verified && <label className="platform-field">Código enviado para {challenge.maskedEmail}
          <input key={challenge.challengeId} name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required disabled={busy} />
        </label>}
        {challenge && <label className="platform-field">Sua senha
          <input name="password" type="password" autoComplete="current-password" required maxLength={200} disabled={busy} value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>}
        {error && <p className="platform-message platform-message--error" role="alert">{error}</p>}
        {(!challenge || !verified) && <Button variant={challenge ? "quiet" : "secondary"} disabled={busy || resendSeconds > 0} type="button" onClick={() => void sendCode()}>
          {resendSeconds > 0 ? `Novo código em ${resendSeconds}s` : challenge ? "Reenviar código" : "Enviar código de segurança"}
        </Button>}
        <div className="platform-actions">
          <Button type="button" disabled={busy} onClick={() => { setDraft(null); setChallenge(null); setVerified(false); setError(null); }}>Voltar</Button>
          {challenge && <Button type="submit" variant="primary" busy={busy}>Conceder cortesia</Button>}
        </div>
      </form>}
    </div>
  </Modal>;
}
