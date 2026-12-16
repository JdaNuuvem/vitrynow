import type { AllowedTransition, BlockedReasonCode, BlockedTransition, Order, OrderStatus } from "@/core/domain/orders";

// Regras do card de pedido (spec 02 §2, contrato B3 §1/§8/§9). Tudo puro: a tela só desenha o que
// sai daqui. A regra de negócio NÃO é duplicada no front: os botões vêm de `allowedTransitions`
// (o que o servidor aceita) e `blocked` (o que existe mas este usuário não pode, com o motivo).

// Textos do catálogo do Leonardo (leonardo\catalogo-codigos-erro.md §5b). O front nunca mostra o código.
export const BLOCK_REASON_TEXT: Record<BlockedReasonCode, string> = {
  REFUND_REQUIRES_OWNER: "Só o dono pode cancelar pedido pago.",
  // D1 (decisão do dono, 15/12/2026): o gerente também cancela depois do preparo.
  CANCEL_AFTER_PREP_OWNER_ONLY: "Só o dono ou o gerente pode cancelar depois que o preparo começou.",
  UNDO_WINDOW_EXPIRED: "Só o dono pode voltar este pedido.",
  // P10: "Entregue na mesa" volta só nos primeiros 15 min (dono e gerente). Depois: Refazer ou Mudar de mesa.
  DELIVERY_UNDO_EXPIRED: "A entrega só volta nos primeiros 15 min.",
  REFUND_PENDING: "O estorno deste pedido está em andamento.",
  AWAITING_PAYMENT: "Aguardando o pagamento do cliente.",
  CASH_CLOSED_OWNER_ONLY: "Só o dono pode cancelar pedido de caixa fechado.",
  ORDER_ALREADY_RECEIVED: "Esta mesa já foi recebida. Peça ao dono para estornar o recebimento.",
  FORBIDDEN_ROLE: "Seu perfil não permite esta ação.",
};

// P7: com o pedido de cancelamento em aberto, quem não decide vê que está aguardando (no lugar do botão bloqueado).
export const CANCEL_REQUEST_WAITING_TEXT = "Cancelamento pedido. Aguardando o dono ou o gerente.";

// Quem não é o dono não vê "Tentar estorno" habilitado: a API recusa com FORBIDDEN_ROLE (Deming, A1).
export const RETRY_REFUND_OWNER_ONLY_TEXT = "Só o dono pode tentar o estorno de novo.";

// Em pedido NOVO a recusa de pedido pago tem texto próprio ("recusar", não "cancelar").
const REFUND_REQUIRES_OWNER_ON_NEW = "Só o dono pode recusar pedido pago.";
// Código que a API devolver e que este front ainda não conhece: texto seguro, nunca o código cru.
const UNKNOWN_REASON_TEXT = "Esta ação não está disponível agora.";

export function blockReasonText(reason: string, status?: OrderStatus): string {
  if (reason === "REFUND_REQUIRES_OWNER" && status === "PENDENTE") return REFUND_REQUIRES_OWNER_ON_NEW;
  return BLOCK_REASON_TEXT[reason as BlockedReasonCode] ?? UNKNOWN_REASON_TEXT;
}

export type CardAction = {
  to: OrderStatus;
  label: string;
  kind: "ADVANCE" | "CANCEL";
  primary: boolean;
  requiresReason: boolean;
  // `refund`: a confirmação é "Cancelar e estornar R$ X" (só dono, PIX aprovado).
  refund: boolean;
  // Presente só quando o botão existe mas está desabilitado: o texto vai no botão, não o código.
  disabledReason: string | null;
};

export type CardActions = {
  // No máximo um botão principal (a próxima etapa do fluxo).
  primary: CardAction | null;
  // Recusar, para pedido novo (PENDENTE): fica ao lado do principal.
  secondary: CardAction | null;
  // Menu ⋯: cancelar em pedido já aceito.
  menu: CardAction[];
  undo: { enabled: boolean; reason: string | null };
  // Estorno pendente trava tudo menos "Tentar estorno" (RN-B3-01).
  refundPending: boolean;
  // P7: "CAN_REQUEST" = este usuário não cancela mas pode PEDIR; "WAITING" = já pediram e quem decide é outro; null = nada.
  cancelRequest: "CAN_REQUEST" | "WAITING" | null;
};

function fromAllowed(t: AllowedTransition): CardAction {
  return {
    to: t.to,
    label: t.label,
    kind: t.kind,
    primary: Boolean(t.primary),
    requiresReason: Boolean(t.requires?.reason),
    refund: Boolean(t.requires?.refund),
    disabledReason: null,
  };
}

// Transição que existe mas está bloqueada: o servidor manda só `to` e `reason`; o rótulo vem do
// padrão por tipo (cancelar/recusar) porque a API não manda `label` em `blocked`.
function fromBlocked(b: BlockedTransition, status: OrderStatus): CardAction {
  const cancelling = b.to === "CANCELADO";
  return {
    to: b.to,
    label: cancelling ? (status === "PENDENTE" ? "Recusar" : "Cancelar") : "Avançar",
    kind: cancelling ? "CANCEL" : "ADVANCE",
    primary: false,
    requiresReason: cancelling,
    refund: false,
    disabledReason: blockReasonText(b.reason, status),
  };
}

// O estorno desse pedido já foi pedido e ainda não foi aceito. Sai do DADO do pedido (a API manda `refundPending` e o
// status ESTORNO_PENDENTE), nunca de estado local de tela: reabrir a folha depois tem de continuar de onde parou.
// A12: estorno ENCERRADO (`refundAbandoned`) não está mais em andamento, mesmo com o status ainda ESTORNO_PENDENTE; e quando a
// API manda `refundPending` (já descontado o encerrado), ele é a resposta. O status sozinho só vale para API antiga, sem os campos.
export function isRefundPending(order: Order): boolean {
  const payment = order.payment;
  if (!payment || payment.refundAbandoned) return false;
  if (typeof payment.refundPending === "boolean") return payment.refundPending;
  return payment.status === "ESTORNO_PENDENTE";
}

// API-67: em LEGACY a impressora não avisa a cozinha de um cancelamento, então o dono cancelaria comida já impressa sem
// que a cozinha saiba. A faixa só aparece com LEGACY EXPLÍCITO e `printedAt` presente: nunca em QUEUE, nunca com o campo
// ausente (API antiga) ou com valor desconhecido (em dúvida, sem faixa para não alarmar à toa).
export function kitchenNotWarned(order: Order): boolean {
  return order.printMode === "LEGACY" && Boolean(order.printedAt);
}

export function deriveCardActions(order: Order): CardActions {
  const allowed = (order.allowedTransitions ?? []).map(fromAllowed);
  const blocked = (order.blocked ?? []).map((b) => fromBlocked(b, order.status));
  const all = [...allowed, ...blocked];

  const primary = allowed.find((a) => a.primary && a.kind === "ADVANCE") ?? null;
  // Em pedido novo, "Recusar" (ou "Recusar e estornar") é o botão ao lado do principal.
  const cancels = all.filter((a) => a.kind === "CANCEL");
  const secondary = order.status === "PENDENTE" ? (cancels[0] ?? null) : null;
  // P7: pedir (ou aguardar) substitui o "Cancelar" bloqueado no menu: o motivo do bloqueio já está no caminho que sobra.
  const cancelRequest = order.canRequestCancel ? "CAN_REQUEST" : order.cancelRequest && !order.canDecideCancelRequest ? "WAITING" : null;
  const menu = order.status === "PENDENTE" ? [] : cancelRequest ? cancels.filter((a) => !a.disabledReason) : cancels;

  const refundPending = isRefundPending(order);
  const undoBlocked = (order.blocked ?? []).find((b) => b.reason === "UNDO_WINDOW_EXPIRED" || b.reason === "DELIVERY_UNDO_EXPIRED");

  return {
    primary,
    secondary,
    menu,
    undo: {
      enabled: Boolean(order.canUndo) && !refundPending,
      reason: refundPending
        ? BLOCK_REASON_TEXT.REFUND_PENDING
        : undoBlocked
          ? BLOCK_REASON_TEXT[undoBlocked.reason]
          : null,
    },
    refundPending,
    cancelRequest,
  };
}

// Rótulo do botão de confirmar da folha de cancelamento: repete o efeito e o valor, nunca "Tem certeza?".
export function confirmCancelLabel(order: Order, moneyOrHidden: (cents: number) => string): string {
  const refund = (order.allowedTransitions ?? []).some((t) => t.kind === "CANCEL" && t.requires?.refund);
  if (refund) {
    return `${order.status === "PENDENTE" ? "Recusar e estornar" : "Cancelar e estornar"} ${moneyOrHidden(order.totalCents)}`;
  }
  return order.status === "PENDENTE" ? "Recusar pedido" : "Cancelar pedido";
}
