import type { Prisma, PrismaClient } from "@meucardapio/db";
import type { JobLogger } from "../../jobs/types";
import { utc } from "../../lib/sqlTime";
import { errorTag } from "../../jobs/errorTag";
import type { OrderService } from "../orders/orders.service";
import { POLLING_MERCHANTS_PER_REQUEST, type IfoodClient, type IfoodEventPayload } from "./ifood.client";
import { mapIfoodOrder, statusForEvent } from "./ifood.mapping";
import { prepMinutesFor, releaseAtFor } from "../../lib/scheduling";

type Tx = Prisma.TransactionClient;

// Eventos do iFood (polling). Regra da homologação: receber → GRAVAR → ACK. O evento gravado é processado depois pelo
// job `ifood.sync` (a gravação usa o id do iFood como chave: duplicado é descartado; ACK vai mesmo para o duplicado).

/** Consulta os eventos de todas as lojas vinculadas, em lotes de 100 (limite do header x-polling-merchants). */
export async function pollIfoodEvents(db: PrismaClient, client: IfoodClient, now: Date, log: JobLogger): Promise<number> {
  const links = await db.ifoodMerchant.findMany({ where: { active: true }, select: { merchantId: true }, orderBy: { createdAt: "asc" } });
  let received = 0;
  for (let i = 0; i < links.length; i += POLLING_MERCHANTS_PER_REQUEST) {
    const batch = links.slice(i, i + POLLING_MERCHANTS_PER_REQUEST).map((l) => l.merchantId);
    try {
      const events = await client.poll(batch);
      if (events.length) {
        await saveIfoodEvents(db, events);
        await client.acknowledge(events.map((e) => e.id));
        received += events.length;
      }
      await db.ifoodMerchant.updateMany({ where: { merchantId: { in: batch } }, data: { lastPollAt: now, lastError: null } });
    } catch (error) {
      log.error({ merchants: batch.length, ...errorTag(error) }, "ifood.poll: falha ao consultar eventos");
      await db.ifoodMerchant.updateMany({ where: { merchantId: { in: batch } }, data: { lastError: String((error as Error)?.message ?? error).slice(0, 300) } });
    }
  }
  return received;
}

export async function saveIfoodEvents(db: Pick<PrismaClient, "ifoodEvent">, events: readonly IfoodEventPayload[]) {
  await db.ifoodEvent.createMany({
    data: events.map((e) => ({
      id: e.id,
      merchantId: e.merchantId,
      orderId: e.orderId,
      code: e.code,
      fullCode: e.fullCode,
      createdAt: new Date(e.createdAt),
      payload: e as unknown as Prisma.InputJsonValue,
    })),
    skipDuplicates: true,
  });
}

/** Reivindica (lease de 1 min) os eventos vencidos em ordem de criação. Um pedido de cada vez: o PLACED vem antes do CONFIRMED. */
export async function claimIfoodEvents(tx: Tx, now: Date, limit: number): Promise<string[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT e."id" FROM "IfoodEvent" e
     WHERE e."processedAt" IS NULL AND e."nextTryAt" <= ${utc(now)}
       AND NOT EXISTS (SELECT 1 FROM "IfoodEvent" p WHERE p."orderId" = e."orderId" AND p."processedAt" IS NULL AND p."createdAt" < e."createdAt")
     ORDER BY e."createdAt" ASC LIMIT ${limit} FOR UPDATE SKIP LOCKED`;
  const ids = rows.map((r) => r.id);
  if (ids.length) await tx.ifoodEvent.updateMany({ where: { id: { in: ids } }, data: { nextTryAt: new Date(now.getTime() + 60_000) } });
  return ids;
}

// Os detalhes do pedido podem chegar DEPOIS do PLACED (404): tentamos por até 10 min (docs: retry com backoff, nunca infinito).
const DETAILS_WINDOW_MS = 10 * 60_000;
// Evento de status de um pedido que não temos (ex.: pedido de antes do vínculo): desiste depois de 5 tentativas.
const MAX_EVENT_ATTEMPTS = 5;

// `lost`: o evento foi encerrado SEM criar o pedido (A29). Nunca em silêncio: erro gravado no evento, log de erro e auditoria `ifood.order_lost`.
type Outcome = { done: true; lost?: string } | { done: false; retryInMs: number; error: string };

/** A29: evento PLACED encerrado sem pedido. Fica no evento (lastError), no log de erro e na auditoria da loja (o painel conta em `lostOrders`). */
async function recordLostOrder(db: PrismaClient, log: JobLogger, event: { id: string; merchantId: string; orderId: string }, why: string) {
  const link = await db.ifoodMerchant.findUnique({ where: { merchantId: event.merchantId }, select: { storeId: true } });
  log.error({ eventId: event.id, ifoodOrderId: event.orderId }, `ifood.sync: pedido do iFood NÃO importado (${why})`);
  if (!link) return;
  await db.auditLog.create({ data: { storeId: link.storeId, userId: null, action: IFOOD_ORDER_LOST, targetType: "IfoodOrder", targetId: event.orderId, metadata: { eventId: event.id, why } } });
}
export const IFOOD_ORDER_LOST = "ifood.order_lost";

export async function processIfoodEvents(db: PrismaClient, client: IfoodClient, orders: OrderService, now: Date, ids: readonly string[], log: JobLogger): Promise<number> {
  let processed = 0;
  for (const id of ids) {
    const event = await db.ifoodEvent.findUnique({ where: { id } });
    if (!event || event.processedAt) continue;
    let outcome: Outcome;
    try {
      outcome = await handleEvent(db, client, orders, now, event);
    } catch (error) {
      log.error({ eventId: id, code: event.fullCode, ...errorTag(error) }, "ifood.sync: falha ao processar evento");
      outcome = { done: false, retryInMs: 30_000, error: String((error as Error)?.message ?? error) };
    }
    const attempts = event.attempts + 1;
    if (outcome.done || attempts >= MAX_EVENT_ATTEMPTS * 4) {
      // A29: PLACED que desiste (detalhes que nunca chegaram ou erro persistente) é pedido PERDIDO: registra, nunca só encerra.
      const lost = outcome.done ? outcome.lost : event.fullCode === "PLACED" ? `falhou ${attempts} vezes: ${outcome.error}` : undefined;
      const lastError = lost ? `Pedido não importado: ${lost}` : outcome.done ? null : outcome.error;
      await db.ifoodEvent.update({ where: { id }, data: { processedAt: now, attempts, lastError: lastError?.slice(0, 500) ?? null } });
      if (lost) await recordLostOrder(db, log, event, lost).catch((error: unknown) => log.error({ eventId: id, ...errorTag(error) }, "ifood.sync: falha ao registrar pedido perdido"));
      processed += 1;
    } else {
      await db.ifoodEvent.update({ where: { id }, data: { attempts, lastError: outcome.error.slice(0, 500), nextTryAt: new Date(now.getTime() + outcome.retryInMs) } });
    }
  }
  return processed;
}

type EventRow = { id: string; merchantId: string; orderId: string; fullCode: string; createdAt: Date; attempts: number; payload: Prisma.JsonValue };

async function handleEvent(db: PrismaClient, client: IfoodClient, orders: OrderService, now: Date, event: EventRow): Promise<Outcome> {
  const link = await db.ifoodMerchant.findUnique({ where: { merchantId: event.merchantId }, select: { storeId: true } });
  if (!link) return { done: true }; // loja desvinculada: o evento não é mais nosso

  if (event.fullCode === "PLACED") return createFromPlaced(db, client, orders, now, link.storeId, event);

  const order = await db.order.findUnique({ where: { externalId: event.orderId }, select: { id: true, storeId: true, type: true } });
  if (!order || order.storeId !== link.storeId) {
    return event.attempts + 1 >= MAX_EVENT_ATTEMPTS ? { done: true } : { done: false, retryInMs: 30_000, error: "Pedido do iFood ainda não existe aqui." };
  }
  if (event.fullCode === "CANCELLATION_REQUEST_FAILED") {
    await db.auditLog.create({
      data: { storeId: order.storeId, userId: null, action: "ifood.cancel_failed", targetType: "Order", targetId: order.id, metadata: { metadata: (event.payload as { metadata?: Prisma.JsonValue })?.metadata ?? null } as Prisma.InputJsonValue },
    });
    return { done: true };
  }
  const to = statusForEvent(event.fullCode, order.type);
  if (to) await orders.syncFromIfood(order.storeId, order.id, to);
  return { done: true };
}

async function createFromPlaced(db: PrismaClient, client: IfoodClient, orders: OrderService, now: Date, storeId: string, event: EventRow): Promise<Outcome> {
  if (await db.order.findUnique({ where: { externalId: event.orderId }, select: { id: true } })) return { done: true }; // PLACED repetido: nunca cria outro
  const details = await client.orderDetails(event.orderId);
  if (!details) {
    if (now.getTime() - event.createdAt.getTime() > DETAILS_WINDOW_MS) return { done: true, lost: "os detalhes não chegaram do iFood em 10 minutos" };
    return { done: false, retryInMs: Math.min(60_000, 5_000 * 2 ** event.attempts), error: "Detalhes do pedido ainda não disponíveis no iFood." };
  }
  const skus = (Array.isArray((details as { items?: unknown }).items) ? ((details as { items: Array<{ externalCode?: unknown }> }).items) : [])
    .map((i) => (typeof i.externalCode === "string" ? i.externalCode.trim() : ""))
    .filter(Boolean);
  const products = skus.length ? await db.product.findMany({ where: { storeId, sku: { in: skus } }, select: { id: true, sku: true } }) : [];
  const bySku = new Map(products.map((p) => [p.sku!, p.id]));
  const mapped = mapIfoodOrder(details, (sku) => bySku.get(sku) ?? null);
  // A29: agendado do iFood segue a MESMA regra do agendado da loja (API-40): retido até a hora de preparo; o job schedule.release solta.
  let held = false;
  if (mapped.scheduledFor) {
    const store = await db.store.findUniqueOrThrow({ where: { id: storeId }, select: { prepMinutesDelivery: true, prepMinutesPickup: true } });
    held = releaseAtFor(mapped.scheduledFor, prepMinutesFor(mapped.type, store)) > now;
  }
  try {
    await orders.create({
      origin: "IFOOD",
      storeId,
      items: mapped.lines,
      release: !held,
      fields: () => ({
        type: mapped.type,
        status: "PENDENTE",
        channel: "IFOOD",
        customerName: mapped.customerName,
        customerPhone: mapped.customerPhone,
        address: mapped.address,
        notes: mapped.notes,
        internalNote: mapped.internalNote,
        subtotalCents: mapped.subtotalCents,
        discountCents: mapped.discountCents,
        deliveryFeeCents: mapped.deliveryFeeCents,
        totalCents: mapped.totalCents,
        paymentMethod: mapped.paymentMethod,
        changeForCents: mapped.changeForCents,
        scheduledFor: mapped.scheduledFor,
        held,
        statusHistory: { create: { status: "PENDENTE", source: "WEBHOOK" } }, // A29: linha do tempo começa na chegada, como no cardápio
        externalId: event.orderId,
        externalDisplayId: mapped.externalDisplayId,
        externalData: mapped.extra as unknown as Prisma.InputJsonValue,
      }),
    });
  } catch (error) {
    // Corrida com outra instância: o índice único de externalId garante UM pedido só.
    if ((error as { code?: string })?.code === "P2002") return { done: true };
    throw error;
  }
  return { done: true };
}
