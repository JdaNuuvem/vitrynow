"use client";

import { useEffect, useRef, useState } from "react";
import type { Deliverer, Order } from "@/core/domain/orders";
import { StateMessage } from "@/shared/design/components";
import { Modal } from "@/shared/ui/Modal";
import { OrderDetailView, type DetailHandlers } from "./OrderDetailView";
import { useOrderDetail } from "./useOrderDetail";
import { ManualRefundAction, ManualRefundRecord } from "./ManualRefundAction";
import { OrderExtraActions } from "./OrderExtraActions";
import { PixReceivedAction, needsPixCheck } from "./PixReceivedAction";
import { PaymentProofView } from "./PaymentProofView";
import { OrderTimeline } from "./OrderTimeline";
import { CancelRequestBox } from "./CancelRequestBox";
import { RemakeAction } from "./RemakeAction";
import { orderLabel } from "@/shared/format/orderCode";
import { usePanelServices } from "@/core/services/PanelServices";
import { CancelItemDialog } from "../components/CancelItemDialog";
import { explainOrderError } from "../orderErrors";
import type { CancelItemTarget } from "../orderItemEdit";

type Props = {
  orderId: string;
  // O que o quadro já sabe deste pedido: dá o título enquanto o detalhe carrega.
  listOrder: Order | undefined;
  // Muda quando o quadro mudou o pedido: o detalhe recarrega sozinho.
  refreshKey: string;
  deliverers: Deliverer[];
  nowMs: number;
  busy: boolean;
  canRetryRefund: boolean;
  // ≥ 1100 px: painel lateral que NÃO é modal (o quadro segue à vista). Abaixo: folha modal com foco preso.
  desktop: boolean;
  onClose: () => void;
} & DetailHandlers;

// Detalhe do pedido (spec 11 §2). Abrir nunca muda o pedido; as ações vêm do servidor (allowedTransitions/blocked).
export function OrderDetailPanel({ orderId, listOrder, refreshKey, deliverers, nowMs, busy, canRetryRefund, desktop, onClose, ...handlers }: Props) {
  const { state, retry, refreshing } = useOrderDetail(orderId, refreshKey);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const detail = state.status === "ready" ? state.order : state.status === "error" ? state.order : null;
  const code = detail?.code ?? listOrder?.code ?? null;
  const title = code ? `${orderLabel(code)}` : "Pedido";
  const { orders } = usePanelServices();
  // P6: folha de cancelar UM item (o pedido segue; o detalhe recarrega depois).
  const [itemTarget, setItemTarget] = useState<CancelItemTarget | null>(null);

  // Painel lateral: o foco entra no título ao abrir (e ao trocar de pedido). A folha modal já leva o foco ao diálogo.
  useEffect(() => {
    if (desktop) titleRef.current?.focus({ preventScroll: true });
  }, [desktop, orderId]);

  // Esc fecha o painel lateral, mas não enquanto outra janela (cancelar, MFA) está aberta por cima: ela cuida do próprio Esc.
  useEffect(() => {
    if (!desktop) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [desktop, onClose]);

  const content = (
    <>
      <div className="pedido-detalhe__head">
        <h2 id="pedido-detalhe-titulo" ref={titleRef} tabIndex={-1}>
          {title}
        </h2>
        <button type="button" className="pedido-detalhe__close" onClick={onClose} aria-label="Fechar detalhe do pedido">
          <span aria-hidden="true">✕</span>
        </button>
      </div>

      {state.status === "loading" && (
        <div role="status" className="pedidos__loading">
          <span className="pedidos__spinner" aria-hidden="true" />
          Carregando pedido…
        </div>
      )}

      {state.status === "notfound" && (
        <p role="alert" className="pedido-detalhe__empty">
          Pedido não encontrado.
        </p>
      )}

      {state.status === "error" && (
        <div role="alert" className="pedidos__notice">
          <span>Não foi possível abrir o pedido.</span>
          <button type="button" className="pedidos__retry" onClick={retry}>
            Tentar de novo
          </button>
        </div>
      )}

      {detail && <>
        {/* P5 (auditoria de exceções): o servidor marcou divergência no pagamento (cobrança em dobro, estorno depois de o pedido
            andar). O texto interno fica no servidor; a tela só avisa que precisa conferir, antes de qualquer outra ação. */}
        {detail.payment?.reconcileRequired && (
          <StateMessage tone="warning" title="Pagamento para conferir">
            O provedor registrou algo diferente deste pedido (por exemplo, cobrança em dobro ou estorno depois de o pedido andar).
            Confira no app do provedor e com o cliente antes de devolver ou cobrar de novo.
          </StateMessage>
        )}
        {/* P12 (D4): produto do pedido esgotou (manual ou pelo estoque) antes do aceite. */}
        {detail.soldOutItems && detail.soldOutItems.length > 0 && (
          <StateMessage tone="warning" title={`Esgotado: ${detail.soldOutItems.join(", ")}`}>
            Este pedido chegou antes de o produto esgotar. Confira com a cozinha antes de aceitar; se não houver, cancele o item ou o pedido.
          </StateMessage>
        )}
        {/* P7 (auditoria de exceções): pedido de cancelamento em aberto; quem decide (dono ou gerente) decide aqui. */}
        {state.status === "ready" && detail.cancelRequest && (
          <CancelRequestBox key={`cancelamento-${detail.id}`} order={detail} onOpenCancel={handlers.onOpenCancel} onChanged={retry} />
        )}
        <OrderDetailView order={detail} deliverers={deliverers} nowMs={nowMs} busy={busy} canRetryRefund={canRetryRefund} onRetryContact={retry} retryingContact={refreshing} {...handlers}
          onCancelItem={state.status === "ready" ? setItemTarget : undefined} />
        {detail.payment?.refundManual && <ManualRefundRecord />}
        {state.status === "ready" && canRetryRefund && detail.status !== "CONCLUIDO" && detail.paymentMethod === "PIX"
          && (detail.payment?.status === "APROVADO" || detail.payment?.status === "ESTORNO_PENDENTE")
          && <ManualRefundAction key={detail.id} order={detail} onRegistered={retry} />}
        {state.status === "ready" && detail.paymentProof && <PaymentProofView key={`proof-${detail.id}`} orderId={detail.id} proof={detail.paymentProof} />}
        {state.status === "ready" && needsPixCheck(detail) && <PixReceivedAction key={`pix-${detail.id}`} order={detail} onConfirmed={retry} />}
        {state.status === "ready" && <OrderExtraActions key={`extra-${detail.id}`} order={detail} owner={canRetryRefund} onChanged={retry} />}
        {/* P10 (auditoria de exceções): prato de mesa que faltou, foi para a mesa errada ou voltou; só quando o servidor deixa. */}
        {state.status === "ready" && <RemakeAction key={`refazer-${detail.id}`} order={detail} onRemade={retry} />}
        {/* P1 (auditoria de exceções): quem fez o quê e quando, do começo ao fim. */}
        {detail.timeline && <OrderTimeline entries={detail.timeline} />}
        {itemTarget && (
          <CancelItemDialog
            target={itemTarget}
            onClose={() => setItemTarget(null)}
            onConfirm={async (draft) => {
              const reason = draft.code === "OUTRO" ? { code: draft.code, text: draft.text.trim() } : { code: draft.code ?? "" };
              const result = await orders.cancelItem(itemTarget.order.id, itemTarget.item.id, { reason, ...(draft.stockWasted ? { stockWasted: true } : {}) });
              if (!result.ok) return explainOrderError(result).message;
              retry();
              return null;
            }}
          />
        )}
      </>}
    </>
  );

  if (!desktop) {
    return (
      <Modal open onClose={onClose} labelledBy="pedido-detalhe-titulo" width={560} sheetOnMobile>
        <div className="pedidos-detalhe pedidos-detalhe--sheet">{content}</div>
      </Modal>
    );
  }
  return (
    <aside className="pedidos-detalhe" aria-label={code ? `Detalhe do pedido ${code}` : "Detalhe do pedido"}>
      {content}
    </aside>
  );
}
