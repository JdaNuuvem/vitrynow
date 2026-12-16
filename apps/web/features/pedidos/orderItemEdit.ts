import { errorMessages } from "@meucardapio/shared-types/errors";
import { detailItemTotal, type DetailItem, type OrderDetail } from "@/core/domain/orderDetail";
import type { CancelReasonCode } from "./cancelReasons";

// P6 (auditoria de exceções, D6): cancelar um item ou acrescentar itens num pedido já feito. O SERVIDOR decide quem pode e quando
// (`order.itemEdit`); aqui só se mostra o que chegou. Sem `itemEdit` (API antiga), nada aparece.

// Motivos que cabem a UM item (os de endereço e área de entrega são do pedido inteiro).
export const ITEM_CANCEL_REASON_CODES = ["ITEM_EM_FALTA", "CLIENTE_DESISTIU", "DUPLICADO_OU_ERRO", "LOJA_SEM_CAPACIDADE", "OUTRO"] as const satisfies readonly CancelReasonCode[];

export type CancelItemTarget = {
  order: Pick<OrderDetail, "id" | "code">;
  item: DetailItem;
  lineCents: number;
  // Pedido em preparo ou pronto: a folha oferece "já foi feito" (desperdício, D6).
  mayBeMade: boolean;
};

export const activeItems = (order: Pick<OrderDetail, "items">) => order.items.filter((item) => !item.canceled);

/** Botão "Cancelar item" neste item: o servidor deixa, o item está ativo e não é o último (o último = cancelar o pedido). */
export function canCancelItem(order: Pick<OrderDetail, "items" | "itemEdit">, item: DetailItem): boolean {
  return !!order.itemEdit?.canCancel && !item.canceled && activeItems(order).length > 1;
}

export function cancelItemTarget(order: Pick<OrderDetail, "id" | "code" | "status">, item: DetailItem): CancelItemTarget {
  return { order: { id: order.id, code: order.code }, item, lineCents: detailItemTotal(item), mayBeMade: order.status === "EM_PREPARO" || order.status === "PRONTO" };
}

// Por que os itens não mudam (texto do catálogo único de erros). Pedido encerrado não precisa de aviso: ninguém espera mudar.
export function itemEditNote(order: Pick<OrderDetail, "itemEdit">): string | null {
  const block = order.itemEdit?.block;
  if (!block || block === "ITEM_EDIT_CLOSED") return null;
  const catalog: Record<string, { message: string } | undefined> = errorMessages;
  return catalog[block]?.message ?? null;
}

// "Cancelado por Ana às 12:30 · Item em falta" (nome de exibição da equipe; sem nome, só a hora).
export function canceledItemText(item: DetailItem, timeOf: (iso: string) => string, reasonLabel: (code: string | null) => string | null): string | null {
  const c = item.canceled;
  if (!c) return null;
  const who = c.by ? `Cancelado por ${c.by} às ${timeOf(c.at)}` : `Cancelado às ${timeOf(c.at)}`;
  const why = c.reasonCode === "OUTRO" ? c.reasonText : reasonLabel(c.reasonCode);
  return [who, why, c.stockWasted ? "desperdício" : null].filter(Boolean).join(" · ");
}

export const addItemsHref = (orderId: string) => "/dashboard/pedidos/novo?acrescentar=" + encodeURIComponent(orderId);
