"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DeviceToken } from "@/core/domain/deviceTokens";
import { MFA_REQUIRED_CODE } from "@/core/domain/mfa";
import { usePanelServices } from "@/core/services/PanelServices";
import { AuthCard } from "@/features/auth/components/AuthCard";
import { rememberReturnAfterLogin } from "@/features/auth/returnAfterLogin";
import { useSecurityConfirm } from "@/features/seguranca/SecurityConfirmProvider";
import { tokenName } from "../components/TokenRow";
import { parsePrinterLogin, printerLoginReturnUrl, type PrinterLoginRequest } from "./printerLogin";

type View =
  | { kind: "loading" }
  | { kind: "invalid" }
  | { kind: "error"; message: string }
  | { kind: "not-owner" }
  | { kind: "ready"; storeName: string; tokens: DeviceToken[] }
  | { kind: "returning"; href: string; denied: boolean };

const NEW_KEY = "";
const sameName = (token: DeviceToken, computer?: string) => Boolean(computer) && token.label?.toLowerCase() === computer?.toLowerCase();

// Troca a página pelo endereço do programa no próprio computador (fora do roteador do Next). Injetável para teste.
const leaveTo = (href: string) => window.location.replace(href);

export function ConnectPrinterPage({ leave = leaveTo }: { leave?: (href: string) => void }) {
  const router = useRouter();
  const { auth, store, deviceTokens } = usePanelServices();
  const { runProtected } = useSecurityConfirm();
  const [request, setRequest] = useState<PrinterLoginRequest | null>(null);
  const [view, setView] = useState<View>({ kind: "loading" });
  const [replace, setReplace] = useState(NEW_KEY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const authorizing = useRef(false);

  const load = useCallback(async () => {
    const parsed = parsePrinterLogin(window.location.search);
    if (!parsed) return setView({ kind: "invalid" });
    setRequest(parsed);
    setView({ kind: "loading" });
    const me = await auth.me();
    if (!me.ok) {
      if (me.status !== 401) return setView({ kind: "error", message: me.error });
      rememberReturnAfterLogin(window.location.pathname + window.location.search);
      return router.replace("/login");
    }
    if (me.data.user.role !== "OWNER") return setView({ kind: "not-owner" });
    const [settings, list] = await Promise.all([store.getSettings(), deviceTokens.list()]);
    if (!settings.ok) return setView({ kind: "error", message: settings.error });
    if (!list.ok) return setView({ kind: "error", message: list.error });
    const active = list.data.tokens.filter((token) => !token.revokedAt);
    // Mesmo computador conectando de novo: já vem marcado para trocar a chave dele, em vez de acumular chaves.
    setReplace(active.find((token) => sameName(token, parsed.computer))?.id ?? NEW_KEY);
    setView({ kind: "ready", storeName: settings.data.name, tokens: active });
  }, [auth, store, deviceTokens, router]);

  useEffect(() => { void load(); }, [load]);

  function goBack(result: Parameters<typeof printerLoginReturnUrl>[1]) {
    if (!request) return;
    const href = printerLoginReturnUrl(request, result);
    setView({ kind: "returning", href, denied: "error" in result });
    leave(href);
  }

  async function authorize() {
    if (!request || authorizing.current) return;
    authorizing.current = true;
    setBusy(true);
    setError(null);
    const result = await runProtected("device_token_create", (options) =>
      deviceTokens.authorizeLink({ challenge: request.challenge, label: request.computer, replaceTokenId: replace || undefined }, options));
    authorizing.current = false;
    setBusy(false);
    if (result.ok) return goBack({ code: result.data.code });
    if (result.code === "LIMIT_REACHED") return setError("Seu plano não tem vaga para mais uma impressora. Escolha acima qual chave este computador vai substituir.");
    if (result.status === 403 && result.code === MFA_REQUIRED_CODE) return setError("Falta confirmar o código de segurança. Clique em Autorizar para tentar de novo.");
    setError(result.error);
  }

  if (view.kind === "loading") {
    return <AuthCard title="Conectar impressora"><p className="auth__text" role="status">Conferindo sua conta…</p></AuthCard>;
  }
  if (view.kind === "invalid") {
    return (
      <AuthCard title="Abra pelo programa da impressora">
        <p className="auth__text">Esta página só funciona quando aberta pelo programa &quot;Vitry Impressão&quot;. Abra o programa no computador da impressora e clique em &quot;Entrar com a Vitry&quot;.</p>
        <a className="auth__link" href="/dashboard/impressoras">Ir para Impressoras</a>
      </AuthCard>
    );
  }
  if (view.kind === "error") {
    return (
      <AuthCard title="Não deu para continuar">
        <p className="auth__error" role="alert">{view.message}</p>
        <button className="auth__button" type="button" onClick={() => void load()}>Tentar de novo</button>
      </AuthCard>
    );
  }
  if (view.kind === "not-owner") {
    return (
      <AuthCard title="Só o dono da loja pode conectar">
        <p className="auth__text">Peça ao dono da loja para entrar com a conta dele neste navegador, ou para gerar uma chave em Impressoras e colar no programa.</p>
        <button className="auth__button" type="button" onClick={() => goBack({ error: "access_denied" })}>Voltar ao programa</button>
      </AuthCard>
    );
  }
  if (view.kind === "returning") {
    return (
      <AuthCard title={view.denied ? "Conexão cancelada" : "Voltando para o programa…"}>
        <p className="auth__text" role="status">
          {view.denied ? "Nada foi conectado. Pode fechar esta página." : "A conexão termina no programa da impressora, neste computador."}
        </p>
        {!view.denied && <a className="auth__link" href={view.href}>Não voltou sozinho? Clique aqui</a>}
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Conectar impressora" description={`O programa da impressora vai receber e imprimir os pedidos da loja ${view.storeName}.`}>
      <div className="printer-connect__computer"><span>Computador</span><strong>{request?.computer}</strong></div>
      {view.tokens.length > 0 && (
        <fieldset className="printer-connect__choice">
          <legend>Este computador</legend>
          <label>
            <input type="radio" name="printer-key" checked={replace === NEW_KEY} onChange={() => setReplace(NEW_KEY)} />
            <span>É uma impressora nova</span>
          </label>
          {view.tokens.map((token) => (
            <label key={token.id}>
              <input type="radio" name="printer-key" checked={replace === token.id} onChange={() => setReplace(token.id)} />
              <span>Substitui <strong>{tokenName(token)}</strong>{sameName(token, request?.computer) ? " (mesmo nome deste computador)" : token.online ? " (ligada agora; vai parar de imprimir)" : ""}</span>
            </label>
          ))}
        </fieldset>
      )}
      <p className="auth__text">Só autorize se foi você que clicou em &quot;Entrar com a Vitry&quot; neste computador.</p>
      {error && <p className="auth__error" role="alert">{error}</p>}
      <button className="auth__button" type="button" disabled={busy} aria-busy={busy} onClick={() => void authorize()}>{busy ? "Autorizando…" : "Autorizar"}</button>
      <button className="auth__link-button printer-connect__cancel" type="button" disabled={busy} onClick={() => goBack({ error: "access_denied" })}>Cancelar</button>
    </AuthCard>
  );
}
