"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { TwoFactorAppSetupView, TwoFactorMethod, TwoFactorStatusView } from "@meucardapio/shared-types";
import { QrSvg } from "@/shared/ui/QrSvg";
import { twoFactorApi } from "./twoFactorApi";
import "./two-factor.css";

type Step =
  | { kind: "idle" }
  | { kind: "password"; action: "APP" | "EMAIL" | "DISABLE" | "CODES" }
  | { kind: "app"; setup: TwoFactorAppSetupView }
  | { kind: "email"; challengeId: string; maskedEmail: string }
  | { kind: "codes"; codes: string[] };

const METHOD_LABEL: Record<TwoFactorMethod, string> = { APP: "pelo app autenticador", EMAIL: "por código no e-mail" };
const PASSWORD_TITLE = { APP: "Ligar pelo app autenticador", EMAIL: "Ligar pelo e-mail", DISABLE: "Desligar a verificação", CODES: "Gerar novos códigos de recuperação" } as const;

/**
 * VERIFICAÇÃO EM DUAS ETAPAS (Minha loja): além da senha, a entrada pede um código do celular (app) ou do e-mail.
 * Ligar: senha → QR (app) ou código no e-mail → códigos de recuperação (aparecem UMA vez). Desligar e trocar códigos pedem a senha.
 */
export function TwoFactorCard() {
  const [status, setStatus] = useState<TwoFactorStatusView | null>(null);
  const [step, setStep] = useState<Step>({ kind: "idle" });
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    void twoFactorApi.status().then((result) => { if (active && result.ok) setStatus(result.data); });
    return () => { active = false; };
  }, []);

  function go(next: Step) {
    setStep(next); setPassword(""); setCode(""); setError(null); setMessage(null); setSaved(false);
  }
  async function run<T>(call: () => Promise<{ ok: true; data: T } | { ok: false; error: string }>, done: (data: T) => void) {
    setBusy(true); setError(null);
    const result = await call();
    setBusy(false);
    if (result.ok) done(result.data);
    else setError(result.error);
  }

  function submitPassword(event: FormEvent) {
    event.preventDefault();
    if (step.kind !== "password" || !password) return;
    const { action } = step;
    if (action === "APP") void run(() => twoFactorApi.startApp(password), (setup) => go({ kind: "app", setup }));
    if (action === "EMAIL") void run(() => twoFactorApi.startEmail(password), (view) => go({ kind: "email", challengeId: view.challengeId, maskedEmail: view.maskedEmail }));
    if (action === "DISABLE") void run(() => twoFactorApi.disable(password), (view) => { setStatus(view); go({ kind: "idle" }); setMessage("Verificação desligada. Agora basta a senha para entrar."); });
    if (action === "CODES") void run(() => twoFactorApi.newCodes(password), (view) => { setStatus(view.status); go({ kind: "codes", codes: view.recoveryCodes }); });
  }
  function submitCode(event: FormEvent) {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) return setError("Digite os 6 números do código.");
    const confirm = step.kind === "app" ? () => twoFactorApi.confirmApp(code) : step.kind === "email" ? () => twoFactorApi.confirmEmail(step.challengeId, code) : null;
    if (confirm) void run(confirm, (view) => { setStatus(view.status); go({ kind: "codes", codes: view.recoveryCodes }); });
  }

  const codesText = step.kind === "codes" ? `Códigos de recuperação do Vitry (cada um vale uma vez):\n\n${step.codes.join("\n")}\n` : "";
  async function copyCodes() {
    try { await navigator.clipboard.writeText(codesText); setMessage("Códigos copiados."); } catch { setMessage("Não deu para copiar: selecione os códigos com o mouse ou o dedo."); }
  }
  function downloadCodes() {
    const url = URL.createObjectURL(new Blob([codesText], { type: "text/plain;charset=utf-8" }));
    const link = Object.assign(document.createElement("a"), { href: url, download: "vitry-codigos-de-recuperacao.txt" });
    link.click();
    URL.revokeObjectURL(url);
  }

  const on = status?.method ?? null;
  const codeField = (
    <label className="two-factor__field">Código de 6 números
      <input className="two-factor__code" autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000"
        value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
    </label>
  );

  return (
    <section id="seguranca" className="conta__card conta__card--spaced two-factor" aria-labelledby="two-factor-title">
      <h2 id="two-factor-title">Verificação em duas etapas</h2>
      {!status && <p className="two-factor__text">Carregando…</p>}

      {status && step.kind === "idle" && (on
        ? <>
            <p className="two-factor__state two-factor__state--on">Ligada {METHOD_LABEL[on]}</p>
            <p className="two-factor__text">Para entrar no painel, além da senha, você digita um código. Restam <b>{status.recoveryCodesLeft}</b> código(s) de recuperação.</p>
            <div className="two-factor__actions">
              <button type="button" onClick={() => go({ kind: "password", action: on === "APP" ? "EMAIL" : "APP" })}>{on === "APP" ? "Trocar para o e-mail" : "Trocar para o app"}</button>
              <button type="button" onClick={() => go({ kind: "password", action: "CODES" })}>Gerar novos códigos</button>
              <button type="button" className="two-factor__danger" onClick={() => go({ kind: "password", action: "DISABLE" })}>Desligar</button>
            </div>
          </>
        : <>
            <p className="two-factor__state">Desligada</p>
            <p className="two-factor__text">Proteja a loja: além da senha, a entrada pede um código. Se alguém descobrir a sua senha, ainda assim não entra.</p>
            <div className="two-factor__choices">
              <button type="button" className="two-factor__choice" onClick={() => go({ kind: "password", action: "APP" })}>
                <strong>App autenticador (mais seguro)</strong><span>Google Authenticator, Authy ou o do seu celular. Funciona sem internet.</span>
              </button>
              <button type="button" className="two-factor__choice" onClick={() => go({ kind: "password", action: "EMAIL" })}>
                <strong>Código no e-mail</strong><span>Mandamos um código para o seu e-mail a cada entrada.</span>
              </button>
            </div>
          </>)}

      {step.kind === "password" && (
        <form className="two-factor__form" onSubmit={submitPassword}>
          <h3>{PASSWORD_TITLE[step.action]}</h3>
          <label className="two-factor__field">Sua senha, para confirmar que é você
            <input type="password" autoFocus autoComplete="current-password" maxLength={200} value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <div className="two-factor__actions">
            <button type="submit" className="conta__primary" disabled={busy || !password}>{busy ? "Conferindo…" : "Continuar"}</button>
            <button type="button" onClick={() => go({ kind: "idle" })}>Cancelar</button>
          </div>
        </form>
      )}

      {step.kind === "app" && (
        <form className="two-factor__form" onSubmit={submitCode}>
          <ol className="two-factor__steps">
            <li>Abra o app autenticador no celular e toque em <b>adicionar</b> (+).</li>
            <li>Aponte a câmera para o QR. Sem câmera? Digite a chave abaixo.</li>
            <li>Digite aqui o código de 6 números que aparecer para <b>Vitry</b>.</li>
          </ol>
          <div className="two-factor__qr"><QrSvg value={step.setup.otpauthUrl} label="QR para o app autenticador" /></div>
          <p className="two-factor__key">Chave: <code>{step.setup.secret.match(/.{1,4}/g)?.join(" ")}</code></p>
          {codeField}
          <div className="two-factor__actions">
            <button type="submit" className="conta__primary" disabled={busy || code.length !== 6}>{busy ? "Ligando…" : "Ligar a verificação"}</button>
            <button type="button" onClick={() => go({ kind: "idle" })}>Cancelar</button>
          </div>
        </form>
      )}

      {step.kind === "email" && (
        <form className="two-factor__form" onSubmit={submitCode}>
          <p className="two-factor__text">Mandamos um código de 6 números para <b>{step.maskedEmail}</b>. Digite aqui para confirmar que o e-mail é seu.</p>
          {codeField}
          <div className="two-factor__actions">
            <button type="submit" className="conta__primary" disabled={busy || code.length !== 6}>{busy ? "Ligando…" : "Ligar a verificação"}</button>
            <button type="button" onClick={() => go({ kind: "idle" })}>Cancelar</button>
          </div>
        </form>
      )}

      {step.kind === "codes" && (
        <div className="two-factor__form">
          <p className="two-factor__state two-factor__state--on">Pronto! Guarde os códigos de recuperação</p>
          <p className="two-factor__text">Se perder o celular (ou o acesso ao e-mail), entre com um destes códigos. Cada um vale <b>uma vez</b>. Eles <b>não aparecem de novo</b>: copie, baixe ou anote em papel.</p>
          <ul className="two-factor__codes" aria-label="Códigos de recuperação">{step.codes.map((item) => <li key={item}><code>{item}</code></li>)}</ul>
          <div className="two-factor__actions">
            <button type="button" onClick={() => void copyCodes()}>Copiar</button>
            <button type="button" onClick={downloadCodes}>Baixar arquivo</button>
          </div>
          <label className="two-factor__check"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> Guardei os códigos em lugar seguro</label>
          <button type="button" className="conta__primary" disabled={!saved} onClick={() => go({ kind: "idle" })}>Concluir</button>
        </div>
      )}

      {error && <p className="conta__error" role="alert">{error}</p>}
      {message && <p className="conta__ok" role="status">{message}</p>}
    </section>
  );
}
