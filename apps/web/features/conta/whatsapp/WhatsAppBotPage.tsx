"use client";

import { announceErrorFix } from "@/features/onboarding/ErrorFixToast";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useCurrentRole } from "@/core/session/useCurrentRole";
import { Button, Field, PageHeading, Panel, StateMessage, StatusBadge } from "@/shared/design/components";
import { API_URL } from "@/lib/api";
import { phoneDigits } from "@/shared/format/phone";
import { Icon } from "@/shared/icons/Icon";
import "./whatsapp-bot.css";
import { HowTo } from "@/features/onboarding/HowTo";

// API-41: painel do Robô de WhatsApp do lojista (tela nova criada pelo lado backend — proposta em docs/PARA-O-FRONTEND.md §3k).
// Mostra o status, os dados para parear a instância Evolution e um teste de envio. Fala com /api/store/whatsapp/bot*.

type BotStatus = {
  feature: { available: boolean };
  serverConfigured: boolean;
  provisionable: boolean;
  instanceName: string;
  pairing: { url: string | null; headerName: string; token: string | null };
  connection: { state: "open" | "close" | "connecting" | null; number: string | null };
  testMode?: { enabled: boolean; numbers: string[] };
};
type ApiResult<T> = { ok: boolean; status: number; data?: T; error?: string; code?: string };

async function api<T>(url: string, init?: RequestInit): Promise<ApiResult<T>> {
  // Caminho relativo iria para o servidor do site (404): a API é outra origem.
  const response = await fetch(`${API_URL}${url}`, {
    credentials: "include",
    ...init,
    headers: init?.body ? { "content-type": "application/json", ...(init.headers ?? {}) } : undefined,
  });
  let payload: Record<string, unknown> | null = null;
  try {
    payload = (await response.json()) as Record<string, unknown>;
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const error = typeof payload?.error === "string" ? payload.error : "Não foi possível falar com o servidor. Tente de novo.";
    const code = typeof payload?.code === "string" ? payload.code : undefined;
    announceErrorFix(code, error); // "Como resolver" (ex.: plano vencido), igual ao resto do painel
    return { ok: false, status: response.status, error, code };
  }
  return { ok: true, status: response.status, data: payload as T };
}

const FORBIDDEN_TEXT = "Essa ação é restrita ao dono da loja.";

function overallBadge(status: BotStatus): { tone: "neutral" | "success" | "warning" | "danger" | "info"; label: string } {
  if (!status.feature.available) return { tone: "neutral", label: "Indisponível no plano" };
  if (!status.serverConfigured) return { tone: "warning", label: "Aguardando servidor" };
  if (status.connection.state === "open") return { tone: "success", label: "Conectado" };
  if (status.connection.state === "close") return { tone: "danger", label: "Desconectado" };
  return { tone: "info", label: "Aguardando conexão" };
}

export function WhatsAppBotPage() {
  const router = useRouter();
  const role = useCurrentRole();
  const canEdit = role === "OWNER";
  const [payload, setPayload] = useState<BotStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [testTo, setTestTo] = useState("");
  const [testError, setTestError] = useState<string | null>(null);
  const [testMessage, setTestMessage] = useState<string | null>(null);
  const [busyTest, setBusyTest] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [qrcode, setQrcode] = useState<string | null>(null);
  const [qrStatus, setQrStatus] = useState<string | null>(null);
  const [qrExpired, setQrExpired] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [busyConnect, setBusyConnect] = useState(false);
  const [busyDisconnect, setBusyDisconnect] = useState(false);
  const [testModeOn, setTestModeOn] = useState(true);
  const [testNumbers, setTestNumbers] = useState("");
  const [testModeError, setTestModeError] = useState<string | null>(null);
  const [testModeSaved, setTestModeSaved] = useState(false);
  const [busyTestMode, setBusyTestMode] = useState(false);
  const [disconnectError, setDisconnectError] = useState<string | null>(null);
  const version = useRef(0);
  const qrBornAt = useRef<number | null>(null);
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const reload = useCallback(async () => {
    const request = ++version.current;
    if (pollTimer.current) {
      clearInterval(pollTimer.current);
      pollTimer.current = null;
    }
    setQrcode(null);
    setQrStatus(null);
    setQrExpired(false);
    setConnectError(null);
    setLoadError(null);
    const result = await api<BotStatus>("/api/store/whatsapp/bot");
    if (request !== version.current) return;
    if (!result.ok) {
      if (result.status === 401) router.push("/login");
      else setLoadError(result.error ?? "Não foi possível carregar o status do robô.");
      return;
    }
    setPayload(result.data!);
  }, [router]);

  useEffect(() => {
    void reload();
    return () => { version.current += 1; };
  }, [reload]);

  async function copyText(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((current) => (current === key ? null : current)), 2000);
    } catch {
      // sem permissão de clipboard: o texto segue visível para copiar à mão
    }
  }

  async function sendTest() {
    const digits = phoneDigits(testTo);
    if (!digits || busyTest) return;
    setBusyTest(true);
    setTestError(null);
    setTestMessage(null);
    const result = await api<{ sent: true }>("/api/store/whatsapp/bot/test", { method: "POST", body: JSON.stringify({ to: digits }) });
    setBusyTest(false);
    if (!result.ok) {
      if (result.status === 401) return router.push("/login");
      if (result.status === 403) return setTestError(result.code === "READ_ONLY" ? "A loja está em modo de consulta. Atualize o plano para enviar testes." : FORBIDDEN_TEXT);
      if (result.status === 429) return setTestError("Muitos testes seguidos. Aguarde um minuto e tente de novo.");
      return setTestError(result.error ?? "Não foi possível enviar agora.");
    }
    setTestMessage(`Mensagem de teste enviada para ${digits}. Confira o celular.`);
  }

  function stopConnectPolling() {
    if (pollTimer.current) {
      clearInterval(pollTimer.current);
      pollTimer.current = null;
    }
  }

  function startConnectPolling() {
    stopConnectPolling();
    const startedAt = Date.now();
    qrBornAt.current = startedAt;
    pollTimer.current = setInterval(async () => {
      if (startedAt && Date.now() - startedAt > 2 * 60 * 1000) {
        stopConnectPolling();
        setQrExpired(true);
        return;
      }
      const result = await api<BotStatus>("/api/store/whatsapp/bot");
      if (!result.ok) return;
      const next = result.data!;
      setPayload(next);
      if (next.connection.state === "open") {
        stopConnectPolling();
        setQrcode(null);
        setQrStatus(null);
        setQrExpired(false);
        setConnectError(null);
      }
    }, 3000);
  }

  async function startConnect() {
    if (busyConnect || !payload?.serverConfigured) return;
    setBusyConnect(true);
    setConnectError(null);
    stopConnectPolling();
    const result = await api<{ instanceName: string; qrcode: string | null; status: string }>("/api/store/whatsapp/bot/connect", { method: "POST" });
    setBusyConnect(false);
    if (!result.ok) {
      if (result.status === 401) return router.push("/login");
      if (result.status === 403) return setConnectError(result.code === "READ_ONLY" ? "A loja está em modo de consulta. Atualize o plano para conectar o robô." : FORBIDDEN_TEXT);
      if (result.status === 402) return setConnectError("Este recurso está no plano PRO. Atualize seu plano para conectar o robô.");
      if (result.status === 429) return setConnectError("Muitos pedidos de conexão seguidos. Aguarde um minuto e tente de novo.");
      return setConnectError(result.error ?? "Não foi possível preparar a conexão agora.");
    }
    const data = result.data!;
    if (data.qrcode) {
      setQrcode(data.qrcode);
      setQrStatus(data.status);
      setQrExpired(false);
      startConnectPolling();
    } else if (data.status === "connected") {
      setQrcode(null);
      setQrStatus(null);
      setQrExpired(false);
      void reload();
    } else {
      setConnectError("Não foi possível gerar o QR Code agora. Tente de novo.");
    }
  }

  // O texto da lista acompanha o que o servidor devolveu (recarregar a página mostra o que está valendo).
  useEffect(() => {
    if (!payload?.testMode) return;
    setTestModeOn(payload.testMode.enabled);
    setTestNumbers(payload.testMode.numbers.join("\n"));
  }, [payload?.testMode]);

  async function saveTestMode() {
    if (busyTestMode) return;
    setBusyTestMode(true);
    setTestModeError(null);
    setTestModeSaved(false);
    const numbers = testNumbers.split(/[\n,;]+/).map((n) => n.trim()).filter(Boolean);
    const result = await api<{ testMode: { enabled: boolean; numbers: string[] } }>("/api/store/whatsapp/bot/test-mode", {
      method: "PUT",
      body: JSON.stringify({ enabled: testModeOn, numbers }),
    });
    setBusyTestMode(false);
    if (!result.ok) {
      if (result.status === 401) return router.push("/login");
      if (result.status === 403) return setTestModeError(FORBIDDEN_TEXT);
      return setTestModeError(result.error ?? "Não foi possível salvar agora. Tente de novo.");
    }
    setTestNumbers(result.data!.testMode.numbers.join("\n"));
    setTestModeSaved(true);
  }

  async function disconnect() {
    if (busyDisconnect) return;
    if (!window.confirm("Desconectar o WhatsApp do robô? Ele para de responder aos clientes e de avisar os pedidos até você conectar de novo.")) return;
    setBusyDisconnect(true);
    setDisconnectError(null);
    const result = await api<{ disconnected: true }>("/api/store/whatsapp/bot/disconnect", { method: "POST" });
    setBusyDisconnect(false);
    if (!result.ok) {
      if (result.status === 401) return router.push("/login");
      if (result.status === 403) return setDisconnectError(FORBIDDEN_TEXT);
      if (result.status === 429) return setDisconnectError("Muitas tentativas seguidas. Aguarde um minuto e tente de novo.");
      return setDisconnectError(result.error ?? "Não foi possível desconectar agora. Tente de novo.");
    }
    void reload();
  }

  if (!payload && loadError) {
    return (
      <main className="whatsappbot">
        <PageHeading title="Robô de WhatsApp" description="Recebe pedidos e envia atualizações automáticas no WhatsApp da sua loja." />
        <StateMessage tone="danger" title="Não foi possível carregar" action={<Button onClick={() => void reload()}>Tentar novamente</Button>}>
          {loadError}
        </StateMessage>
      </main>
    );
  }

  const badge = payload ? overallBadge(payload) : null;

  return (
    <main className="whatsappbot">
      <PageHeading
        title="Robô de WhatsApp"
        description="Recebe pedidos e envia atualizações automáticas no WhatsApp da sua loja."
        actions={canEdit && (
          <Link className="ds-button ds-button--secondary" href="/dashboard/conta" aria-label="Voltar a Minha loja">
            <Icon name="chevronLeft" aria-hidden="true" />
            Voltar a Minha loja
          </Link>
        )}
      />
      <HowTo id="whatsapp" />

      {!payload || !badge ? <StateMessage title="Carregando o robô de WhatsApp" busy /> : (
        <>
          <Panel title="Status do robô" className="whatsappbot__status">
            <div className="whatsappbot__status-top">
              <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
              <Button variant="quiet" onClick={() => void reload()}>Atualizar</Button>
            </div>
            <ul className="whatsappbot__checks">
              <li>
                <span>Recurso no plano</span>
                <strong className={payload.feature.available ? "is-ok" : "is-no"}>{payload.feature.available ? "Sim" : "Não"}</strong>
              </li>
              <li>
                <span>Robô ligado na plataforma</span>
                <strong className={payload.serverConfigured ? "is-ok" : "is-no"}>{payload.serverConfigured ? "Sim" : "Não"}</strong>
              </li>
              <li>
                <span>WhatsApp da loja</span>
                <strong className={payload.connection.number ? "is-ok" : "is-no"}>{payload.connection.number ?? "não definido"}</strong>
              </li>
              <li>
                <span>WhatsApp conectado ao robô</span>
                <strong>{payload.connection.state === "open" ? "Sim" : payload.connection.state === "close" ? "Não" : "aguardando"}</strong>
              </li>
            </ul>
          </Panel>

          {!payload.feature.available ? (
            <StateMessage tone="warning" title="Este recurso está no plano PRO" action={<Link className="ds-button ds-button--secondary" href="/dashboard/planos">Ver planos</Link>}>
              O robô de WhatsApp faz parte do plano PRO. Atualize seu plano para receber pedidos e enviar atualizações automaticamente.
            </StateMessage>
          ) : (
            <>
              {!payload.connection.number && (
                <StateMessage tone="info" title="Defina o WhatsApp da loja primeiro">
                  Cadastre o número do WhatsApp em <Link href="/dashboard/conta">Minha loja</Link> antes de conectar o robô.
                </StateMessage>
              )}

              <Panel title="Modo teste" className="whatsappbot__testmode">
                <p className="whatsappbot__hint">
                  Com o modo teste ligado, o robô só responde e só avisa os números abaixo. Use enquanto testa: os contatos reais do
                  WhatsApp conectado não recebem nada.
                </p>
                <label className="whatsappbot__switch">
                  <input type="checkbox" checked={testModeOn} onChange={(event) => { setTestModeOn(event.target.checked); setTestModeSaved(false); }} />
                  <span>{testModeOn ? "Modo teste ligado: só os números da lista" : "Modo teste desligado: o robô responde a todos os clientes"}</span>
                </label>
                <Field id="whatsappbot-test-numbers" label="Números de teste (um por linha, com DDD)">
                  <textarea
                    id="whatsappbot-test-numbers"
                    rows={3}
                    value={testNumbers}
                    placeholder={"21999999999\n21988888888"}
                    onChange={(event) => { setTestNumbers(event.target.value); setTestModeSaved(false); }}
                  />
                </Field>
                {testModeError && <p className="whatsappbot__error">{testModeError}</p>}
                {testModeSaved && <p className="whatsappbot__connected">Salvo.</p>}
                <Button type="button" variant="primary" busy={busyTestMode} onClick={() => void saveTestMode()}>Salvar modo teste</Button>
              </Panel>

              <Panel title="Conectar o WhatsApp da loja" className="whatsappbot__pairing">
                {!payload.serverConfigured ? (
                  <p className="whatsappbot__lead">O robô ainda não foi configurado no servidor. Assim que estiver ativo, o botão de conexão aparece aqui — fale com o suporte se não aparecer.</p>
                ) : payload.connection.state === "open" ? (
                  <>
                    <p className="whatsappbot__connected">WhatsApp conectado. O robô já responde aos clientes e avisa os pedidos.</p>
                    {disconnectError && <p className="whatsappbot__error">{disconnectError}</p>}
                    <Button type="button" variant="quiet" busy={busyDisconnect} onClick={() => void disconnect()}>
                      Desconectar WhatsApp
                    </Button>
                  </>
                ) : (
                  <>
                    <p className="whatsappbot__hint">Para conectar, escaneie um QR Code com o celular usado como WhatsApp da loja.</p>
                    {qrcode && (
                      <div className="whatsappbot__qr" role="img" aria-label="QR Code para parear o WhatsApp">
                        <img className="whatsappbot__qr-img" src={`data:image/png;base64,${qrcode}`} alt="" />
                        <p className="whatsappbot__qr-caption">
                          {qrExpired
                            ? "O QR Code expirou. Gere outro abaixo."
                            : "No app do WhatsApp, abra Aparelhos conectados e toque em Conectar aparelho."}
                        </p>
                      </div>
                    )}
                    {connectError && !qrcode && <p className="whatsappbot__error">{connectError}</p>}
                    <div className="whatsappbot__actions">
                      <Button type="button" variant="primary" icon="whatsapp" busy={busyConnect} onClick={() => void startConnect()}>
                        {qrcode
                          ? qrExpired
                            ? "Gerar outro QR Code"
                            : "Trocar QR Code"
                          : payload.connection.state === "close"
                            ? "Reconectar o WhatsApp"
                            : "Conectar o WhatsApp"}
                      </Button>
                    </div>
                    <details className="whatsappbot__manual">
                      <summary>Configuração técnica (só para quem cuida do servidor)</summary>
                      <div className="whatsappbot__row">
                        <span className="whatsappbot__label">Nome da instância</span>
                        <code className="whatsappbot__value">{payload.instanceName}</code>
                        <button type="button" className="whatsappbot__copy" onClick={() => void copyText("instance", payload.instanceName)}>
                          {copiedKey === "instance" ? "Copiado" : "Copiar"}
                        </button>
                      </div>
                      {payload.pairing.url && (
                        <div className="whatsappbot__row">
                          <span className="whatsappbot__label">URL do webhook</span>
                          <code className="whatsappbot__value">{payload.pairing.url}</code>
                          <button type="button" className="whatsappbot__copy" onClick={() => void copyText("url", payload.pairing.url!)}>
                            {copiedKey === "url" ? "Copiado" : "Copiar"}
                          </button>
                        </div>
                      )}
                      {payload.pairing.token && (
                        <div className="whatsappbot__row">
                          <span className="whatsappbot__label">{`Header ${payload.pairing.headerName}`}</span>
                          <code className="whatsappbot__value">{payload.pairing.token}</code>
                          <button type="button" className="whatsappbot__copy" onClick={() => void copyText("token", payload.pairing.token!)}>
                            {copiedKey === "token" ? "Copiado" : "Copiar"}
                          </button>
                        </div>
                      )}
                      <ol className="whatsappbot__steps">
                        <li>Crie (ou edite) uma instância com o <em>nome</em> acima — igual ao slug da sua loja.</li>
                        <li>Apare a <em>URL do webhook</em> na configuração da instância.</li>
                        <li>Coloque o valor no campo do header <code>{payload.pairing.headerName}</code>.</li>
                        <li>Conecte a instância pelo QR Code gerado lá (ou use o botão acima).</li>
                      </ol>
                    </details>
                  </>
                )}
              </Panel>

              <Panel title="Testar envio" className="whatsappbot__test">
                {canEdit && payload.serverConfigured ? (
                  <form className="whatsappbot__form" onSubmit={(event) => { event.preventDefault(); void sendTest(); }}>
                    <Field id="wtest-to" label="Número de destino" hint="Comece com 55, depois o DDD e o número, só números. Ex.: 5521999999999." error={testError ?? undefined}>
                      <input id="wtest-to" type="tel" inputMode="tel" maxLength={15} autoComplete="off" placeholder="5521999999999" value={testTo} aria-invalid={testError ? true : undefined} onChange={(event) => { setTestTo(event.target.value); setTestError(null); setTestMessage(null); }} />
                    </Field>
                    <Button type="submit" variant="primary" icon="whatsapp" busy={busyTest}>Enviar mensagem de teste</Button>
                    {testMessage && <p className="whatsappbot__sent" role="status">{testMessage}</p>}
                  </form>
                ) : !canEdit ? (
                  <p className="whatsappbot__staff-note">Só o dono da loja envia testes.</p>
                ) : (
                  <p className="whatsappbot__staff-note">Configure o robô no servidor para testar o envio.</p>
                )}
              </Panel>
            </>
          )}
        </>
      )}
    </main>
  );
}
