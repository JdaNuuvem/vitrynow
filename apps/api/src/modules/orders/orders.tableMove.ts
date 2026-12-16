import type { prisma as prismaClient } from "@meucardapio/db";
import type { WsServerMessage } from "@meucardapio/shared-types";
import { CodedError } from "../../shared/errors";
import { ORDER_TX_OPTIONS } from "../../lib/order-code";
import { enqueueAlterationIfPrinted, lockPrintMode } from "../printJobs/printJobs.queue";

// P9 (fase 2 da auditoria de exceções): MUDAR O PEDIDO DE MESA (lançado na mesa errada ou o cliente mudou de lugar).
// - Quem: quem trabalha em Mesas (dono, gerente, caixa, garçom; staffAreas). Motivo em lista fechada; texto livre só em OUTRO.
// - Só pedido de MESA ainda na conta: não cancelado, não pago e não recebido (recebido = estorne o recebimento, P8). Concluído (entregue)
//   também muda: a conta acompanha o cliente.
// - O pedido troca de mesa e a troca fica no histórico (OrderTableMove: de qual para qual, quem, quando e o motivo; os rótulos copiados).
//   A conta, o status e o tempo de cada mesa saem dos pedidos: as duas mesas se atualizam sozinhas (evento de mesa para Salão e Mesas).
// - Cozinha: com o prato ainda na cozinha (aceito, em preparo ou pronto) e o tíquete já impresso, sai o tíquete MESA ALTERADA (fila,
//   modo QUEUE), para o prato não ir para a mesa antiga. Tíquete ainda na fila sai com a mesa nova. Em LEGACY o painel avisa.
// Uma transação: lock do modo de impressão -> linha do pedido (FOR UPDATE) -> mesa nova -> troca -> histórico -> tíquete -> auditoria.
// O receber da mesa trava os pedidos da conta (FOR UPDATE): quem chega depois vê o estado novo (pedido recebido não muda; pedido que
// saiu da mesa não entra no recebimento, e o total conferido pela tela deixa de bater).

type Db = typeof prismaClient;
type Publish = (storeId: string, message: WsServerMessage) => void;
export type TableMoveActor = { storeId: string; userId: string };
export type TableMoveInput = { tableId: string; reason: { code: string; text?: string } };
export type TableMoveResult = { fromTableId: string; toTableId: string; from: string; to: string; kitchenTicket: boolean; kitchenNotice: boolean };

const err = (status: number, code: string, message: string) => new CodedError(status, code, message);
// Estados em que o prato ainda pode estar na cozinha ou a caminho: o aviso de mesa nova faz sentido.
const KITCHEN_STATUSES: ReadonlySet<string> = new Set(["CONFIRMADO", "EM_PREPARO", "PRONTO"]);

export async function moveOrderTable(db: Db, publish: Publish, now: () => Date, actor: TableMoveActor, orderId: string, input: TableMoveInput): Promise<TableMoveResult> {
  const result = await db.$transaction(async (tx) => {
    await lockPrintMode(tx, actor.storeId);
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Order" WHERE "id" = ${orderId} AND "storeId" = ${actor.storeId} FOR UPDATE`;
    if (!rows[0]) throw err(404, "ORDER_NOT_FOUND", "Pedido não encontrado.");
    const order = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
      select: { id: true, storeId: true, type: true, status: true, tableId: true, receiptId: true, paidAt: true, table: { select: { label: true } } },
    });
    if (order.type !== "MESA" || !order.tableId) throw err(409, "TABLE_MOVE_NOT_TABLE", "Só pedido de mesa muda de mesa.");
    if (order.status === "CANCELADO" || order.receiptId || order.paidAt) throw err(409, "TABLE_MOVE_CLOSED", "Pedido recebido, pago ou cancelado não muda de mesa.");
    if (order.tableId === input.tableId) throw err(400, "TABLE_MOVE_SAME", "O pedido já está nesta mesa.");
    const target = await tx.table.findFirst({ where: { id: input.tableId, storeId: actor.storeId }, select: { id: true, label: true, active: true } });
    if (!target) throw err(404, "TABLE_NOT_FOUND", "Mesa não encontrada.");
    if (!target.active) throw err(409, "TABLE_MOVE_INACTIVE", "A mesa escolhida está desativada.");

    const fromLabel = order.table?.label ?? "";
    await tx.order.update({ where: { id: order.id }, data: { tableId: target.id } });
    await tx.orderTableMove.create({
      data: {
        storeId: actor.storeId, orderId: order.id, fromTableId: order.tableId, toTableId: target.id, fromLabel, toLabel: target.label,
        userId: actor.userId, reasonCode: input.reason.code, reasonText: input.reason.text ?? null, createdAt: now(),
      },
      select: { id: true },
    });
    const inKitchen = KITCHEN_STATUSES.has(order.status);
    const kitchenTicket = inKitchen ? await enqueueAlterationIfPrinted(tx, order, { removed: [], added: [], tableFrom: fromLabel }) : false;
    const printMode = inKitchen && !kitchenTicket ? (await tx.store.findUnique({ where: { id: actor.storeId }, select: { printMode: true } }))?.printMode : null;
    await tx.auditLog.create({
      data: {
        storeId: actor.storeId, userId: actor.userId, action: "order.table_move", targetType: "Order", targetId: order.id,
        metadata: { fromTableId: order.tableId, toTableId: target.id, reason: input.reason.code, status: order.status, kitchenTicket },
      },
    });
    // Em LEGACY o tíquete não sai pela fila: a tela pede para avisar a cozinha (o tíquete ainda na fila já sai com a mesa nova).
    return { fromTableId: order.tableId, toTableId: target.id, from: fromLabel, to: target.label, kitchenTicket, kitchenNotice: inKitchen && !kitchenTicket && printMode !== "QUEUE" };
  }, ORDER_TX_OPTIONS);
  publish(actor.storeId, { type: "order.updated", orderId });
  publish(actor.storeId, { type: "table.updated", tableId: result.fromTableId });
  publish(actor.storeId, { type: "table.updated", tableId: result.toTableId });
  if (result.kitchenTicket) publish(actor.storeId, { type: "print.available" });
  return result;
}
