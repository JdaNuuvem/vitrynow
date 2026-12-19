"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useCurrentRole } from "@/core/session/useCurrentRole";
import { Button, Field, PageHeading, Panel, StateMessage } from "@/shared/design/components";
import { Icon } from "@/shared/icons/Icon";
import "./whatsapp-bot.css";
import { api } from "./botApi";
import { BotConnectionPanel } from "./BotConnectionPanel";
import { BotMessagesPanel } from "./BotMessagesPanel";
import { type BotStatus, formatWhatsappNumber, testDestination } from "./botModel";
import { HowTo } from "@/features/onboarding/HowTo";

// API-41: painel do Robô de WhatsApp do lojista (tela nova criada pelo lado backend — proposta em docs/PARA-O-FRONTEND.md §3k).
// Ordem: conexão (o que mais importa) → modo teste → mensagens → teste de envio. Fala com /api/store/whatsapp/bot*.

const FORBIDDEN_TEXT = "Essa ação é restrita ao dono da loja.";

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
  const [testModeOn, setTestModeOn] = useState(true);
  const [testNumbers, setTestNumbers] = useState("");
  const [testModeError, setTestModeError] = useState<string | null>(null);
  const [testModeSaved, setTestModeSaved] = useState(false);
  const [busyTestMode, setBusyTestMode] = useState(false);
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

  // O texto da lista acompanha o que o servidor devolveu (recarregar a página mostra o que está valendo).
  // Só quando o conteúdo muda: a consulta de status a cada 3 s (esperando o QR) traz um objeto novo e apagaria o que está sendo digitado.
  const savedTestMode = payload?.testMode ? JSON.stringify(payload.testMode) : null;
  useEffect(() => {
    if (!savedTestMode) return;
    const saved = JSON.parse(savedTestMode) as NonNullable<BotStatus["testMode"]>;
    setTestModeOn(saved.enabled);
    setTestNumbers(saved.numbers.join("\n"));
  }, [savedTestMode]);

  async function sendTest() {
    const to = testDestination(testTo);
    if (busyTest) return;
    if (!to) return setTestError("Digite o DDD e o número, ex.: (21) 99999-9999.");
    setBusyTest(true);
    setTestError(null);
    setTestMessage(null);
    const result = await api<{ sent: true }>("/api/store/whatsapp/bot/test", { method: "POST", body: JSON.stringify({ to }) });
    setBusyTest(false);
    if (!result.ok) {
      if (result.status === 401) return router.push("/login");
      if (result.status === 403) return setTestError(result.code === "READ_ONLY" ? "A loja está em modo de consulta. Atualize o plano para enviar testes." : FORBIDDEN_TEXT);
      if (result.status === 429) return setTestError("Muitos testes seguidos. Aguarde um minuto e tente de novo.");
      return setTestError(result.error ?? "Não foi possível enviar agora.");
    }
    setTestMessage(`Mensagem de teste enviada para ${formatWhatsappNumber(to)}. Confira o celular.`);
  }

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
    void reload();
  }

  const heading = (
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
  );

  if (!payload && loadError) {
    return (
      <main className="whatsappbot">
        {heading}
        <StateMessage tone="danger" title="Não foi possível carregar" action={<Button onClick={() => void reload()}>Tentar novamente</Button>}>
          {loadError}
        </StateMessage>
      </main>
    );
  }

  const testModeLive = payload?.testMode?.enabled === true;

  return (
    <main className="whatsappbot">
      {heading}
      <HowTo id="whatsapp" />

      {!payload ? <StateMessage title="Carregando o robô de WhatsApp" busy /> : !payload.feature.available ? (
        <StateMessage tone="warning" title="O robô faz parte dos planos pagos" action={<Link className="ds-button ds-button--secondary" href="/dashboard/planos">Ver planos</Link>}>
          O robô de WhatsApp está nos planos Básico e Premium. Assine para responder os clientes e avisar os pedidos automaticamente.
        </StateMessage>
      ) : (
        <>
          {!payload.connection.number && (
            <StateMessage tone="info" title="Defina o WhatsApp da loja">
              Cadastre o número do WhatsApp em <Link href="/dashboard/conta">Minha loja</Link>. É ele que aparece no cardápio e que deve ser conectado ao robô.
            </StateMessage>
          )}

          {testModeLive && payload.connection.state === "open" && (
            <StateMessage tone="warning" title="Modo teste ligado">
              O robô só responde e só avisa os números de teste. Desligue o modo teste abaixo quando quiser atender todos os clientes.
            </StateMessage>
          )}

          <BotConnectionPanel payload={payload} canEdit={canEdit} onStatus={setPayload} reload={reload} />

          <Panel title="Modo teste" className="whatsappbot__testmode">
            <p className="whatsappbot__hint">
              Com o modo teste ligado, o robô só responde e só avisa os números abaixo. Use enquanto testa: os contatos reais do
              WhatsApp conectado não recebem nada.
            </p>
            <label className="whatsappbot__switch">
              <input type="checkbox" checked={testModeOn} disabled={!canEdit} onChange={(event) => { setTestModeOn(event.target.checked); setTestModeSaved(false); }} />
              <span>{testModeOn ? "Modo teste ligado: só os números da lista" : "Modo teste desligado: o robô responde a todos os clientes"}</span>
            </label>
            <Field id="whatsappbot-test-numbers" label="Números de teste (um por linha, com DDD)">
              <textarea
                id="whatsappbot-test-numbers"
                rows={3}
                value={testNumbers}
                readOnly={!canEdit}
                placeholder={"21999999999\n21988888888"}
                onChange={(event) => { setTestNumbers(event.target.value); setTestModeSaved(false); }}
              />
            </Field>
            {testModeError && <p className="whatsappbot__error">{testModeError}</p>}
            {testModeSaved && <p className="whatsappbot__connected" role="status">Salvo.</p>}
            {canEdit && <Button type="button" variant="primary" busy={busyTestMode} onClick={() => void saveTestMode()}>Salvar modo teste</Button>}
          </Panel>

          {canEdit && <BotMessagesPanel />}

          <Panel title="Testar envio" className="whatsappbot__test">
            {!canEdit ? (
              <p className="whatsappbot__staff-note">Só o dono da loja envia testes.</p>
            ) : payload.connection.state !== "open" ? (
              <p className="whatsappbot__staff-note">Conecte o WhatsApp acima para enviar uma mensagem de teste.</p>
            ) : (
              <form className="whatsappbot__form" onSubmit={(event) => { event.preventDefault(); void sendTest(); }}>
                <Field id="wtest-to" label="Número de destino" hint="DDD e número, ex.: (21) 99999-9999." error={testError ?? undefined}>
                  <input id="wtest-to" type="tel" inputMode="tel" maxLength={20} autoComplete="off" placeholder="(21) 99999-9999" value={testTo} aria-invalid={testError ? true : undefined} onChange={(event) => { setTestTo(event.target.value); setTestError(null); setTestMessage(null); }} />
                </Field>
                <Button type="submit" variant="primary" icon="whatsapp" busy={busyTest}>Enviar mensagem de teste</Button>
                {testMessage && <p className="whatsappbot__sent" role="status">{testMessage}</p>}
              </form>
            )}
          </Panel>
        </>
      )}

      {/* Exigência da licença da Evolution API (aviso de uso visível no sistema): não remover enquanto ela for o motor do robô. */}
      <p className="whatsappbot__engine">
        O robô de WhatsApp utiliza a <a href="https://github.com/evolution-foundation/evolution-api" target="_blank" rel="noopener noreferrer">Evolution API</a>.
      </p>
    </main>
  );
}
