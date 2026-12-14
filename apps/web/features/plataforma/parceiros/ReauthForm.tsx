"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { HttpResult } from "@/core/http/HttpClient";
import { Button } from "@/shared/design/components";
import type { PlatformChallenge } from "../platformApi";
import { usePlatform } from "../PlatformShell";
import { partnersApi, type ReauthPurpose } from "./partnersApi";

type Failure = Extract<HttpResult<unknown>, { ok: false }>;

/**
 * Etapa de CONFIRMAÇÃO das mudanças de parceiros: resumo → código por e-mail + a própria senha → `submit`. Mesmas regras dos outros
 * diálogos da plataforma: código gasto ou vencido pede outro sem esperar o reenvio; senha errada mantém o código.
 * `onFailure` devolve `true` quando a tela tratou a recusa (ex.: o total do pagamento mudou e volta para a revisão).
 * `retrySafe`: a operação tem chave de idempotência; erro 5xx trava o "Voltar" e pede para repetir a MESMA confirmação (`onUncertain` avisa o
 * diálogo para também não fechar: fechar e abrir de novo criaria outra chave e poderia registrar o dinheiro duas vezes).
 */
export function ReauthForm<T>({ purpose, summary, confirmLabel, danger, onBack, submit, onSuccess, onFailure, retrySafe, onUncertain }: {
  purpose: ReauthPurpose;
  summary: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  onBack: () => void;
  submit: (password: string, challengeId: string) => Promise<HttpResult<T>>;
  onSuccess: (data: T) => void;
  onFailure?: (failure: Failure) => boolean;
  retrySafe?: boolean;
  onUncertain?: () => void;
}) {
  const { request } = usePlatform();
  const [challenge, setChallenge] = useState<PlatformChallenge | null>(null);
  const [verified, setVerified] = useState(false);
  const [password, setPassword] = useState("");
  const [resendSeconds, setResendSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);

  useEffect(() => {
    if (!resendSeconds) return;
    const timer = window.setTimeout(() => setResendSeconds((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendSeconds]);

  const dropChallenge = () => { setVerified(false); setChallenge(null); setResendSeconds(0); };

  async function sendCode() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    const result = await request(() => partnersApi.challenge(purpose));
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
    if (!challenge || running.current) return;
    const fields = new FormData(event.currentTarget);
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      if (!verified) {
        const checked = await request(() => partnersApi.verify(challenge.challengeId, String(fields.get("code") ?? "")));
        if (!checked.ok) {
          setError(checked.error);
          if (["MFA_LOCKED", "MFA_EXPIRED"].includes(checked.code ?? "")) dropChallenge();
          return;
        }
        setVerified(true);
      }
      const result = await request(() => submit(password, challenge.challengeId));
      setPassword("");
      if (result.ok) {
        running.current = false;
        onSuccess(result.data);
        return;
      }
      // O código já foi gasto (ou venceu): a próxima tentativa pede outro, sem esperar o intervalo de reenvio.
      if (result.code !== "REAUTH_FAILED") dropChallenge();
      if (onFailure?.(result)) return;
      if (retrySafe && result.status >= 500) {
        setUncertain(true);
        onUncertain?.();
        setError("O registro ainda não foi confirmado. Peça um código novo e confirme de novo: o sistema consulta ou conclui o MESMO registro.");
      } else setError(result.error);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return <form className="platform-form" onSubmit={confirm}>
    {summary}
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
      <Button disabled={busy || uncertain} onClick={onBack}>Voltar</Button>
      {challenge && <Button type="submit" variant={danger ? "danger" : "primary"} busy={busy}>{confirmLabel}</Button>}
    </div>
  </form>;
}
