import type { Order, OrderStatus, Prisma, PrismaClient } from "@meucardapio/db";
import { actionForStatus, pickCancelCode, type IfoodOrderExtra } from "./ifood.mapping";
import { utc } from "../../lib/sqlTime";
import { IfoodHttpError, type IfoodAction, type IfoodClient } from "./ifood.client";

// Fila de ações para o iFood (outbox). Nasce na MESMA transação da mudança de status no painel; o job `ifood.sync`
// envia com retentativa. Assim o painel nunca espera o iFood e uma queda dele não perde o "confirmar" (SLA de 8 min).

type Tx = Prisma.TransactionClient;
type OrderRef = Pick<Order, "id" | "storeId" | "source" | "externalId" | "externalData">;

export const MAX_OUTBOX_ATTEMPTS = 8;

export function isIfoodOrder(order: Pick<Order, "source" | "externalId">): order is Pick<Order, "source"> & { externalId: string } {
  return order.source === "IFOOD" && !!order.externalId;
}

const deliveredByOf = (order: Pick<Order, "externalData">) => ((order.externalData ?? {}) as Partial<IfoodOrderExtra>).deliveredBy ?? null;

export async function enqueueIfoodStatus(tx: Tx, order: OrderRef, to: OrderStatus): Promise<void> {
  const action = actionForStatus(to, deliveredByOf(order));
  if (!action || !order.externalId) return;
  await tx.ifoodOutbox.create({ data: { storeId: order.storeId, orderId: order.id, externalId: order.externalId, action } });
}

export async function enqueueIfoodCancel(db: Pick<PrismaClient, "ifoodOutbox">, order: OrderRef, reasonCode: string): Promise<void> {
  if (!order.externalId) return;
  await db.ifoodOutbox.create({ data: { storeId: order.storeId, orderId: order.id, externalId: order.externalId, action: "requestCancellation", body: { reasonCode } } });
}

// Espera entre tentativas: 10 s, 20 s, 40 s… até 5 min.
const backoffMs = (attempts: number) => Math.min(5 * 60_000, 10_000 * 2 ** Math.max(0, attempts - 1));

/** Reivindica (lease de 2 min) as ações vencidas, mais antigas primeiro. Roda dentro do `claimWithLock` do job. */
export async function claimIfoodOutbox(tx: Tx, now: Date, limit: number): Promise<string[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT o."id" FROM "IfoodOutbox" o
     WHERE o."status" = 'PENDING' AND o."nextTryAt" <= ${utc(now)}
       -- uma ação por pedido de cada vez, na ordem: "pronto" nunca passa na frente de um "confirmar" que ainda falha
       AND NOT EXISTS (SELECT 1 FROM "IfoodOutbox" p WHERE p."orderId" = o."orderId" AND p."status" = 'PENDING' AND p."createdAt" < o."createdAt")
     ORDER BY "createdAt" ASC LIMIT ${limit} FOR UPDATE SKIP LOCKED`;
  const ids = rows.map((r) => r.id);
  if (ids.length) await tx.ifoodOutbox.updateMany({ where: { id: { in: ids } }, data: { nextTryAt: new Date(now.getTime() + 2 * 60_000) } });
  return ids;
}

/** Envia as ações reivindicadas. Devolve quantas foram concluídas. */
export async function sendIfoodOutbox(db: PrismaClient, client: IfoodClient, now: Date, ids: readonly string[]): Promise<number> {
  let done = 0;
  for (const id of ids) {
    const row = await db.ifoodOutbox.findUnique({ where: { id } });
    if (!row || row.status !== "PENDING") continue;
    try {
      if (row.action === "requestCancellation") {
        const reasons = await client.cancellationReasons(row.externalId);
        const reasonCode = String(((row.body ?? {}) as { reasonCode?: string }).reasonCode ?? "OUTRO");
        const code = pickCancelCode(reasonCode, reasons);
        if (!code) throw new Error("O iFood não aceita mais cancelar este pedido.");
        const description = reasons.find((r) => r.cancelCodeId === code)?.description ?? "Cancelado pela loja";
        await client.action(row.externalId, "requestCancellation", { reason: description, cancellationCode: code });
      } else {
        await client.action(row.externalId, row.action as IfoodAction);
      }
      await db.ifoodOutbox.update({ where: { id }, data: { status: "DONE", doneAt: now, attempts: { increment: 1 }, lastError: null } });
      done += 1;
    } catch (error) {
      const attempts = row.attempts + 1;
      // 4xx (exceto 429) não melhora com retentativa: o pedido já mudou lá (ex.: cancelado). O evento do iFood corrige o status aqui.
      const permanent = error instanceof IfoodHttpError && error.status >= 400 && error.status < 500 && error.status !== 429;
      const failed = permanent || attempts >= MAX_OUTBOX_ATTEMPTS;
      const message = error instanceof IfoodHttpError ? `${error.status} ${error.body}`.slice(0, 500) : String((error as Error)?.message ?? error).slice(0, 500);
      await db.ifoodOutbox.update({
        where: { id },
        data: { attempts, lastError: message, status: failed ? "FAILED" : "PENDING", nextTryAt: new Date(now.getTime() + backoffMs(attempts)) },
      });
    }
  }
  return done;
}
