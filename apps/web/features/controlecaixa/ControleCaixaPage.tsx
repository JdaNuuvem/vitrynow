"use client";

import "@/shared/ui/ui.css";
import { useState } from "react";
import Link from "next/link";
import { formatCents } from "@/shared/format/money";
import { Button, PageHeading, StateMessage, StatusBadge } from "@/shared/design/components";
import { Icon } from "@/shared/icons/Icon";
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

export function ControleCaixaPage() {
  const { state, error, reload, open, close, addMovement, previewClose, lastClosing, dismissClosing, dismissRuleNotice } = useCashier();
  const [tab, setTab] = useState<"operacao" | "historico">("operacao");
  const [noticeError, setNoticeError] = useState<string | null>(null);
  const withdrawalLimit = state?.staffWithdrawalLimitCents !== undefined && (
    <details className="controlecaixa__disclosure controlecaixa__limit">
      <summary>Limite de sangria<Icon name="chevronDown" size={18} /></summary>
      <WithdrawalLimit currentCents={state.staffWithdrawalLimitCents} onSaved={reload} />
    </details>
  );

  return (
    <main className="controlecaixa">
      <PageHeading title="Caixa" description={state && <StatusBadge tone={state.session ? "success" : "neutral"}>{state.session ? "Caixa aberto" : "Caixa fechado"}</StatusBadge>}
        actions={<Link href="/dashboard/relatorios" className="ds-button ds-button--secondary">Ver relatórios</Link>} />
      <SetupHints screen="caixa" />
      <HowTo id="caixa" />
      <Tabs label="Caixa" selected={tab} onSelect={setTab} items={[{ id: "operacao", label: "Operação" }, { id: "historico", label: "Histórico" }]}>
        {tab === "historico" ? <CashHistory /> : (
          <div className="controlecaixa__stack">
            {error && <StateMessage tone="danger" title="Não foi possível atualizar o caixa" action={<Button onClick={reload}>Tentar novamente</Button>}>{error}</StateMessage>}
            {!state && !error && <StateMessage title="Carregando caixa…" busy />}
            {lastClosing && <StateMessage tone="success" title="Caixa fechado" action={<Button onClick={dismissClosing}>Dispensar</Button>}>
              {lastClosing.differenceCents === 0 ? "O valor contado corresponde ao esperado." : (lastClosing.differenceCents > 0 ? "Sobrou " : "Faltou ") + formatCents(Math.abs(lastClosing.differenceCents))}
            </StateMessage>}
            {state?.ruleChangeNotice && <StateMessage tone="info" title={state.ruleChangeNotice.text} action={<Button onClick={async () => {
              setNoticeError(await dismissRuleNotice(state.ruleChangeNotice!.id));
            }}>Dispensar</Button>} />}
            {noticeError && <StateMessage tone="danger" title={noticeError} />}
            {state && (!state.session ? (
              <div className="controlecaixa__opening">
                <OpenCashCard onOpen={open} />
                {withdrawalLimit}
              </div>
            ) : (
              <>
                {state.stale && <StaleWarning />}
                <SessionSummaryCard session={state.session} expectedBalanceCents={state.expectedBalanceCents} />
                <div className="controlecaixa__desk">
                  <div className="controlecaixa__actions" key={state.session.id}>
                    <details className="controlecaixa__disclosure controlecaixa__movement-editor">
                      <summary>Nova movimentação<Icon name="chevronDown" size={18} /></summary>
                      <CashMovementEditor onConfirm={addMovement} />
                    </details>
                    <details className="controlecaixa__disclosure">
                      <summary>Fechamento<Icon name="chevronDown" size={18} /></summary>
                      <CashCloseEditor onPreview={previewClose} onConfirm={close} />
                    </details>
                    {withdrawalLimit}
                  </div>
                  <MovementsList movements={state.session.movements} />
                </div>
              </>
            ))}
          </div>
        )}
      </Tabs>
    </main>
  );
}
