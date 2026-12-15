"use client";

import { useState, type FormEvent } from "react";
import type { PendingTwoFactor } from "../hooks/useLogin";

// Segunda etapa da entrada: o código do app (ou do e-mail), ou um código de recuperação para quem perdeu o celular.
export function TwoFactorLoginStep({ pending, loading, error, info, onCode, onEmail, onBack }: {
  pending: PendingTwoFactor;
  loading: boolean;
  error: string | null;
  info: string | null;
  onCode: (code: string, kind: "code" | "recovery") => void;
  onEmail: () => void;
  onBack: () => void;
}) {
  const [recovery, setRecovery] = useState(false);
  const [code, setCode] = useState("");
  const ready = recovery ? code.replace(/[^A-Za-z0-9]/g, "").length >= 8 : /^\d{6}$/.test(code);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (ready && !loading) onCode(code.trim(), recovery ? "recovery" : "code");
  }
  function switchMode() {
    setRecovery((value) => !value);
    setCode("");
  }

  const hint = recovery
    ? "Digite um dos códigos de recuperação que você guardou ao ativar a verificação, como ABCD-2345. Cada código só vale uma vez."
    : info
      ? "Digite o código que chegou por e-mail."
      : pending.method === "APP"
        ? "Abra o app autenticador no celular, como o Google Authenticator ou o Authy. Digite os 6 números que aparecem para a Vitry."
        : `Digite o código de 6 números que enviamos para ${pending.maskedEmail}.`;

  return (
    <form onSubmit={handleSubmit} className="auth__form">
      <p className="auth__text" id="login-code-hint">{hint}</p>
      {info && !recovery && <p className="auth__ok" role="status">{info}</p>}
      <label className="auth__field">
        {recovery ? "Código de recuperação" : "Código de 6 números"}
        <input
          className="auth__input auth__input--code"
          autoFocus
          required
          autoComplete="one-time-code"
          aria-describedby="login-code-hint"
          inputMode={recovery ? "text" : "numeric"}
          maxLength={recovery ? 20 : 6}
          placeholder={recovery ? "ABCD-2345" : "000000"}
          value={code}
          onChange={(e) => setCode(recovery ? e.target.value.toUpperCase() : e.target.value.replace(/\D/g, ""))}
        />
      </label>
      {error && <p className="auth__error" role="alert">{error}</p>}
      <button className="auth__button" type="submit" disabled={loading || !ready}>{loading ? "Conferindo..." : "Entrar"}</button>
      <div className="auth__two-factor-links">
        {!recovery && <button type="button" className="auth__link-button" onClick={onEmail}>{pending.method === "APP" ? "Estou sem o celular. Quero receber o código por e-mail" : "Não chegou? Reenviar código"}</button>}
        <button type="button" className="auth__link-button" onClick={switchMode}>{recovery ? "Usar o código de 6 números" : "Usar um código de recuperação"}</button>
        <button type="button" className="auth__link-button" onClick={onBack}>Voltar e entrar com outra conta</button>
      </div>
    </form>
  );
}
