import { Prisma, prisma, type Deliverer, type DelivererPayMode, type OrderStatus } from "@meucardapio/db";
import { DELIVERY_WAITING_ALERT_MINUTES, type DeliveryState } from "@meucardapio/shared-types";
import { CodedError } from "../shared/errors";

// GESTÃO DE ENTREGAS — núcleo. Regras:
// - A entrega É o pedido DELIVERY: o estado sai do status do pedido + entregador (não há segunda máquina de estados para divergir).
// - Atribuir: só pedido DELIVERY em andamento (aceito e não encerrado), só entregador ATIVO e DISPONÍVEL, e nunca uma entrega já paga.
//   O valor que o entregador ganha por aquela entrega é COPIADO na atribuição (mudar o valor depois não mexe no que já foi combinado).
// - Fechamento (pagamento): prende as entregas (Order.delivererPayoutId) e os dias de diária (DelivererPaidDay único) ao fechamento,
//   na mesma transação, com o entregador travado: duas telas pagando ao mesmo tempo não pagam a mesma entrega duas vezes.
// - Tudo o que acontece vira DelivererEvent (histórico só de acréscimo).

type Tx = Prisma.TransactionClient;
type Db = Tx | typeof prisma;

export const ACTIVE_DELIVERY_STATUSES: OrderStatus[] = ["CONFIRMADO", "EM_PREPARO", "PRONTO", "SAIU_PARA_ENTREGA"];
const ASSIGNABLE: OrderStatus[] = ACTIVE_DELIVERY_STATUSES;

export const payPerDelivery = (mode: DelivererPayMode) => mode === "POR_ENTREGA" || mode === "DIARIA_MAIS_ENTREGA";
export const payDaily = (mode: DelivererPayMode) => mode === "DIARIA" || mode === "DIARIA_MAIS_ENTREGA";
/** Quanto o entregador ganha por UMA entrega, pelo cadastro de agora (cópia gravada na atribuição). */
export const feeFor = (d: Pick<Deliverer, "payMode" | "perDeliveryCents">) => (payPerDelivery(d.payMode) ? d.perDeliveryCents : 0);

export function deliveryState(o: { status: OrderStatus; delivererId: string | null }): DeliveryState | null {
  if (o.status === "CANCELADO") return "CANCELADA";
  if (o.status === "CONCLUIDO") return "ENTREGUE";
  if (o.status === "SAIU_PARA_ENTREGA") return "EM_ROTA";
  if (o.status === "PENDENTE") return null; // ainda não aceito: não é entrega
  return o.delivererId ? "AGUARDANDO_RETIRADA" : "AGUARDANDO_ENTREGADOR";
}

export async function logDelivererEvent(db: Db, e: { storeId: string; delivererId?: string | null; orderId?: string | null; type: string; data?: Prisma.InputJsonValue; userId?: string | null }) {
  await db.delivererEvent.create({ data: { storeId: e.storeId, delivererId: e.delivererId ?? null, orderId: e.orderId ?? null, type: e.type, data: e.data, userId: e.userId ?? null } });
}

/** Entregas em andamento (com entregador, aceitas e não encerradas) de cada entregador. */
export async function ongoingByDeliverer(db: Db, storeId: string) {
  const rows = await db.order.groupBy({ by: ["delivererId"], where: { storeId, type: "DELIVERY", status: { in: ACTIVE_DELIVERY_STATUSES }, delivererId: { not: null } }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.delivererId as string, r._count._all]));
}

/**
 * Atribui (ou tira, com `delivererId` null) o entregador de um pedido. Valida tudo antes de gravar; troca de entregador registra
 * a saída do anterior. Devolve o pedido atualizado (id e entregador).
 */
export async function assignDeliverer(tx: Tx, input: { storeId: string; orderId: string; delivererId: string | null; userId: string | null; reason?: string }) {
  const [order] = await tx.$queryRaw<{ id: string; type: string; status: OrderStatus; delivererId: string | null; delivererPayoutId: string | null; code: string }[]>`
    SELECT "id", "type"::text AS "type", "status", "delivererId", "delivererPayoutId", "code" FROM "Order" WHERE "id" = ${input.orderId} AND "storeId" = ${input.storeId} FOR UPDATE`;
  if (!order) throw new CodedError(404, "ORDER_NOT_FOUND", "Pedido não encontrado.");
  if (order.type !== "DELIVERY") throw new CodedError(409, "ORDER_NOT_DELIVERY", "Só pedido de entrega recebe entregador.");
  if (!ASSIGNABLE.includes(order.status)) {
    throw new CodedError(409, "ORDER_NOT_ASSIGNABLE", order.status === "PENDENTE" ? "Aceite o pedido antes de escolher o entregador." : "Este pedido já foi encerrado: não dá para trocar o entregador.");
  }
  if (order.delivererPayoutId) throw new CodedError(409, "DELIVERY_ALREADY_PAID", "Esta entrega já foi paga ao entregador. Cancele o pagamento antes de trocar.");
  if (order.delivererId === input.delivererId) return { orderId: order.id, delivererId: order.delivererId, changed: false };
  let fee: number | null = null;
  if (input.delivererId) {
    const d = await tx.deliverer.findFirst({ where: { id: input.delivererId, storeId: input.storeId } });
    if (!d) throw new CodedError(404, "DELIVERER_NOT_FOUND", "Entregador não encontrado.");
    if (!d.active) throw new CodedError(409, "DELIVERER_INACTIVE", `${d.name} está desativado. Reative o cadastro para usar.`);
    if (!d.available) throw new CodedError(409, "DELIVERER_UNAVAILABLE", `${d.name} está fora do turno. Marque como disponível para atribuir.`);
    fee = feeFor(d);
  }
  await tx.order.update({ where: { id: order.id }, data: { delivererId: input.delivererId, delivererAssignedAt: input.delivererId ? new Date() : null, delivererFeeCents: fee } });
  if (order.delivererId) await logDelivererEvent(tx, { storeId: input.storeId, delivererId: order.delivererId, orderId: order.id, type: "UNASSIGNED", data: { code: order.code, reason: input.delivererId ? "TROCA" : input.reason ?? "MANUAL" }, userId: input.userId });
  if (input.delivererId) await logDelivererEvent(tx, { storeId: input.storeId, delivererId: input.delivererId, orderId: order.id, type: "ASSIGNED", data: { code: order.code, feeCents: fee, ...(input.reason ? { reason: input.reason } : {}) }, userId: input.userId });
  return { orderId: order.id, delivererId: input.delivererId, changed: true };
}

/**
 * Distribuição automática: cada pedido esperando entregador (mais antigo primeiro) vai para o entregador ATIVO e DISPONÍVEL com
 * MENOS entregas em andamento, sem passar do limite da loja; empate = quem recebeu há mais tempo. Sem localização dos entregadores
 * no sistema, a distância NÃO entra na regra (não se inventa). Pedido sem vaga fica esperando, com o motivo.
 */
export async function autoAssign(storeId: string, userId: string | null, onlyOrderIds?: string[]) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Store" WHERE "id" = ${storeId} FOR UPDATE`; // uma distribuição por vez na loja
    const store = await tx.store.findUniqueOrThrow({ where: { id: storeId }, select: { deliveryMaxPerDeliverer: true } });
    const waiting = await tx.order.findMany({
      where: { storeId, type: "DELIVERY", status: { in: ["CONFIRMADO", "EM_PREPARO", "PRONTO"] }, delivererId: null, held: false, awaitingPayment: false, ...(onlyOrderIds ? { id: { in: onlyOrderIds } } : {}) },
      orderBy: { createdAt: "asc" }, select: { id: true, code: true },
    });
    const deliverers = await tx.deliverer.findMany({ where: { storeId, active: true, available: true }, select: { id: true, name: true } });
    const load = await ongoingByDeliverer(tx, storeId);
    const lastAssigned = new Map((await tx.order.groupBy({ by: ["delivererId"], where: { storeId, delivererId: { in: deliverers.map((d) => d.id) } }, _max: { delivererAssignedAt: true } }))
      .map((r) => [r.delivererId as string, r._max.delivererAssignedAt?.getTime() ?? 0]));
    const assigned: { orderId: string; code: string; delivererId: string; delivererName: string }[] = [];
    const skipped: { orderId: string; code: string; reason: string }[] = [];
    for (const o of waiting) {
      const pick = deliverers
        .filter((d) => (load.get(d.id) ?? 0) < store.deliveryMaxPerDeliverer)
        .sort((a, b) => (load.get(a.id) ?? 0) - (load.get(b.id) ?? 0) || (lastAssigned.get(a.id) ?? 0) - (lastAssigned.get(b.id) ?? 0) || a.name.localeCompare(b.name))[0];
      if (!pick) {
        skipped.push({ orderId: o.id, code: o.code, reason: deliverers.length === 0 ? "Nenhum entregador disponível." : `Todos já estão com ${store.deliveryMaxPerDeliverer} entrega(s).` });
        continue;
      }
      await assignDeliverer(tx, { storeId, orderId: o.id, delivererId: pick.id, userId, reason: "AUTOMATICA" });
      load.set(pick.id, (load.get(pick.id) ?? 0) + 1);
      lastAssigned.set(pick.id, Date.now());
      assigned.push({ orderId: o.id, code: o.code, delivererId: pick.id, delivererName: pick.name });
    }
    return { assigned, skipped };
  });
}

/** Dia (AAAA-MM-DD) de um instante no fuso da loja. */
export const dayIn = (at: Date, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);

export type DeliveryTimes = { readyAt: Date | null; outAt: Date | null; doneAt: Date | null };
/** Instantes (último) em que cada pedido ficou pronto, saiu e foi concluído, pelo histórico de status. */
export async function deliveryTimes(db: Db, orderIds: string[]): Promise<Map<string, DeliveryTimes>> {
  const map = new Map<string, DeliveryTimes>();
  if (!orderIds.length) return map;
  const rows = await db.orderStatusHistory.groupBy({ by: ["orderId", "status"], where: { orderId: { in: orderIds }, status: { in: ["PRONTO", "SAIU_PARA_ENTREGA", "CONCLUIDO"] } }, _max: { createdAt: true } });
  for (const r of rows) {
    const t = map.get(r.orderId) ?? { readyAt: null, outAt: null, doneAt: null };
    if (r.status === "PRONTO") t.readyAt = r._max.createdAt;
    if (r.status === "SAIU_PARA_ENTREGA") t.outAt = r._max.createdAt;
    if (r.status === "CONCLUIDO") t.doneAt = r._max.createdAt;
    map.set(r.orderId, t);
  }
  return map;
}

/**
 * O que um entregador tem a receber: entregas CONCLUÍDAS ainda não pagas (valor copiado na atribuição; entrega antiga, de antes do
 * cadastro de valores, usa o valor de agora e vem marcada) e dias com entrega concluída cuja diária ainda não foi paga.
 * `range` limita pelo dia da conclusão (fuso da loja).
 */
export async function unpaidFor(db: Db, storeId: string, deliverer: Pick<Deliverer, "id" | "payMode" | "perDeliveryCents" | "dailyCents">, tz: string, range?: { from: string; to: string }) {
  const orders = await db.order.findMany({ where: { storeId, delivererId: deliverer.id, status: "CONCLUIDO", type: "DELIVERY" }, select: { id: true, code: true, delivererFeeCents: true, delivererPayoutId: true, deliveryFeeCents: true, customerName: true } });
  const times = await deliveryTimes(db, orders.map((o) => o.id));
  const inRange = (d: string) => !range || (d >= range.from && d <= range.to);
  const rows = orders.flatMap((o) => {
    const doneAt = times.get(o.id)?.doneAt;
    if (!doneAt) return [];
    const day = dayIn(doneAt, tz);
    return inRange(day) ? [{ ...o, doneAt, day }] : [];
  });
  const perDelivery = payPerDelivery(deliverer.payMode);
  const deliveries = rows.filter((o) => !o.delivererPayoutId).map((o) => ({
    orderId: o.id, code: o.code, day: o.day, doneAt: o.doneAt, customerName: o.customerName, deliveryFeeCents: o.deliveryFeeCents,
    feeCents: perDelivery ? o.delivererFeeCents ?? deliverer.perDeliveryCents : 0,
    feeFromCurrentRate: perDelivery && o.delivererFeeCents === null,
  }));
  let days: string[] = [];
  if (payDaily(deliverer.payMode)) {
    const worked = [...new Set(rows.map((o) => o.day))].sort();
    const paid = new Set((await db.delivererPaidDay.findMany({ where: { delivererId: deliverer.id, day: { in: worked } }, select: { day: true } })).map((p) => p.day));
    days = worked.filter((d) => !paid.has(d));
  }
  const deliveriesCents = deliveries.reduce((s, d) => s + d.feeCents, 0);
  const dailyCents = days.length * (payDaily(deliverer.payMode) ? deliverer.dailyCents : 0);
  return { deliveries, days, deliveriesCents, dailyCents, totalCents: deliveriesCents + dailyCents };
}
