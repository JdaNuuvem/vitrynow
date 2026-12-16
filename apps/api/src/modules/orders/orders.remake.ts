import type { prisma as prismaClient, OrderStatus, OrderType } from "@meucardapio/db";
import { REMAKE_REASON_LABELS, type RemakeReasonCode, type WsServerMessage } from "@meucardapio/shared-types";
import { CodedError } from "../../shared/errors";
import { ORDER_TX_OPTIONS } from "../../lib/order-code";
import { wasteStockForRemake } from "../../lib/stock";
import { enqueueAlterationIfPrinted, lockPrintMode } from "../printJobs/printJobs.queue";

// P10 (fase 2 da auditoria de exceções): REFAZER prato de MESA (faltou, foi para a mesa errada ou o cliente devolveu), sem cancelar e sem
// cobrar de novo.
// - Quem: o dono e o gerente (a mesma régua de quem desfaz a entrega). O garçom avisa; pedir pela tela fica para depois.
// - Quando: pedido de mesa Pronto ou Concluído (entregue), com a conta ainda aberta (não recebida, não paga, sem estorno em curso).
// - O quê: o pedido volta para "Em preparo" (linha REMAKE no histórico, com os pratos e o motivo); a cozinha vê "REFAZER" no Modo
//   cozinha e, com a fila e o tíquete já impresso, recebe o tíquete REFAZER só com esses pratos. Pronto de novo, o aviso ao garçom volta.
// - Estoque: `stockWasted` (o prato feito se perdeu) → os insumos dos pratos refeitos saem como DESPERDÍCIO (PEDIDO_REFEITO). Sem ele
//   (ex.: o prato faltou e nunca foi feito) nada muda no estoque.
// Uma transação: lock do modo de impressão -> linha do pedido (FOR UPDATE) -> itens -> status + histórico -> estoque -> tíquete -> auditoria.

type Db = typeof prismaClient;
type Publish = (storeId: string, message: WsServerMessage) => void;
export type RemakeActor = { storeId: string; userId: string };
export type RemakeInput = { itemIds: string[]; reason: { code: RemakeReasonCode; text?: string }; stockWasted: boolean };
export type RemakeResult = { items: string; kitchenTicket: boolean; kitchenNotice: boolean; stockWasted: boolean };

const err = (status: number, code: string, message: string) => new CodedError(status, code, message);
const REMAKE_FROM: ReadonlySet<OrderStatus> = new Set<OrderStatus>(["PRONTO", "CONCLUIDO"]);
const itemText = (i: { quantity: number; productName: string; weightGrams: number | null }) => `${i.quantity}× ${i.weightGrams ? `${i.productName} (${i.weightGrams} g)` : i.productName}`;
const ticketName = (i: { productName: string; weightGrams: number | null }) => (i.weightGrams ? `${i.productName} (${i.weightGrams} g)` : i.productName);

/** Pedido em que "Refazer" vale (sem olhar quem pede). O detalhe usa para mostrar o botão; a transação confere de novo. */
export function remakeAllowed(order: { type: OrderType; status: OrderStatus; receiptId: string | null; paidAt: Date | null; payment?: { status: string } | null }): boolean {
  return order.type === "MESA" && REMAKE_FROM.has(order.status) && !order.receiptId && !order.paidAt && order.payment?.status !== "ESTORNO_PENDENTE";
}

export async function remakeOrder(db: Db, publish: Publish, now: () => Date, actor: RemakeActor, orderId: string, input: RemakeInput): Promise<RemakeResult> {
  const result = await db.$transaction(async (tx) => {
    await lockPrintMode(tx, actor.storeId);
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Order" WHERE "id" = ${orderId} AND "storeId" = ${actor.storeId} FOR UPDATE`;
    if (!rows[0]) throw err(404, "ORDER_NOT_FOUND", "Pedido não encontrado.");
    const order = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
      select: { id: true, storeId: true, type: true, status: true, receiptId: true, paidAt: true, stockDeductedAt: true, refundLockedAt: true, payment: { select: { status: true } } },
    });
    if (!remakeAllowed(order) || order.refundLockedAt) throw err(409, "REMAKE_INVALID", "Só prato pronto ou entregue, de mesa ainda não recebida, volta para refazer.");
    const ids = [...new Set(input.itemIds)];
    const items = await tx.orderItem.findMany({
      where: { id: { in: ids }, orderId: order.id, storeId: actor.storeId, canceledAt: null },
      orderBy: { id: "asc" },
      select: { id: true, quantity: true, productName: true, weightGrams: true },
    });
    if (items.length !== ids.length) throw err(404, "ITEM_NOT_FOUND", "Item não encontrado neste pedido.");

    const at = now();
    const detail = items.map(itemText).join(", ");
    const moved = await tx.order.updateMany({ where: { id: order.id, storeId: actor.storeId, status: order.status }, data: { status: "EM_PREPARO" } });
    if (moved.count !== 1) throw err(409, "ORDER_STATE_CHANGED", "O pedido mudou enquanto você agia. Atualize a tela.");
    await tx.orderStatusHistory.create({
      data: {
        orderId: order.id, storeId: actor.storeId, status: "EM_PREPARO", userId: actor.userId, source: "PANEL", kind: "REMAKE",
        reasonCode: input.reason.code, reasonText: input.reason.text ?? null, detail, createdAt: at,
      },
    });
    const wasted = input.stockWasted && !!order.stockDeductedAt;
    if (wasted) await wasteStockForRemake(tx, order, items.map((i) => i.id), at, actor.userId);
    const kitchenTicket = await enqueueAlterationIfPrinted(tx, order, {
      removed: [],
      added: items.map((i) => ({ quantity: i.quantity, productName: ticketName(i) })),
      remake: REMAKE_REASON_LABELS[input.reason.code],
    });
    const printMode = kitchenTicket ? "QUEUE" : (await tx.store.findUnique({ where: { id: actor.storeId }, select: { printMode: true } }))?.printMode;
    await tx.auditLog.create({
      data: {
        storeId: actor.storeId, userId: actor.userId, action: "order.remake", targetType: "Order", targetId: order.id,
        metadata: { from: order.status, reason: input.reason.code, items: items.length, stockWasted: wasted, kitchenTicket },
      },
    });
    // Em LEGACY o tíquete não sai pela fila: a tela pede para avisar a cozinha (o Modo cozinha mostra REFAZER do mesmo jeito).
    return { items: detail, kitchenTicket, kitchenNotice: !kitchenTicket && printMode !== "QUEUE", stockWasted: wasted };
  }, ORDER_TX_OPTIONS);
  publish(actor.storeId, { type: "order.updated", orderId });
  if (result.kitchenTicket) publish(actor.storeId, { type: "print.available" });
  return result;
}
