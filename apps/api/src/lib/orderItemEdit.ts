import type { OrderStatus, PaymentStatus } from "@meucardapio/db";
import { errorMessages, OPEN_ORDER_STATUSES } from "@meucardapio/shared-types";

// P6 (fase 2 da auditoria de exceções, decisão D6 do dono): mudar os itens de um pedido JÁ FEITO — cancelar um item (com motivo e,
// se já foi feito, como desperdício) ou acrescentar itens. Regra PURA: o serviço impõe e o painel recebe pronta (`itemEditBlock`).
//
// Fica de fora (o caminho é cancelar o pedido e lançar de novo):
// - pedido que saiu ou encerrou (o tíquete de alteração não alcança mais ninguém);
// - iFood (os itens mudam no iFood, não aqui);
// - pedido com cupom (o desconto do cupom depende do subtotal e do mínimo; recalcular mudaria o que o cliente aceitou);
// - pedido com dinheiro envolvido (pago, Pix esperando ou em análise, estorno): o valor pago não bateria com o novo total;
// - pedido da mesa já recebido (a conta fechou).
// Status em que os itens mudam: os abertos (SSOT D3), menos o que já saiu para a entrega.
export const ITEM_EDIT_STATUSES: readonly OrderStatus[] = OPEN_ORDER_STATUSES.filter((status) => status !== "SAIU_PARA_ENTREGA");

export const ITEM_EDIT_BLOCKS = ["ITEM_EDIT_CLOSED", "ITEM_EDIT_IFOOD", "ITEM_EDIT_COUPON", "ITEM_EDIT_PAID", "ITEM_EDIT_RECEIVED"] as const;
export type ItemEditBlock = (typeof ITEM_EDIT_BLOCKS)[number];

export type ItemEditFacts = {
  status: OrderStatus;
  source: string;
  externalId: string | null;
  couponId: string | null;
  receiptId: string | null;
  paidAt: Date | null;
  awaitingPayment: boolean;
  payment: { status: PaymentStatus } | null;
};

// Cobrança online que NÃO segura dinheiro (recusada, vencida ou cancelada por nós): não impede mudar os itens.
const NO_MONEY: readonly PaymentStatus[] = ["REJEITADO", "EXPIRADO", "CANCELADO"];

/** Por que os itens deste pedido não podem mudar (o primeiro motivo que valer), ou null. */
export function itemEditBlock(order: ItemEditFacts): ItemEditBlock | null {
  if (!ITEM_EDIT_STATUSES.includes(order.status)) return "ITEM_EDIT_CLOSED";
  if (order.source === "IFOOD" && order.externalId) return "ITEM_EDIT_IFOOD";
  if (order.receiptId) return "ITEM_EDIT_RECEIVED";
  if (order.couponId) return "ITEM_EDIT_COUPON";
  if (order.awaitingPayment || order.paidAt || (order.payment && !NO_MONEY.includes(order.payment.status))) return "ITEM_EDIT_PAID";
  return null;
}

// Frase do bloqueio: a do catálogo único de erros (shared-types/errorMessages, SSOT D6).
export const itemEditBlockMessage = (block: ItemEditBlock): string => errorMessages[block].message;
