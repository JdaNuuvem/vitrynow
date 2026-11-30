"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useCurrentRole } from "@/core/session/useCurrentRole";
import { Button, Field, PageHeading, Panel, StateMessage, StatusBadge } from "@/shared/design/components";
import { phoneDigits } from "@/shared/format/phone";
import { Icon } from "@/shared/icons/Icon";
import "./whatsapp-bot.css";

// API-41: painel do Robô de WhatsApp do lojista (tela nova criada pelo lado backend — proposta em docs/PARA-O-FRONTEND.md §3k).
// Mostra o status, os dados para parear a instância Evolution e um teste de envio. Fala com /api/store/whatsapp/bot*.

type BotStatus = {
  feature: { available: boolean };
  serverConfigured: boolean;
  provisionable: boolean;
  instanceName: string;
  pairing: { url: string | null; headerName: string; token: string | null };
  connection: { state: "open" | "close" | "connecting" | null; number: string | null };
};
type ApiResult<T> = { ok: boolean; status: number; data?: T; error?: string; code?: string };

async function api<T>(url: string, init?: RequestInit): Promise<ApiResult<T>> {
  const response = await fetch(url, {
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
  if (!response.ok) return { ok: false, status: response.status, error: typeof payload?.error === "string" ? payload.error : "Não foi possível falar com o servidor. Tente de novo.", code: typeof payload?.code === "string" ? payload.code : undefined };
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
  const version = useRef(0);

  const reload = useCallback(async () => {
    const request = ++version.current;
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
                <span>Servidor configurado (Evolution API)</span>
                <strong className={payload.serverConfigured ? "is-ok" : "is-no"}>{payload.serverConfigured ? "Sim" : "Não"}</strong>
              </li>
              <li>
                <span>WhatsApp da loja</span>
                <strong className={payload.connection.number ? "is-ok" : "is-no"}>{payload.connection.number ?? "não definido"}</strong>
              </li>
              <li>
                <span>Instância conectada</span>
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
                  Cadastre o número do WhatsApp em <Link href="/dashboard/conta">Minha loja</Link> antes de parear o robô.
                </StateMessage>
              )}

              <Panel title="Parear a instância de WhatsApp" className="whatsappbot__pairing">
                {payload.serverConfigured ? (
                  <>
                    <p className="whatsappbot__lead">Na sua Evolution API, crie (ou edite) uma instância com estes dados:</p>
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
                      <li>Use o <em>nome da instância</em> acima — ele precisa ser exatamente igual ao da sua loja.</li>
                      <li>Apare a <em>URL do webhook</em> na configuração da instância.</li>
                      <li>Coloque o valor no campo do header <code>{payload.pairing.headerName}</code>.</li>
                      <li>Conecte a instância (QR Code). O “Instância conectada” acima vira “Sim”.</li>
                    </ol>
                  </>
                ) : (
                  <p className="whatsappbot__lead">O robô ainda não foi configurado no servidor. Assim que estiver ativo, os dados de pareamento aparecem aqui — fale com o suporte se não aparecer.</p>
                )}
              </Panel>

              <Panel title="Testar envio" className="whatsappbot__test">
                {canEdit && payload.serverConfigured ? (
                  <form className="whatsappbot__form" onSubmit={(event) => { event.preventDefault(); void sendTest(); }}>
                    <Field id="wtest-to" label="Número de destino" hint="Com DDI e DDD, só dígitos, ex. 5521999999999." error={testError ?? undefined}>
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
