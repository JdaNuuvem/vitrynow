"use client";

import { PLATFORM_MIN_PASSWORD_LENGTH, PLATFORM_PASSWORD_TOO_SHORT_MESSAGE } from "@meucardapio/shared-types";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/shared/design/components";
import { ThemeControls } from "@/shared/design/ThemeControls";
import { VitryBrand } from "@/shared/ui/VitryBrand";
import { teamApi } from "./teamApi";
import "./equipe.css";

// CRIAR A SENHA DA EQUIPE (/plataforma/senha#token=…): link do convite ou de senha nova, mandado por um ADMIN na tela Equipe.
// O token vem no fragmento (#), que não vai ao servidor nem a logs; sai da barra de endereço assim que é lido. Não abre sessão:
// depois a pessoa entra normalmente (senha → código do e-mail → app autenticador).

function tokenFromHash(hash: string): string | null {
  const token = new URLSearchParams(hash.replace(/^#/, "")).get("token");
  return token && token.length >= 20 ? token : null;
}

export function PlatformSetPassword() {
  // undefined = ainda lendo o endereço (só no navegador); null = link sem token ou que já não vale.
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const sending = useRef(false);
  // Lido UMA vez: o efeito pode rodar de novo (StrictMode) e aí o fragmento já saiu da barra de endereço.
  const read = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (read.current === undefined) {
      read.current = tokenFromHash(window.location.hash);
      if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
    }
    setToken(read.current);
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || sending.current) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const password = String(fields.get("password") ?? "");
    if (password.length < PLATFORM_MIN_PASSWORD_LENGTH) return setError(PLATFORM_PASSWORD_TOO_SHORT_MESSAGE);
    if (password !== String(fields.get("repeat") ?? "")) return setError("As duas senhas não são iguais.");
    sending.current = true;
    setBusy(true);
    setError(null);
    const result = await teamApi.setPassword(token, password);
    sending.current = false;
    setBusy(false);
    if (result.ok) {
      form.reset();
      setDone(true);
      return;
    }
    setError(result.error);
    if (result.code === "PLATFORM_LINK_INVALID") setToken(null);
  }

  return <main className="platform-auth">
    <div className="platform-auth__theme"><ThemeControls compact /></div>
    <section className="platform-panel platform-auth__card" aria-busy={token === undefined || undefined}>
      <VitryBrand />
      {done ? <>
        <header><h1>Senha criada</h1></header>
        <p role="status">Agora entre com o seu e-mail e a senha nova. Depois vêm o código enviado por e-mail e o código do app autenticador
          (na primeira entrada, você lê um QR no app).</p>
        <Link className="ds-button ds-button--primary" href="/plataforma/login">Ir para a entrada</Link>
      </> : <>
        <header><h1>Criar a sua senha</h1><p>Equipe da plataforma Vitry.</p></header>
        {token === undefined && <p role="status">Lendo o link…</p>}
        {token === null && <>
          {error
            ? <p className="platform-message platform-message--error" role="alert">{error}</p>
            : <p className="platform-message platform-message--error" role="alert">Link incompleto. Abra o link inteiro que chegou por e-mail ou peça um novo a um administrador.</p>}
          <Link className="ds-button ds-button--secondary" href="/plataforma/login">Voltar para a entrada</Link>
        </>}
        {token && <form className="platform-form" onSubmit={submit} noValidate>
          <label className="platform-field">Senha nova
            <input name="password" type="password" autoComplete="new-password" minLength={PLATFORM_MIN_PASSWORD_LENGTH} maxLength={200} required disabled={busy} />
          </label>
          <label className="platform-field">Repita a senha
            <input name="repeat" type="password" autoComplete="new-password" maxLength={200} required disabled={busy} />
          </label>
          <p className="tm-password-rules">Pelo menos {PLATFORM_MIN_PASSWORD_LENGTH} caracteres. Uma frase que só você saiba funciona bem.</p>
          {error && <p className="platform-message platform-message--error" role="alert">{error}</p>}
          <Button type="submit" variant="primary" busy={busy}>Criar senha</Button>
        </form>}
      </>}
    </section>
  </main>;
}
