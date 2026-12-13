"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import type { PlatformVerifyResult } from "@meucardapio/shared-types";
import { Button } from "@/shared/design/components";
import { ThemeControls } from "@/shared/design/ThemeControls";
import { QrSvg } from "@/shared/ui/QrSvg";
import { VitryBrand } from "@/shared/ui/VitryBrand";
import { platformApi, type PlatformChallenge } from "./platformApi";

// Entrada da equipe em TRÊS etapas (13/12/2026, back-office aberto à internet): senha → código do e-mail → código do app autenticador.
// Na primeira entrada a terceira etapa mostra o QR para ligar o app; o primeiro código confirma.
type Step = { kind: "password" } | { kind: "email"; challenge: PlatformChallenge } | ({ kind: "app" } & PlatformVerifyResult);

const RESTART_EMAIL = ["MFA_LOCKED", "MFA_EXPIRED"];
const RESTART_APP = ["TWO_FACTOR_LOCKED", "TWO_FACTOR_TICKET_EXPIRED"];

const HEADINGS: Record<"password" | "email" | "totp" | "totp_setup", string> = {
  password: "Área da plataforma",
  email: "Confirme sua entrada",
  totp: "Código do app autenticador",
  totp_setup: "Ligue o app autenticador",
};

export function PlatformLogin() {
  const router = useRouter();
  const [step, setStep] = useState<Step>({ kind: "password" });
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  function restart(message: string | null = null) {
    setStep({ kind: "password" });
    setError(message);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const code = String(fields.get("code") ?? "");
    submitting.current = true;
    setBusy(true);
    setError(null);
    if (step.kind === "password") {
      const result = await platformApi.login(email.trim(), String(fields.get("password") ?? ""));
      form.reset();
      if (result.ok) setStep({ kind: "email", challenge: result.data });
      else setError(result.error);
    } else if (step.kind === "email") {
      const result = await platformApi.verifyLogin(step.challenge.challengeId, code);
      if (result.ok) setStep({ kind: "app", ...result.data });
      else if (RESTART_EMAIL.includes(result.code ?? "")) restart(result.error);
      else setError(result.error);
    } else {
      const result = await platformApi.confirmTotp(step.ticket, code);
      if (result.ok) {
        form.reset();
        router.replace("/plataforma");
        return;
      }
      if (RESTART_APP.includes(result.code ?? "")) restart(result.error);
      else setError(result.error);
    }
    setBusy(false);
    submitting.current = false;
  }

  const stage = step.kind === "app" ? step.step : step.kind;
  const formKey = step.kind === "password" ? "login" : step.kind === "email" ? step.challenge.challengeId : step.ticket;
  return <main className="platform-auth">
    <div className="platform-auth__theme"><ThemeControls compact /></div>
    <section className="platform-panel platform-auth__card">
      <VitryBrand />
      <header><h1>{HEADINGS[stage]}</h1>
        {stage === "password" && <p>Acesso da equipe Vitry.</p>}
        {step.kind === "email" && <p>Digite o código enviado para {step.challenge.maskedEmail}.</p>}
        {stage === "totp" && <p>Abra o app autenticador e digite o código de 6 números da conta Vitry Plataforma.</p>}
        {stage === "totp_setup" && <p>A equipe entra com um app autenticador (Google Authenticator, Microsoft Authenticator, Authy ou o gerenciador de senhas do celular). Leia o QR com o app e digite o código que ele mostrar.</p>}
      </header>
      {step.kind === "app" && step.step === "totp_setup" && <div className="platform-auth__totp">
        <div className="platform-auth__qr"><QrSvg value={step.otpauthUrl} size={184} label="QR para o app autenticador" /></div>
        <p className="platform-auth__key">Sem câmera? Digite a chave no app: <code>{step.secret.match(/.{1,4}/g)?.join(" ")}</code></p>
      </div>}
      <form key={formKey} className="platform-form" onSubmit={submit} aria-busy={busy}>
        {stage === "password" ? <>
          <label className="platform-field">E-mail
            <input type="email" name="email" autoComplete="username" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} required />
          </label>
          <label className="platform-field">Senha
            <input type="password" name="password" autoComplete="current-password" maxLength={200} required />
          </label>
        </> : <label className="platform-field">{stage === "email" ? "Código de segurança" : "Código do app"}
          <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required autoFocus />
        </label>}
        {error && <p className="platform-message platform-message--error" role="alert">{error}</p>}
        <Button variant="primary" type="submit" busy={busy}>
          {busy ? "Aguarde…" : stage === "password" ? "Enviar código" : stage === "email" ? "Continuar" : "Confirmar entrada"}
        </Button>
        {stage !== "password" && <Button variant="quiet" disabled={busy} onClick={() => restart()}>Voltar e entrar de novo</Button>}
      </form>
    </section>
  </main>;
}
