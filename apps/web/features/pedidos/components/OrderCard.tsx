"use client";

import { statusLabel, TYPE_LABELS } from "@/core/domain/orderLabels";
import { IFOOD_ACCEPT_LIMIT_MIN, isIfoodOrder, ORDER_STATUSES, type Deliverer, type Order } from "@/core/domain/orders";
import { PAYMENT_LABELS } from "@/features/caixa/paymentLabels";
import { formatCents } from "@/shared/format/money";
import { Icon, type IconName } from "@/shared/icons/Icon";
import { ageLevel, ageText, orderAgeMinutes } from "../orderAge";
import type { CardAction } from "../orderActions";
import { OrderActions } from "./OrderActions";
import { cancelRequestCardText } from "../cancelRequest";

type OrderCardProps = {
  order: Order;
  deliverers: Deliverer[];
  nowMs: number;
  busy?: boolean;
  // Sem ações: pedido no coletor "Outros" (status que esta tela não conhece). Mostra, não opera.
  readOnly?: boolean;
  // Só o dono tenta o estorno de novo (a API recusa o resto). Papel desconhecido conta como "não é o dono".
  canRetryRefund?: boolean;
  // Tocar no número do pedido abre o detalhe (a área de toque cobre o cartão todo, ver pedidos-detalhe.css). Nunca avança o pedido.
  onOpen?: (order: Order) => void;
  onAdvance: (order: Order, action: CardAction) => void;
  onOpenCancel: (order: Order, action: CardAction) => void;
  onUndo: (order: Order) => void;
  onRetryRefund: (order: Order) => void;
  onAssignDeliverer: (order: Order, delivererId: string) => void;
  // P7: pedir o cancelamento (quem não pode cancelar).
  onRequestCancel?: (order: Order) => void;
};

const channelIcon: Record<Order["type"], IconName> = { DELIVERY: "delivery", MESA: "mesa", BALCAO: "pickup" };

// Progresso do pedido em bolinhas (Pendente → Concluído): a etapa exata fica à vista mesmo com 2 etapas na mesma faixa.
const PROGRESS: readonly string[] = ORDER_STATUSES.filter((status) => status !== "CANCELADO");
function progressOf(status: string) {
  const index = PROGRESS.indexOf(status);
  return index < 0 ? null : { step: index + 1, total: PROGRESS.length };
}

// Selos de situação de pagamento (spec 02 §2): no máximo 2, o texto sempre diz o estado.
export function paymentBadges(order: Order): { text: string; tone: "ok" | "warn" | "danger" }[] {
  const badges: { text: string; tone: "ok" | "warn" | "danger" }[] = [];
  if (order.payment?.refundPending) badges.push({ text: "Estorno pendente", tone: "danger" });
  else if (order.payment?.status === "APROVADO") badges.push({ text: "PIX pago ✓", tone: "ok" });
  else if (order.payment?.status === "REEMBOLSADO") badges.push({ text: "Estornado", tone: "ok" });
  else if (order.payment?.status === "PENDENTE") badges.push({ text: "Pagamento pendente", tone: "warn" });
  // Pix pela chave da loja (sem Mercado Pago): a equipe confere no banco e confirma no detalhe do pedido.
  else if (order.paymentMethod === "PIX" && !order.payment && order.status !== "CANCELADO") badges.push(order.paidAt ? { text: "Pix recebido ✓", tone: "ok" } : { text: "Pix a conferir", tone: "warn" });
  return badges.slice(0, 2);
}

export function OrderCard({ order, deliverers, nowMs, busy = false, readOnly = false, canRetryRefund = false, onOpen, onAdvance, onOpenCancel, onUndo, onRetryRefund, onAssignDeliverer, onRequestCancel }: OrderCardProps) {
  const selectable = deliverers.filter((deliverer) => deliverer.active || deliverer.id === order.delivererId);
  const minutes = orderAgeMinutes(order, nowMs);
  const level = ageLevel(minutes, order.status);
  const age = ageText(minutes);
  const badges = paymentBadges(order);
  const itemsText = order.items.map((item) => `${item.quantity}× ${item.productName}`);
  const shownItems = itemsText.slice(0, 2);
  const hiddenItems = itemsText.length - 2;
  const progress = progressOf(order.status);
  // "Receber → Dinheiro": só quando ainda falta receber (pago online já aparece no selo de pagamento)
  const paid = order.payment?.status === "APROVADO" || !!order.paidAt;
  const payLabel = !paid && order.paymentMethod ? (PAYMENT_LABELS[order.paymentMethod as keyof typeof PAYMENT_LABELS] ?? null) : null;
  const ifood = isIfoodOrder(order);
  const acceptLeft = ifood && order.status === "PENDENTE" && minutes !== null ? Math.max(0, IFOOD_ACCEPT_LIMIT_MIN - minutes) : null;

  return (
    <article className="pedidos-card" aria-label={`Pedido ${order.code}`} data-order-id={order.id} data-urgency={level}>
      <div className="pedidos-card__head">
        <span className="pedidos-card__customer">{order.customerName ?? "Cliente não informado"}</span>
        {progress && (
          <span className="pedidos-card__progress" role="img" aria-label={`${statusLabel(order.status)}, etapa ${progress.step} de ${progress.total}`}>
            {PROGRESS.map((status, index) => <span key={status} data-done={index < progress.step || undefined} />)}
          </span>
        )}
      </div>
      <div className="pedidos-card__meta">
        {onOpen ? (
          <button type="button" className="pedidos-card__open" aria-label={`Abrir pedido ${order.code}`} onClick={() => onOpen(order)}>
            <strong>#{order.code}</strong>
          </button>
        ) : (
          <strong>#{order.code}</strong>
        )}
        {age && (
          <span className={`pedidos-card__age pedidos-card__age--${level}`}>
            {level === "ok" && <Icon name="clock" size={14} />}
            {level === "danger" && <span aria-hidden="true">⛔ </span>}
            {level === "warn" && <span aria-hidden="true">⚠ </span>}
            {age}
          </span>
        )}
      </div>
      <div className="pedidos-card__context">
        <span className="pedidos-card__channel">
          <Icon name={channelIcon[order.type] ?? "orders"} size={16} />
          <span>{order.tableLabel ?? TYPE_LABELS[order.type] ?? order.type}</span>
        </span>
        <span className="pedidos-card__chip">{statusLabel(order.status)}</span>
        {order.paymentProof?.sentAt && <span className="pedidos-card__proof" title="O cliente enviou o comprovante do Pix">Comprovante</span>}
        {ifood && <span className="pedidos-card__ifood">iFood{order.external?.displayId ? ` #${order.external.displayId}` : ""}</span>}
      </div>
      {/* P7: pedido de cancelamento em aberto; o cartão avisa todo mundo (a decisão fica no detalhe). */}
      {order.cancelRequest && (
        <p className="pedidos-card__cancel-request" role="status">
          {cancelRequestCardText(order.cancelRequest)}
        </p>
      )}
      {/* P12 (D4): produto esgotou depois que o pedido chegou (ainda não aceito): confira antes de aceitar. */}
      {order.soldOutItems && order.soldOutItems.length > 0 && (
        <p className="pedidos-card__sold-out" role="status">Esgotado: {order.soldOutItems.join(", ")}</p>
      )}
      {acceptLeft !== null && (
        <p className={`pedidos-card__ifood-timer${acceptLeft <= 3 ? " is-urgent" : ""}`} role="status">
          {acceptLeft > 0 ? `Aceite em até ${acceptLeft} min ou o iFood cancela` : "Prazo do iFood esgotado: aceite agora"}
        </p>
      )}
      <div className="pedidos-card__body">
        {shownItems.length > 0 && <ul className="pedidos-card__items" aria-label="Itens do pedido">
          {shownItems.map((item, index) => <li key={order.items[index].id}>{item}</li>)}
          {hiddenItems > 0 && <li className="pedidos-card__remaining">+{hiddenItems} {hiddenItems === 1 ? "item" : "itens"}</li>}
        </ul>}
        <div className="pedidos-card__pay">
          <span className="pedidos-card__pay-info">
            {payLabel && <span className="pedidos-card__pay-method">Receber → {payLabel}</span>}
            {badges.map((badge) => (
              <span key={badge.text} className={`pedidos-card__badge pedidos-card__badge--${badge.tone}`}>
                {badge.text}
              </span>
            ))}
          </span>
          <span className="pedidos-card__total">{formatCents(order.totalCents)}</span>
        </div>
      </div>

      {order.type === "DELIVERY" && !readOnly && (
        <select value={order.delivererId ?? ""} onChange={(event) => onAssignDeliverer(order, event.target.value)} aria-label={`Entregador do pedido ${order.code}`}>
          <option value="">Sem entregador</option>
          {selectable.map((deliverer) => (
            <option key={deliverer.id} value={deliverer.id}>
              {deliverer.name}
            </option>
          ))}
        </select>
      )}

      {!readOnly && (
        <OrderActions order={order} busy={busy} canRetryRefund={canRetryRefund} onAdvance={onAdvance} onOpenCancel={onOpenCancel} onUndo={onUndo} onRetryRefund={onRetryRefund} onRequestCancel={onRequestCancel} />
      )}
    </article>
  );
}
