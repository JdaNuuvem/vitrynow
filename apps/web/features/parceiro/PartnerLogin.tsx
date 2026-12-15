"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/shared/design/components";
import { PartnerAuthFrame } from "./PartnerAuthFrame";
import { portalApi, type PartnerChallenge } from "./portalApi";

// ENTRADA DO PARCEIRO (/parceiro/entrar): e-mail e senha → código enviado por e-mail. Sem app autenticador (decisão de 14/12/2026).

const RESTART = ["MFA_LOCKED", "MFA_EXPIRED"];
const WRONG_PASSWORD = "E-mail ou senha incorretos. Confira e tente de novo.";

export function PartnerLogin() {
  const router = useRouter();
  const [challenge, setChallenge] = useState<PartnerChallenge | null>(null);
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  function restart(message: string | null = null) {
    setChallenge(null);
    setError(message);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    submitting.current = true;
    setBusy(true);
    setError(null);
    if (!challenge) {
      const result = await portalApi.login(email.trim(), String(fields.get("password") ?? ""));
      form.reset();
      if (result.ok) setChallenge(result.data);
      else setError(result.status === 401 ? WRONG_PASSWORD : result.error);
    } else {
      const result = await portalApi.verify(challenge.challengeId, String(fields.get("code") ?? ""));
      if (result.ok) {
        router.replace("/parceiro");
        return;
      }
      // 401 aqui = a equipe tirou o acesso entre a senha e o código: volta ao começo.
      if (result.status === 401) restart(WRONG_PASSWORD);
      else if (RESTART.includes(result.code ?? "")) restart(result.error);
      else setError(result.error);
    }
    setBusy(false);
    submitting.current = false;
  }

  return <PartnerAuthFrame>
    <header>
      <h1>{challenge ? "Confirme sua entrada" : "Entrar"}</h1>
      <p>{challenge ? `Digite o código enviado para ${challenge.maskedEmail}.` : "Veja as lojas que você indicou e acompanhe suas comissões."}</p>
    </header>
    <form key={challenge?.challengeId ?? "login"} className="platform-form" onSubmit={submit} aria-busy={busy}>
      {!challenge ? <>
        <label className="platform-field">E-mail
          <input type="email" name="email" autoComplete="username" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} required />
        </label>
        <label className="platform-field">Senha
          <input type="password" name="password" autoComplete="current-password" maxLength={200} required />
        </label>
      </> : <label className="platform-field">Código de segurança
        <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required autoFocus />
      </label>}
      {error && <p className="platform-message platform-message--error" role="alert">{error}</p>}
      <Button variant="primary" type="submit" busy={busy}>{busy ? "Aguarde…" : challenge ? "Entrar" : "Continuar"}</Button>
      {challenge
        ? <Button variant="quiet" disabled={busy} onClick={() => restart()}>Voltar e entrar de novo</Button>
        : <Link className="partner-auth__link" href="/parceiro/esqueci">Esqueci a senha</Link>}
    </form>
  </PartnerAuthFrame>;
}
