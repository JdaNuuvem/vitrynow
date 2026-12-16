import type { OrderStatus, OrderType, PaymentStatus } from "@meucardapio/db";
import { FINAL_ORDER_STATUSES, panelRoleSchema, type PanelRole } from "@meucardapio/shared-types";

// Máquina de estados do pedido (ADR-0007 §3) — única tabela de arestas do sistema. Funções
// puras: sem banco, sem relógio implícito. O servidor decide; a UI só desenha `allowedTransitions`.

export type Role = PanelRole;
export const FINAL_STATUSES: readonly OrderStatus[] = FINAL_ORDER_STATUSES; // SSOT D3: a mesma lista do web
export const UNDO_WINDOW_MS = 2 * 60 * 1000;
// P10 (auditoria de exceções): "Entregue na mesa" por engano. O dono e o gerente voltam a entrega (Concluído → Pronto) nesta janela.
export const DELIVERY_UNDO_WINDOW_MS = 15 * 60 * 1000;

// Motivos de cancelamento escolhidos por pessoas. PAGAMENTO_NAO_APROVADO é só do sistema.
export const HUMAN_REASON_CODES = [
  "CLIENTE_DESISTIU",
  "NAO_ATENDEU_ENDERECO",
  "ITEM_EM_FALTA",
  "FORA_DA_AREA",
  "LOJA_SEM_CAPACIDADE",
  "DUPLICADO_OU_ERRO",
  "AGENDAMENTO_NAO_ATENDIDO", // PRO (pedido agendado)
  "OUTRO",
] as const;
export const SYSTEM_REASON_CODES = [
  "PAGAMENTO_NAO_APROVADO",
  "PAGAMENTO_APOS_CANCELAMENTO",
  "PAGAMENTO_ESTORNADO_NO_PROVEDOR",
  "LOJA_INDISPONIVEL", // entrada em Suspensão (API-09)
  "CANCELADO_NO_IFOOD", // o iFood cancelou (cliente, plataforma ou a própria loja por lá)
] as const;

export type AdvanceTarget = Exclude<OrderStatus, "PENDENTE" | "CANCELADO">;

type OrderFacts = {
  status: OrderStatus;
  type: OrderType;
  awaitingPayment: boolean;
  payment?: { status: PaymentStatus; refundAbandonedAt?: Date | null } | null;
  /** Mesa já recebida: o recebimento é imutável, ninguém cancela (API-24; P5 da auditoria de exceções). */
  receiptId?: string | null;
  /** O dinheiro deste pedido entrou num caixa que JÁ FECHOU: só o dono cancela, com a confirmação (API-59). Também pode vir em `CancelContext.closedCash`. */
  cashClosed?: boolean;
};

// Fatos que dependem do banco (calculados pelo serviço): o dinheiro do pedido entrou num caixa JÁ FECHADO (API-59)?
export type CancelContext = { closedCash?: boolean };

// A11: motivo de bloqueio do cancelamento que vem ANTES do papel (mesa recebida; caixa fechado para funcionário).
function cancelBlockedBy(order: OrderFacts, role: Role, ctx: CancelContext): BlockedReason | null {
  if (order.receiptId) return "ORDER_ALREADY_RECEIVED";
  if ((ctx.closedCash || order.cashClosed) && role !== panelRoleSchema.enum.OWNER) return "CASH_CLOSED_OWNER_ONLY";
  return null;
}

// Próximo passo "para frente" (uma única aresta por estado/tipo).
export function nextAdvance(order: Pick<OrderFacts, "status" | "type">): AdvanceTarget | null {
  switch (order.status) {
    case "PENDENTE":
      return "CONFIRMADO";
    case "CONFIRMADO":
      return "EM_PREPARO";
    case "EM_PREPARO":
      return "PRONTO";
    case "PRONTO":
      return order.type === "DELIVERY" ? "SAIU_PARA_ENTREGA" : "CONCLUIDO";
    case "SAIU_PARA_ENTREGA":
      return order.type === "DELIVERY" ? "CONCLUIDO" : null;
    default:
      return null;
  }
}

export function isAdvanceAllowed(order: OrderFacts, to: OrderStatus): boolean {
  if (nextAdvance(order) !== to) return false;
  if (order.status === "PENDENTE" && order.awaitingPayment) return false;
  return true;
}

// Dinheiro online já recebido (ou com estorno em curso): cancelar exige a saga de estorno.
export function holdsMoney(payment?: { status: PaymentStatus } | null): boolean {
  return payment?.status === "APROVADO" || payment?.status === "ESTORNO_PENDENTE";
}

// A12: estorno EM CURSO = ESTORNO_PENDENTE e não encerrado pelo dono (API-61, `refundAbandonedAt`).
export function isRefundInProgress(payment?: { status: PaymentStatus; refundAbandonedAt?: Date | null } | null): boolean {
  return payment?.status === "ESTORNO_PENDENTE" && !payment.refundAbandonedAt;
}

export type Actor = PanelRole | "CUSTOMER" | "SYSTEM";

/** Poder extra do funcionário. `manager` = função GERENTE (decisão D1 do dono, 15/12/2026): cancela também em preparo e decide os
 *  pedidos de cancelamento. Dinheiro online (estorno com código de segurança) e caixa já fechado continuam só do dono. */
export type CancelPower = { manager?: boolean };
/** Terceiro argumento de allowedTransitions/blockedTransitions: o poder de quem age e os fatos do banco. */
export type CancelOpts = CancelPower & CancelContext;

// Quem pode cancelar o pedido no estado atual (B3.2 do Leonardo).
export function canCancel(order: OrderFacts, actor: Actor, power: CancelPower = {}): boolean {
  if (FINAL_STATUSES.includes(order.status)) return false;
  switch (actor) {
    case panelRoleSchema.enum.OWNER:
    case "SYSTEM":
      return true;
    case panelRoleSchema.enum.STAFF:
      if (power.manager) return !holdsMoney(order.payment);
      // A cozinha (e o resto da equipe) cancela antes do preparo: decisão D2 do dono, sem mudança.
      return (order.status === "PENDENTE" || order.status === "CONFIRMADO") && !holdsMoney(order.payment);
    case "CUSTOMER":
      return order.status === "PENDENTE";
  }
}

export type AllowedTransition = {
  to: OrderStatus;
  label: string;
  kind: "ADVANCE" | "CANCEL";
  primary?: boolean;
  requires?: { reason: boolean; owner: boolean; mfa: boolean; refund: boolean };
};

// Rótulos fixados pela Da Vinci (02 §2/§11). Dependem do destino e do tipo do pedido.
function advanceLabel(order: Pick<OrderFacts, "status" | "type">, to: AdvanceTarget): string {
  switch (to) {
    case "CONFIRMADO":
      return "Aceitar";
    case "EM_PREPARO":
      return "Iniciar preparo";
    case "PRONTO":
      return "Pronto";
    case "SAIU_PARA_ENTREGA":
      return "Saiu para entrega";
    case "CONCLUIDO":
      if (order.type === "DELIVERY") return "Concluir (entregue)";
      return order.type === "MESA" ? "Entregue na mesa" : "Concluir";
  }
}

function cancelLabel(order: Pick<OrderFacts, "status" | "payment">): string {
  const refund = holdsMoney(order.payment);
  if (order.status === "PENDENTE") return refund ? "Recusar e estornar" : "Recusar";
  return refund ? "Cancelar e estornar" : "Cancelar";
}

// Por que um botão NÃO está disponível para este usuário (a UI desenha desabilitado, com o texto do
// catálogo do Leonardo — nunca mostra o código). Contrato B3 §9: UM motivo por transição, o mais
// específico, nesta ordem. OWNER só recebe REFUND_PENDING, AWAITING_PAYMENT e ORDER_ALREADY_RECEIVED.
export const BLOCK_REASONS = [
  "REFUND_PENDING",
  "AWAITING_PAYMENT",
  "ORDER_ALREADY_RECEIVED", // mesa já recebida (ADR-0012 I8): calculado desde a auditoria de exceções (P5)
  "CASH_CLOSED_OWNER_ONLY", // caixa fechado (API-59): calculado desde a auditoria de exceções (P5), só para o funcionário
  "REFUND_REQUIRES_OWNER",
  "CANCEL_AFTER_PREP_OWNER_ONLY",
  "UNDO_WINDOW_EXPIRED",
  "DELIVERY_UNDO_EXPIRED", // P10: passou a janela de desfazer "Entregue na mesa" (vale também para o dono)
  "FORBIDDEN_ROLE",
] as const;
export type BlockedReason = (typeof BLOCK_REASONS)[number];
export type BlockedTransition = { to: OrderStatus; kind: "ADVANCE" | "CANCEL" | "UNDO"; reason: BlockedReason };

const IN_PREPARATION: readonly OrderStatus[] = ["EM_PREPARO", "PRONTO", "SAIU_PARA_ENTREGA"];

export function allowedTransitions(order: OrderFacts, role: Role, opts: CancelOpts = {}): AllowedTransition[] {
  const list: AllowedTransition[] = [];
  const refundPending = isRefundInProgress(order.payment);
  const next = nextAdvance(order);
  if (next && !refundPending && isAdvanceAllowed(order, next)) {
    list.push({ to: next, label: advanceLabel(order, next as AdvanceTarget), kind: "ADVANCE", primary: true });
  }
  // Com estorno em curso só existe "Tentar estorno" (rota própria): não cancela de novo. Mesa já recebida e caixa fechado
  // (para o funcionário) viram botão bloqueado com o motivo, em vez de botão liberado que falha no clique.
  if (!refundPending && !cancelBlockedBy(order, role, opts) && canCancel(order, role, opts)) {
    const refund = holdsMoney(order.payment);
    list.push({
      to: "CANCELADO",
      label: cancelLabel(order),
      kind: "CANCEL",
      requires: { reason: true, owner: refund, mfa: refund, refund },
    });
  }
  return list;
}

export function blockedTransitions(order: OrderFacts, role: Role, opts: CancelOpts = {}): BlockedTransition[] {
  if (FINAL_STATUSES.includes(order.status)) return [];
  const blocked: BlockedTransition[] = [];
  const refundPending = isRefundInProgress(order.payment);
  const next = nextAdvance(order);

  if (next) {
    if (refundPending) blocked.push({ to: next, kind: "ADVANCE", reason: "REFUND_PENDING" });
    else if (!isAdvanceAllowed(order, next)) blocked.push({ to: next, kind: "ADVANCE", reason: "AWAITING_PAYMENT" });
  }

  if (refundPending) {
    blocked.push({ to: "CANCELADO", kind: "CANCEL", reason: "REFUND_PENDING" });
  } else if (cancelBlockedBy(order, role, opts)) {
    blocked.push({ to: "CANCELADO", kind: "CANCEL", reason: cancelBlockedBy(order, role, opts)! });
  } else if (!canCancel(order, role, opts)) {
    // Só STAFF chega aqui (OWNER cancela qualquer pedido ativo). Mais específico primeiro. O gerente só chega com dinheiro online.
    const reason: BlockedReason = holdsMoney(order.payment)
      ? "REFUND_REQUIRES_OWNER"
      : IN_PREPARATION.includes(order.status)
        ? "CANCEL_AFTER_PREP_OWNER_ONLY"
        : "FORBIDDEN_ROLE";
    blocked.push({ to: "CANCELADO", kind: "CANCEL", reason });
  }
  return blocked;
}

// P7 (auditoria de exceções, fase 2): quem NÃO pode cancelar este pedido agora pode PEDIR o cancelamento (com motivo). O dono nunca
// pede (ele cancela). Não há o que pedir em pedido final, com estorno em curso ou de mesa já recebida (aí a correção é estornar o
// recebimento). O cliente do QR não pede (decisão D5): esta regra só existe para a equipe do painel.
export function canRequestCancel(order: OrderFacts, role: Role, power: CancelPower = {}): boolean {
  if (role === panelRoleSchema.enum.OWNER) return false;
  if (FINAL_STATUSES.includes(order.status) || order.payment?.status === "ESTORNO_PENDENTE" || order.receiptId) return false;
  const cancelsDirectly = !order.cashClosed && canCancel(order, role, power);
  return !cancelsDirectly;
}

// Quem decide (aprova ou recusa) o pedido de cancelamento: o dono e o gerente (D1). Aprovar = cancelar pelo fluxo normal, então o
// gerente ainda esbarra nas regras do dinheiro online e do caixa fechado (o pedido segue esperando o dono).
export function canDecideCancelRequest(role: Role, power: CancelPower = {}): boolean {
  return role === panelRoleSchema.enum.OWNER || power.manager === true;
}

// Desfazer: só a última ação "para frente" (nunca a partir de estado final nem de cancelamento).
export function undoUntil(lastChangeAt: Date, role: Role): Date | null {
  return role === panelRoleSchema.enum.OWNER ? null : new Date(lastChangeAt.getTime() + UNDO_WINDOW_MS);
}
