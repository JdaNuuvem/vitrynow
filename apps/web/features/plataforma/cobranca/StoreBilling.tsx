"use client";

import "./cobranca.css";
import type { PlatformSubscriptionPayment } from "@meucardapio/shared-types";
import { useState } from "react";
import { Button, DataTable, Panel } from "@/shared/design/components";
import { formatCents } from "@/shared/format/money";
import { formatDay } from "../gestao/businessModel";
import { usePlatform } from "../PlatformShell";
import { PlatformState } from "../PlatformUi";
import { billingActions, PAYMENT_STATUS_LABEL, paymentSource } from "./billingModel";
import { CourtesyDialog } from "./CourtesyDialog";
import { ManualPaymentDialog } from "./ManualPaymentDialog";
import { SubscriptionChangeDialog, type SubscriptionChange } from "./SubscriptionChangeDialog";

type Subscription = { status: string; planCode: string | null; currentPeriodEnd: string | null } | null;

/** Painel "Cobrança" da ficha da loja: histórico de pagamentos (Mercado Pago e manuais) e, para ADMIN, as ações de cobrança. */
export function StoreBilling({ storeId, storeName, subscription, payments, onChanged }: {
  storeId: string; storeName: string; subscription: Subscription; payments: PlatformSubscriptionPayment[]; onChanged: (message: string) => void;
}) {
  const { session } = usePlatform();
  const [dialog, setDialog] = useState<"pay" | "courtesy" | SubscriptionChange | null>(null);
  const admin = session.role === "ADMIN";
  const can = billingActions(subscription);
  const done = (message: string) => { setDialog(null); onChanged(message); };

  return <Panel title="Cobrança" className="platform-billing" actions={admin ? <div className="platform-actions">
    <Button variant="primary" onClick={() => setDialog("pay")}>Registrar pagamento</Button>
    {can.changePlan && <Button onClick={() => setDialog("plan")}>Trocar plano</Button>}
    <Button onClick={() => setDialog("courtesy")}>Conceder cortesia</Button>
    {can.resume && <Button onClick={() => setDialog("resume")}>Desfazer cancelamento</Button>}
    {can.cancel && <Button variant="quiet" onClick={() => setDialog("cancel")}>Cancelar assinatura</Button>}
  </div> : undefined}>
    {!admin && <p className="platform-muted">Registrar pagamentos e mudar a assinatura é só para administradores.</p>}
    {!payments.length ? <PlatformState>Nenhum pagamento registrado.</PlatformState> :
      <DataTable label="Pagamentos da assinatura" headers={["Pago em", "Plano", "Meses", "Forma", "Situação", "Valor"]}>
        {payments.map((p) => <tr key={p.id}>
          <td>{formatDay(p.paidAt ?? p.createdAt)}</td>
          <td>{p.planName ?? p.planCode}</td>
          <td>{p.periods}</td>
          <td>{paymentSource(p)}
            {p.reference && <small>Ref.: {p.reference}</small>}
            {p.note && <small>{p.note}</small>}
            {p.recordedBy && <small>Registrado por {p.recordedBy}</small>}
          </td>
          <td>{PAYMENT_STATUS_LABEL[p.status] ?? p.status}</td>
          <td>{formatCents(p.amountCents)}</td>
        </tr>)}
      </DataTable>}
    {dialog === "pay" && <ManualPaymentDialog storeId={storeId} storeName={storeName} currentPlanCode={subscription?.planCode ?? null}
      onClose={() => setDialog(null)} onDone={done} />}
    {dialog === "courtesy" && <CourtesyDialog storeId={storeId} storeName={storeName} currentPlanCode={subscription?.planCode ?? null}
      periodEnd={subscription?.status === "TRIAL" ? null : subscription?.currentPeriodEnd ?? null} onClose={() => setDialog(null)} onDone={done} />}
    {dialog && dialog !== "pay" && dialog !== "courtesy" && <SubscriptionChangeDialog storeId={storeId} storeName={storeName} change={dialog}
      currentPlanCode={subscription?.planCode ?? null} periodEnd={subscription?.currentPeriodEnd ?? null}
      onClose={() => setDialog(null)} onDone={done} />}
  </Panel>;
}
