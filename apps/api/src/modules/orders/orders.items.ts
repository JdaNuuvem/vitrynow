import type { Prisma, prisma as prismaClient, OrderStatus, OrderType, PaymentStatus } from "@meucardapio/db";
import type { TicketAlteration, WsServerMessage } from "@meucardapio/shared-types";
import { CodedError } from "../../shared/errors";
import { ORDER_TX_OPTIONS } from "../../lib/order-code";
import { assertOrderMoneyFits, optionCopiesCreate, orderItemExtras, type OrderLine } from "../../lib/orderItems";
import { quoteOrder } from "../../lib/quoteOrder";
import { canCancel, type CancelPower, type Role } from "../../lib/orderStateMachine";
import { itemEditBlock, itemEditBlockMessage } from "../../lib/orderItemEdit";
import { deductStockForItems, reverseStockForItem, type StockAlert } from "../../lib/stock";
import { enqueueAlterationIfPrinted, lockPrintMode } from "../printJobs/printJobs.queue";

// P6 (fase 2 da auditoria de exceções, decisão D6 do dono): cancelar UM item ou acrescentar itens num pedido já feito.
// - Quem cancela item: as mesmas pessoas que cancelam o pedido naquele momento (canCancel): a equipe antes do preparo, o gerente e o
//   dono depois. Quem acrescenta: quem trabalha nos pedidos (área Pedidos ou Mesas).
// - O item cancelado NÃO some: fica na linha do tempo, no detalhe (riscado) e no tíquete de alteração; sai do total, da conta da mesa,
//   dos relatórios e da cozinha. O último item ativo não cancela sozinho: aí é o pedido inteiro.
// - Estoque: o item cancelado devolve o que tinha baixado; se já foi feito, sai de novo como desperdício (D6). O acrescentado baixa na
//   hora quando o pedido já deu baixa.
// - Cozinha: com a loja em fila (QUEUE) e o tíquete já impresso, sai um tíquete de ALTERAÇÃO (o que saiu e o que entrou). Em LEGACY o
//   painel avisa para falar com a cozinha.
// Tudo numa transação: lock do modo de impressão -> linha do pedido (FOR UPDATE) -> itens -> estoque -> job -> auditoria.

type Db = typeof prismaClient;
type Tx = Prisma.TransactionClient;
type Publish = (storeId: string, message: WsServerMessage) => void;
export type ItemEditActor = { storeId: string; userId: string; role: Role; power: CancelPower };
export type ItemCancelInput = { reason: { code: string; text?: string }; stockWasted: boolean };

const err = (status: number, code: string, message: string) => new CodedError(status, code, message);
export const MAX_ITEMS_PER_ORDER = 100; // o mesmo teto do pedido manual (createManualOrderSchema)

type LockedOrder = {
  id: string;
  storeId: string;
  status: OrderStatus;
  type: OrderType;
  source: string;
  externalId: string | null;
  couponId: string | null;
  receiptId: string | null;
  paidAt: Date | null;
  awaitingPayment: boolean;
  stockDeductedAt: Date | null;
  manualDiscountPercent: number | null;
  discountCents: number;
  deliveryFeeCents: number;
  tipCents: number;
  payment: { status: PaymentStatus } | null;
};

// Trava a linha do pedido e devolve o estado de AGORA (quem chegou antes já gravou). O lock do modo de impressão vem antes (ordem única).
async function lockOrder(tx: Tx, storeId: string, orderId: string): Promise<LockedOrder> {
  await lockPrintMode(tx, storeId);
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Order" WHERE "id" = ${orderId} AND "storeId" = ${storeId} FOR UPDATE`;
  if (!rows[0]) throw err(404, "ORDER_NOT_FOUND", "Pedido não encontrado.");
  const order = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    select: {
      id: true, storeId: true, status: true, type: true, source: true, externalId: true, couponId: true, receiptId: true, paidAt: true, awaitingPayment: true,
      stockDeductedAt: true, manualDiscountPercent: true, discountCents: true, deliveryFeeCents: true, tipCents: true,
      payment: { select: { status: true } },
    },
  });
  const block = itemEditBlock(order);
  if (block) throw err(409, block, itemEditBlockMessage(block));
  return order;
}

const lineCents = (item: { unitPriceCents: number; quantity: number; additionals: { priceCents: number }[] }) =>
  (item.unitPriceCents + item.additionals.reduce((sum, a) => sum + a.priceCents, 0)) * item.quantity;
const ticketName = (item: { productName: string; weightGrams: number | null }) => (item.weightGrams ? `${item.productName} (${item.weightGrams} g)` : item.productName);

// Total de novo a partir dos itens ATIVOS. Desconto manual em % recalcula sobre o subtotal novo (a mesma conta do pedido manual);
// desconto fixo de outra origem fica, limitado ao subtotal. Taxa de entrega e gorjeta não mudam. Cupom não chega aqui (bloqueado).
async function recomputeTotals(tx: Tx, order: LockedOrder) {
  const active = await tx.orderItem.findMany({ where: { orderId: order.id, canceledAt: null }, select: { unitPriceCents: true, quantity: true, additionals: { select: { priceCents: true } } } });
  const quote = quoteOrder({ lineTotalsCents: active.map(lineCents), manualDiscountPercent: order.manualDiscountPercent ?? undefined });
  const discountCents = order.manualDiscountPercent ? quote.discountCents : Math.min(order.discountCents, quote.subtotalCents);
  const totalCents = quote.subtotalCents - discountCents + order.deliveryFeeCents + order.tipCents;
  assertOrderMoneyFits(totalCents);
  await tx.order.update({ where: { id: order.id }, data: { subtotalCents: quote.subtotalCents, discountCents, totalCents } });
  return active.length;
}

export async function cancelOrderItem(db: Db, publish: Publish, now: () => Date, actor: ItemEditActor, orderId: string, itemId: string, input: ItemCancelInput) {
  let ticketQueued = false;
  await db.$transaction(async (tx) => {
    const order = await lockOrder(tx, actor.storeId, orderId);
    if (!canCancel(order, actor.role, actor.power)) {
      throw err(403, "ITEM_CANCEL_FORBIDDEN", "Só o dono ou o gerente cancela item depois que o preparo começou.");
    }
    const item = await tx.orderItem.findFirst({ where: { id: itemId, orderId: order.id, storeId: actor.storeId }, select: { id: true, canceledAt: true, quantity: true, productName: true, weightGrams: true } });
    if (!item) throw err(404, "ITEM_NOT_FOUND", "Item não encontrado neste pedido.");
    if (item.canceledAt) throw err(409, "ITEM_ALREADY_CANCELED", "Este item já foi cancelado.");
    const others = await tx.orderItem.count({ where: { orderId: order.id, canceledAt: null, id: { not: item.id } } });
    if (others === 0) throw err(409, "ITEM_LAST_ACTIVE", "É o único item do pedido: cancele o pedido inteiro.");

    // Desperdício só faz sentido se o pedido já deu baixa (aceito); antes disso nada saiu do estoque.
    const wasted = input.stockWasted && !!order.stockDeductedAt;
    await tx.orderItem.update({
      where: { id: item.id },
      data: { canceledAt: now(), canceledById: actor.userId, cancelReasonCode: input.reason.code, cancelReasonText: input.reason.text ?? null, stockWasted: wasted },
    });
    if (order.stockDeductedAt) await reverseStockForItem(tx, order, item.id, now(), wasted ? { userId: actor.userId } : undefined);
    await recomputeTotals(tx, order);
    const alteration: TicketAlteration = { removed: [{ quantity: item.quantity, productName: ticketName(item) }], added: [] };
    ticketQueued = await enqueueAlterationIfPrinted(tx, order, alteration);
    await tx.auditLog.create({
      data: { storeId: actor.storeId, userId: actor.userId, action: "order.item_cancel", targetType: "Order", targetId: order.id, metadata: { reason: input.reason.code, stockWasted: wasted, status: order.status } },
    });
  }, ORDER_TX_OPTIONS);
  publish(actor.storeId, { type: "order.updated", orderId });
  if (ticketQueued) publish(actor.storeId, { type: "print.available" });
}

// `lines` já vêm prontas da rota (preço decidido pelo servidor em buildOrderLines, a mesma porta do pedido manual).
export async function addOrderItems(db: Db, publish: Publish, now: () => Date, actor: ItemEditActor, orderId: string, lines: OrderLine[], soldOutConfirmed: string[] = []) {
  let ticketQueued = false;
  let alerts: StockAlert[] = [];
  await db.$transaction(async (tx) => {
    const order = await lockOrder(tx, actor.storeId, orderId);
    const existing = await tx.orderItem.count({ where: { orderId: order.id } });
    if (existing + lines.length > MAX_ITEMS_PER_ORDER) throw err(409, "ORDER_ITEMS_LIMIT", `O pedido chegou ao máximo de ${MAX_ITEMS_PER_ORDER} itens.`);
    const at = now();
    const ids: string[] = [];
    for (const line of lines) {
      const created = await tx.orderItem.create({
        data: {
          orderId: order.id,
          storeId: actor.storeId,
          productId: line.productId,
          productName: line.productName,
          quantity: line.quantity,
          unitPriceCents: line.unitPriceCents,
          notes: line.notes,
          addedAt: at,
          addedById: actor.userId,
          additionals: { create: line.additionals.map((a) => ({ name: a.name, priceCents: a.priceCents, additionalId: a.id ?? null })) },
          ...optionCopiesCreate(line.optionCopies),
          ...orderItemExtras(line),
        } as Prisma.OrderItemUncheckedCreateInput,
        select: { id: true },
      });
      ids.push(created.id);
    }
    // Pedido que já deu baixa (aceito): o acréscimo baixa agora. Ainda PENDENTE: a baixa do aceite já inclui estes itens.
    if (order.stockDeductedAt) alerts = (await deductStockForItems(tx, order, ids, at)).alerts;
    await recomputeTotals(tx, order);
    const alteration: TicketAlteration = { removed: [], added: lines.map((l) => ({ quantity: l.quantity, productName: ticketName(l) })) };
    ticketQueued = await enqueueAlterationIfPrinted(tx, order, alteration);
    await tx.auditLog.create({
      data: { storeId: actor.storeId, userId: actor.userId, action: "order.item_add", targetType: "Order", targetId: order.id, metadata: { count: lines.length, status: order.status, ...(soldOutConfirmed.length ? { soldOutConfirmed } : {}) } },
    });
  }, ORDER_TX_OPTIONS);
  publish(actor.storeId, { type: "order.updated", orderId });
  if (ticketQueued) publish(actor.storeId, { type: "print.available" });
  for (const alert of alerts) publish(actor.storeId, { type: "stock.low", ...alert });
}
