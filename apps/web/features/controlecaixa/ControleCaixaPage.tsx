"use client";

import "@/shared/ui/ui.css";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { formatCents } from "@/shared/format/money";
import { Button, PageHeading, StateMessage } from "@/shared/design/components";
import { Icon, type IconName } from "@/shared/icons/Icon";
import { Tabs } from "@/shared/design/Tabs";
import { useCashier } from "@/features/caixa/hooks/useCashier";
import { CashCloseEditor, CashMovementEditor } from "@/features/caixa/components/CashEditors";
import { CashHistory } from "./components/CashHistory";
import { WithdrawalLimit } from "./components/WithdrawalLimit";
import { MovementsList } from "./components/MovementsList";
import { OpenCashCard } from "./components/OpenCashCard";
import { SessionSummaryCard } from "./components/SessionSummaryCard";
import { StaleWarning } from "./components/StaleWarning";
import "./controlecaixa.css";
import { SetupHints } from "@/features/onboarding/SetupHints";
import { HowTo } from "@/features/onboarding/HowTo";
import { activeStoreTimezone, formatInStoreTimezone } from "@/shared/format/storeTime";

// CAIXA — a tela responde 3 perguntas, nesta ordem: (1) o caixa está aberto? (faixa de status), (2) quanto dinheiro deve
// ter na gaveta? (resumo), (3) o que eu posso fazer agora? (três botões grandes: colocar, tirar, fechar).
// Cada ação abre um painel com uma explicação curta do que ela faz. Os painéis ficam montados (escondidos) para não perder
// o que já foi digitado ao trocar de ação. Regras, cálculos e chamadas à API são os mesmos de antes (useCashier/CashEditors).

type Action = "SUPRIMENTO" | "SANGRIA" | "FECHAR";

const ACTIONS: { id: Action; label: string; sub: string; icon: IconName; tone: "in" | "out" | "close" }[] = [
  { id: "SUPRIMENTO", label: "Colocar dinheiro", sub: "Entrada (suprimento)", icon: "plus", tone: "in" },
  { id: "SANGRIA", label: "Tirar dinheiro", sub: "Saída (sangria)", icon: "arrowUp", tone: "out" },
  { id: "FECHAR", label: "Fechar caixa", sub: "Fim do expediente", icon: "lock", tone: "close" },
];

function ActionPanel({ id, hidden, title, children, hint }: { id: string; hidden: boolean; title: string; hint: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="controlecaixa__card controlecaixa__action-panel" hidden={hidden} aria-label={title}>
      <header>
        <h2>{title}</h2>
        <p className="controlecaixa__hint">{hint}</p>
      </header>
      {children}
    </section>
  );
}

export function ControleCaixaPage() {
  const { state, error, reload, open, close, addMovement, previewClose, lastClosing, dismissClosing, dismissRuleNotice } = useCashier();
  const [tab, setTab] = useState<"operacao" | "historico">("operacao");
  const [action, setAction] = useState<Action | null>(null);
  const [noticeError, setNoticeError] = useState<string | null>(null);
  const session = state?.session ?? null;
  const limit = state?.staffWithdrawalLimitCents;

  const settings = limit !== undefined && (
    <details className="controlecaixa__disclosure controlecaixa__limit">
      <summary>
        <span><Icon name="settings" size={18} /> Limite de sangria</span>
        <span className="controlecaixa__limit-value">Equipe: {limit === 0 ? "só o dono tira dinheiro" : "até " + formatCents(limit) + " por caixa"}<Icon name="chevronDown" size={18} /></span>
      </summary>
      <WithdrawalLimit currentCents={limit} onSaved={reload} />
    </details>
  );

  const status = state && (
    <div className="controlecaixa__status" data-open={session ? "" : undefined} role="status">
      <span className="controlecaixa__status-dot" aria-hidden="true" />
      <div>
        <strong>{session ? "Caixa aberto" : "Caixa fechado"}</strong>
        <span>{session
          ? "Aberto em " + formatInStoreTimezone(session.openedAt, activeStoreTimezone(), { dateStyle: "short", timeStyle: "short" }) + ". Registre aqui todo dinheiro que entrar ou sair da gaveta."
          : "Nenhum caixa aberto agora. Abra o caixa para começar o dia."}</span>
      </div>
    </div>
  );

  return (
    <main className="controlecaixa">
      <PageHeading title="Caixa" description="Abra o caixa, registre o dinheiro que entra e sai e confira o saldo no fechamento."
        actions={<Link href="/dashboard/relatorios" className="ds-button ds-button--secondary">Ver relatórios</Link>} />
      <SetupHints screen="caixa" />
      <HowTo id="caixa" />
      <Tabs label="Caixa" selected={tab} onSelect={setTab} items={[{ id: "operacao", label: "Operação" }, { id: "historico", label: "Histórico" }]}>
        {tab === "historico" ? <CashHistory /> : (
          <div className="controlecaixa__stack">
            {error && <StateMessage tone="danger" title="Não foi possível atualizar o caixa" action={<Button onClick={reload}>Tentar novamente</Button>}>{error}</StateMessage>}
            {!state && !error && <StateMessage title="Carregando caixa…" busy />}
            {lastClosing && <StateMessage tone={lastClosing.differenceCents === 0 ? "success" : "warning"} title="Caixa fechado com sucesso" action={<Button onClick={dismissClosing}>Dispensar</Button>}>
              {lastClosing.differenceCents === 0 ? "O valor contado corresponde ao esperado." : (lastClosing.differenceCents > 0 ? "Sobrou " : "Faltou ") + formatCents(Math.abs(lastClosing.differenceCents)) + ". O detalhe fica na aba Histórico."}
            </StateMessage>}
            {state?.ruleChangeNotice && <StateMessage tone="info" title={state.ruleChangeNotice.text} action={<Button onClick={async () => {
              setNoticeError(await dismissRuleNotice(state.ruleChangeNotice!.id));
            }}>Dispensar</Button>} />}
            {noticeError && <StateMessage tone="danger" title={noticeError} />}
            {status}
            {state && (!session ? (
              <>
                <OpenCashCard onOpen={open} />
                {settings}
              </>
            ) : (
              <>
                {state.stale && <StaleWarning />}
                <SessionSummaryCard session={session} expectedBalanceCents={state.expectedBalanceCents} summary={state.summary} />
                <div className="controlecaixa__desk">
                  <div className="controlecaixa__work" key={session.id}>
                    <div className="controlecaixa__action-bar" role="group" aria-label="O que você quer fazer?">
                      {ACTIONS.map((item) => (
                        <button key={item.id} type="button" className="controlecaixa__action" data-tone={item.tone}
                          aria-expanded={action === item.id} aria-controls={"caixa-acao-" + item.id}
                          onClick={() => setAction((current) => current === item.id ? null : item.id)}>
                          <span className="controlecaixa__action-icon" aria-hidden="true"><Icon name={item.icon} size={20} /></span>
                          <span><strong>{item.label}</strong><small>{item.sub}</small></span>
                        </button>
                      ))}
                    </div>
                    {!action && <p className="controlecaixa__hint controlecaixa__pick">Escolha acima o que você quer fazer. Toda entrada e saída de dinheiro da gaveta precisa ser registrada para o fechamento bater.</p>}
                    <ActionPanel id="caixa-acao-SUPRIMENTO" hidden={action !== "SUPRIMENTO"} title="Colocar dinheiro na gaveta"
                      hint="Use quando entrar dinheiro que não é venda: mais troco, aporte do dono etc. Vendas em dinheiro já entram sozinhas.">
                      <CashMovementEditor fixedType="SUPRIMENTO" onConfirm={addMovement} />
                    </ActionPanel>
                    <ActionPanel id="caixa-acao-SANGRIA" hidden={action !== "SANGRIA"} title="Tirar dinheiro da gaveta"
                      hint={<>Use quando sair dinheiro da gaveta: pagar fornecedor, levar ao cofre ou banco, retirada do dono.{limit !== undefined && <> {limit === 0 ? "Hoje só o dono pode tirar dinheiro." : "A equipe pode tirar até " + formatCents(limit) + " por caixa (somando todas as saídas)."}</>}</>}>
                      <CashMovementEditor fixedType="SANGRIA" onConfirm={addMovement} />
                    </ActionPanel>
                    <ActionPanel id="caixa-acao-FECHAR" hidden={action !== "FECHAR"} title="Fechar caixa"
                      hint={<>Conte <strong>todo</strong> o dinheiro da gaveta e digite o total. Primeiro mostramos a comparação com o saldo esperado ({formatCents(state.expectedBalanceCents)}); o caixa só fecha quando você confirmar.</>}>
                      <CashCloseEditor onPreview={previewClose} onConfirm={close} />
                    </ActionPanel>
                  </div>
                  <MovementsList movements={session.movements} title="Movimentações deste caixa" />
                </div>
                {settings}
              </>
            ))}
          </div>
        )}
      </Tabs>
    </main>
  );
}
