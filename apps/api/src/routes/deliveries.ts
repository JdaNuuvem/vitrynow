import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { Prisma, prisma, type OrderStatus } from "@meucardapio/db";
import {
  createPayoutSchema, DELIVERY_STATES, DELIVERY_WAITING_ALERT_MINUTES, deliveryIssueSchema, deliveryRulesSchema, panelRoleSchema, payoutPreviewQuerySchema, type DeliveryState,
} from "@meucardapio/shared-types";
import { logAudit } from "../lib/audit";
import { ACTIVE_DELIVERY_STATUSES, autoAssign, dayIn, deliveryState, deliveryTimes, logDelivererEvent, ongoingByDeliverer, payDaily, unpaidFor } from "../lib/deliveries";
import { reais, resolveRange, toCsv } from "../lib/reports";
import { storeTimeZone } from "../lib/storeTz";
import { publishToStore } from "../realtime/hub";
import { CodedError, useDomainErrors } from "../shared/errors";
import { summarizeSession } from "./cashier";

// GESTÃO DE ENTREGAS: quadro das entregas, visão geral com alertas, distribuição automática, ocorrências, regras da loja,
// fechamento (pagamento) dos entregadores, histórico e relatório. Equipe: opera as entregas. Dono: dinheiro (valores e pagamentos).
// Não há rastreamento por GPS no sistema: nada de mapa ou distância simulados.

const isOwner = (request: FastifyRequest) => request.user.role === panelRoleSchema.enum.OWNER;
const bad = (reply: FastifyReply, error: { flatten: () => { fieldErrors: unknown } }) => reply.code(400).send({ error: "Dados inválidos.", code: "VALIDATION_ERROR", fields: error.flatten().fieldErrors });
const minutes = (from: Date | null | undefined, to: Date) => (from ? Math.round((to.getTime() - from.getTime()) / 60_000) : null);

async function loadBoard(storeId: string, opts: { from?: Date; to?: Date; activeOnly?: boolean }) {
  const store = await prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: { deliveryLateMinutes: true } });
  const where: Prisma.OrderWhereInput = {
    storeId, type: "DELIVERY", held: false, awaitingPayment: false, status: { not: "PENDENTE" },
    OR: [
      { status: { in: ACTIVE_DELIVERY_STATUSES } }, // em andamento: sempre aparece, de qualquer dia
      ...(opts.activeOnly ? [] : [{ status: { in: ["CONCLUIDO", "CANCELADO"] as OrderStatus[] }, updatedAt: { gte: opts.from ?? new Date(Date.now() - 86_400_000), ...(opts.to ? { lt: opts.to } : {}) } }]),
    ],
  };
  const orders = await prisma.order.findMany({
    where, orderBy: { createdAt: "asc" }, take: 500,
    select: { id: true, code: true, status: true, customerName: true, customerPhone: true, address: true, totalCents: true, deliveryFeeCents: true, paymentMethod: true, changeForCents: true, delivererId: true, delivererAssignedAt: true, deliveryIssue: true, deliveryIssueAt: true, createdAt: true, deliveryZoneName: true, deliverer: { select: { id: true, name: true, phone: true } } },
  });
  const times = await deliveryTimes(prisma, orders.map((o) => o.id));
  const now = new Date();
  return orders.map((o) => {
    const t = times.get(o.id) ?? { readyAt: null, outAt: null, doneAt: null };
    const state = deliveryState(o) as DeliveryState;
    const waitingSince = t.readyAt ?? o.createdAt;
    return {
      ...o, state, readyAt: t.readyAt, outAt: t.outAt, doneAt: t.doneAt,
      minutesOnRoute: state === "EM_ROTA" ? minutes(t.outAt, now) : null,
      totalMinutes: state === "ENTREGUE" ? minutes(t.outAt, t.doneAt ?? now) : null,
      late: state === "EM_ROTA" && (minutes(t.outAt, now) ?? 0) > store.deliveryLateMinutes,
      waitingTooLong: state === "AGUARDANDO_ENTREGADOR" && (minutes(waitingSince, now) ?? 0) > DELIVERY_WAITING_ALERT_MINUTES,
      waitingMinutes: state === "AGUARDANDO_ENTREGADOR" ? minutes(waitingSince, now) : null,
      noDeliverer: state === "EM_ROTA" && !o.delivererId,
    };
  });
}

const deliveriesRoutes: FastifyPluginAsync = async (app) => {
  useDomainErrors(app);
  const panel = { preHandler: app.requirePanelAuth };
  const owner = { preHandler: [app.requirePanelAuth, app.requireOwner] };

  // ---------- Quadro de entregas ----------
  app.get("/api/deliveries", panel, async (request, reply) => {
    const { storeId } = request.user;
    const q = request.query as { from?: string; to?: string; state?: string; q?: string };
    if (q.state && !(DELIVERY_STATES as readonly string[]).includes(q.state) && q.state !== "COM_PROBLEMA") return reply.code(400).send({ error: "Situação inválida.", code: "VALIDATION_ERROR" });
    let range: { fromUtc: Date; toExclusiveUtc: Date } | undefined;
    if (q.from || q.to) {
      const r = resolveRange({ from: q.from, to: q.to }, new Date(), await storeTimeZone(storeId));
      if ("error" in r) return reply.code(400).send({ error: "Período inválido.", code: "REPORT_RANGE_INVALID" });
      range = r;
    }
    let rows = await loadBoard(storeId, { from: range?.fromUtc, to: range?.toExclusiveUtc });
    if (q.state === "COM_PROBLEMA") rows = rows.filter((r) => r.deliveryIssue);
    else if (q.state) rows = rows.filter((r) => r.state === q.state);
    const term = q.q?.trim().toLocaleLowerCase("pt-BR");
    if (term) rows = rows.filter((r) => [r.code, r.customerName, r.customerPhone, r.address, r.deliverer?.name].some((v) => v?.toLocaleLowerCase("pt-BR").includes(term)));
    return { deliveries: rows };
  });

  // ---------- Visão geral ----------
  app.get("/api/deliveries/overview", panel, async (request) => {
    const { storeId } = request.user;
    const tz = await storeTimeZone(storeId);
    const today = dayIn(new Date(), tz);
    const store = await prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: { deliveryMaxPerDeliverer: true, deliveryLateMinutes: true } });
    const [deliverers, board, load] = await Promise.all([
      prisma.deliverer.findMany({ where: { storeId }, select: { id: true, name: true, active: true, available: true, payMode: true, perDeliveryCents: true, dailyCents: true } }),
      loadBoard(storeId, { from: new Date(Date.now() - 36 * 3600_000) }),
      ongoingByDeliverer(prisma, storeId),
    ]);
    const todayRows = board.filter((r) => (r.state === "ENTREGUE" ? r.doneAt && dayIn(r.doneAt, tz) === today : r.state === "CANCELADA" ? dayIn(r.createdAt, tz) === today : true));
    const active = deliverers.filter((d) => d.active);
    const onRoute = new Set(board.filter((r) => r.state === "EM_ROTA" && r.delivererId).map((r) => r.delivererId));
    const delivered = todayRows.filter((r) => r.state === "ENTREGUE");
    const waiting = board.filter((r) => r.state === "AGUARDANDO_ENTREGADOR");
    let pendingPayCents: number | undefined;
    let unpaidDeliveries = 0;
    if (isOwner(request)) {
      pendingPayCents = 0;
      for (const d of deliverers) {
        const u = await unpaidFor(prisma, storeId, d, tz);
        pendingPayCents += u.totalCents;
        unpaidDeliveries += u.deliveries.length;
      }
    }
    const overloaded = active.filter((d) => (load.get(d.id) ?? 0) > store.deliveryMaxPerDeliverer).map((d) => ({ id: d.id, name: d.name, ongoing: load.get(d.id) ?? 0 }));
    const issues = board.filter((r) => r.deliveryIssue && r.state !== "CANCELADA");
    return {
      rules: store,
      deliverers: { total: deliverers.length, active: active.length, available: active.filter((d) => d.available && !onRoute.has(d.id)).length, onRoute: onRoute.size, unavailable: active.filter((d) => !d.available).length },
      today: {
        delivered: delivered.length, canceled: todayRows.filter((r) => r.state === "CANCELADA").length,
        pending: board.filter((r) => r.state === "AGUARDANDO_ENTREGADOR" || r.state === "AGUARDANDO_RETIRADA" || r.state === "EM_ROTA").length,
        deliveryFeesCents: delivered.reduce((s, r) => s + r.deliveryFeeCents, 0),
        averageMinutes: delivered.filter((r) => r.totalMinutes !== null).length ? Math.round(delivered.reduce((s, r) => s + (r.totalMinutes ?? 0), 0) / delivered.filter((r) => r.totalMinutes !== null).length) : null,
      },
      ...(pendingPayCents !== undefined ? { pendingPayCents, unpaidDeliveries } : {}),
      alerts: {
        waitingTooLong: waiting.filter((r) => r.waitingTooLong).map((r) => ({ orderId: r.id, code: r.code, minutes: r.waitingMinutes })),
        late: board.filter((r) => r.late).map((r) => ({ orderId: r.id, code: r.code, minutes: r.minutesOnRoute, deliverer: r.deliverer?.name ?? null })),
        issues: issues.map((r) => ({ orderId: r.id, code: r.code, issue: r.deliveryIssue })),
        noDelivererOnRoute: board.filter((r) => r.noDeliverer).map((r) => ({ orderId: r.id, code: r.code })),
        noneAvailable: waiting.length > 0 && !active.some((d) => d.available),
        overloaded,
      },
    };
  });

  // ---------- Distribuição automática ----------
  app.post("/api/deliveries/auto-assign", panel, async (request, reply) => {
    const { storeId, userId } = request.user;
    const body = (request.body ?? {}) as { orderIds?: unknown };
    if (body.orderIds !== undefined && (!Array.isArray(body.orderIds) || body.orderIds.some((id) => typeof id !== "string") || body.orderIds.length > 200)) return reply.code(400).send({ error: "Lista de pedidos inválida.", code: "VALIDATION_ERROR" });
    const result = await autoAssign(storeId, userId, body.orderIds as string[] | undefined);
    for (const a of result.assigned) publishToStore(storeId, { type: "order.updated", orderId: a.orderId });
    if (result.assigned.length) logAudit({ storeId, userId, action: "delivery.auto_assign", targetType: "Store", targetId: storeId, metadata: { assigned: result.assigned.length, skipped: result.skipped.length } });
    return result;
  });

  // ---------- Ocorrência ----------
  app.post("/api/orders/:id/delivery-issue", panel, async (request, reply) => {
    const { storeId, userId } = request.user;
    const { id } = request.params as { id: string };
    const parsed = deliveryIssueSchema.safeParse(request.body);
    if (!parsed.success) return bad(reply, parsed.error);
    const order = await prisma.order.findFirst({ where: { id, storeId, type: "DELIVERY" }, select: { id: true, code: true, delivererId: true } });
    if (!order) throw new CodedError(404, "ORDER_NOT_FOUND", "Pedido de entrega não encontrado.");
    await prisma.$transaction(async (tx) => {
      await tx.order.update({ where: { id }, data: { deliveryIssue: parsed.data.issue, deliveryIssueAt: new Date() } });
      await logDelivererEvent(tx, { storeId, delivererId: order.delivererId, orderId: id, type: "ISSUE", data: { code: order.code, issue: parsed.data.issue }, userId });
    });
    publishToStore(storeId, { type: "order.updated", orderId: id });
    return reply.code(201).send({ ok: true });
  });
  app.post("/api/orders/:id/delivery-issue/resolve", panel, async (request) => {
    const { storeId, userId } = request.user;
    const { id } = request.params as { id: string };
    const order = await prisma.order.findFirst({ where: { id, storeId, type: "DELIVERY" }, select: { id: true, code: true, delivererId: true, deliveryIssue: true } });
    if (!order) throw new CodedError(404, "ORDER_NOT_FOUND", "Pedido de entrega não encontrado.");
    if (!order.deliveryIssue) return { ok: true };
    await prisma.$transaction(async (tx) => {
      await tx.order.update({ where: { id }, data: { deliveryIssue: null, deliveryIssueAt: null } });
      await logDelivererEvent(tx, { storeId, delivererId: order.delivererId, orderId: id, type: "ISSUE_RESOLVED", data: { code: order.code, issue: order.deliveryIssue }, userId });
    });
    publishToStore(storeId, { type: "order.updated", orderId: id });
    return { ok: true };
  });

  // ---------- Regras da loja (dono) ----------
  app.put("/api/deliveries/rules", owner, async (request, reply) => {
    const { storeId, userId } = request.user;
    const parsed = deliveryRulesSchema.safeParse(request.body);
    if (!parsed.success) return bad(reply, parsed.error);
    const store = await prisma.store.update({ where: { id: storeId }, data: parsed.data, select: { deliveryMaxPerDeliverer: true, deliveryLateMinutes: true } });
    logAudit({ storeId, userId, action: "delivery.rules", targetType: "Store", targetId: storeId, metadata: parsed.data });
    return store;
  });

  // ---------- Pagamentos (dono) ----------
  // Prévia: o que entra no fechamento do período. A tela mostra para conferir; o POST recalcula tudo e recusa se mudou.
  app.get("/api/deliverers/:id/payout-preview", owner, async (request, reply) => {
    const { storeId } = request.user;
    const { id } = request.params as { id: string };
    const parsed = payoutPreviewQuerySchema.safeParse(request.query);
    if (!parsed.success) return bad(reply, parsed.error);
    if (parsed.data.from > parsed.data.to) return reply.code(400).send({ error: "O início vem depois do fim.", code: "REPORT_RANGE_INVALID" });
    const d = await prisma.deliverer.findFirst({ where: { id, storeId } });
    if (!d) throw new CodedError(404, "DELIVERER_NOT_FOUND", "Entregador não encontrado.");
    const u = await unpaidFor(prisma, storeId, d, await storeTimeZone(storeId), parsed.data);
    return { deliverer: { id: d.id, name: d.name, payMode: d.payMode, perDeliveryCents: d.perDeliveryCents, dailyCents: d.dailyCents }, from: parsed.data.from, to: parsed.data.to, ...u };
  });

  app.post("/api/deliverers/:id/payouts", owner, async (request, reply) => {
    const { storeId, userId } = request.user;
    const { id } = request.params as { id: string };
    const parsed = createPayoutSchema.safeParse(request.body);
    if (!parsed.success) return bad(reply, parsed.error);
    const input = parsed.data;
    if (input.from > input.to) return reply.code(400).send({ error: "O início vem depois do fim.", code: "REPORT_RANGE_INVALID" });
    const tz = await storeTimeZone(storeId);
    const payout = await prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Deliverer" WHERE "id" = ${id} AND "storeId" = ${storeId} FOR UPDATE`;
      if (!locked) throw new CodedError(404, "DELIVERER_NOT_FOUND", "Entregador não encontrado.");
      const d = await tx.deliverer.findUniqueOrThrow({ where: { id } });
      const u = await unpaidFor(tx, storeId, d, tz, { from: input.from, to: input.to });
      const byOrder = new Map(u.deliveries.map((x) => [x.orderId, x]));
      const openDays = new Set(u.days);
      if (input.orderIds.some((o) => !byOrder.has(o)) || input.days.some((day) => !openDays.has(day)) || new Set(input.orderIds).size !== input.orderIds.length || new Set(input.days).size !== input.days.length) {
        throw new CodedError(409, "PAYOUT_STALE", "A lista mudou (outra pessoa pagou ou uma entrega mudou). Confira de novo antes de pagar.");
      }
      if (!input.orderIds.length && !input.days.length && input.bonusCents === 0) throw new CodedError(400, "PAYOUT_EMPTY", "Nada para pagar neste período.");
      const deliveriesCents = input.orderIds.reduce((s, o) => s + byOrder.get(o)!.feeCents, 0);
      const dailyCents = payDaily(d.payMode) ? input.days.length * d.dailyCents : 0;
      const totalCents = deliveriesCents + dailyCents + input.bonusCents - input.discountCents;
      if (totalCents < 0) throw new CodedError(400, "PAYOUT_NEGATIVE", "O desconto é maior que o valor a pagar.");
      const created = await tx.delivererPayout.create({
        data: {
          storeId, delivererId: id, periodFrom: input.from, periodTo: input.to, deliveriesCount: input.orderIds.length, deliveriesCents, daysCount: input.days.length, dailyCents,
          bonusCents: input.bonusCents, discountCents: input.discountCents, totalCents, method: input.method, note: input.note ?? null, userId,
        },
      });
      if (input.orderIds.length) {
        const linked = await tx.order.updateMany({ where: { id: { in: input.orderIds }, storeId, delivererId: id, delivererPayoutId: null, status: "CONCLUIDO" }, data: { delivererPayoutId: created.id } });
        if (linked.count !== input.orderIds.length) throw new CodedError(409, "PAYOUT_STALE", "A lista mudou (outra pessoa pagou ou uma entrega mudou). Confira de novo antes de pagar.");
      }
      if (input.days.length) await tx.delivererPaidDay.createMany({ data: input.days.map((day) => ({ storeId, delivererId: id, day, payoutId: created.id })) });
      if (input.method === "DINHEIRO_CAIXA" && totalCents > 0) {
        const open = await tx.cashSession.findFirst({ where: { storeId, closedAt: null }, include: { movements: true } });
        if (!open) throw new CodedError(409, "CASH_CLOSED", "O caixa está fechado. Abra o caixa ou escolha outra forma de pagamento.");
        const summary = await summarizeSession(tx, storeId, open);
        if (totalCents > summary.expectedCents) throw new CodedError(409, "CASH_WITHDRAWAL_EXCEEDS_BALANCE", "O caixa não tem dinheiro suficiente para este pagamento.");
        const movement = await tx.cashMovement.create({
          data: { cashSessionId: open.id, storeId, type: "SANGRIA", amountCents: totalCents, reason: "OUTRO", reasonText: `Pagamento do entregador ${d.name} (${input.from} a ${input.to})`, createdByUserId: userId, createdByRole: panelRoleSchema.enum.OWNER },
        });
        await tx.delivererPayout.update({ where: { id: created.id }, data: { cashMovementId: movement.id } });
      }
      await logDelivererEvent(tx, { storeId, delivererId: id, type: "PAYOUT", data: { payoutId: created.id, totalCents, deliveries: input.orderIds.length, days: input.days.length, method: input.method }, userId });
      return created;
    }).catch((error) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new CodedError(409, "PAYOUT_STALE", "Um destes dias já foi pago. Confira de novo antes de pagar.");
      throw error;
    });
    logAudit({ storeId, userId, action: "deliverer.payout", targetType: "DelivererPayout", targetId: payout.id, metadata: { delivererId: id, totalCents: payout.totalCents, method: payout.method, from: input.from, to: input.to } });
    return reply.code(201).send({ payout: await prisma.delivererPayout.findUniqueOrThrow({ where: { id: payout.id } }) });
  });

  // Cancelar pagamento lançado errado: as entregas e os dias voltam a ficar pendentes. Pago com dinheiro do caixa: o dinheiro volta
  // como reforço no MESMO caixa (se ele já fechou, recusa: o acerto é no caixa atual, à mão).
  app.post("/api/deliverer-payouts/:id/cancel", owner, async (request) => {
    const { storeId, userId } = request.user;
    const { id } = request.params as { id: string };
    const payout = await prisma.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "DelivererPayout" WHERE "id" = ${id} AND "storeId" = ${storeId} FOR UPDATE`;
      if (!row) throw new CodedError(404, "PAYOUT_NOT_FOUND", "Pagamento não encontrado.");
      const p = await tx.delivererPayout.findUniqueOrThrow({ where: { id }, include: { deliverer: { select: { name: true } } } });
      if (p.canceledAt) throw new CodedError(409, "PAYOUT_ALREADY_CANCELED", "Este pagamento já foi cancelado.");
      if (p.cashMovementId) {
        const movement = await tx.cashMovement.findUnique({ where: { id: p.cashMovementId }, include: { cashSession: { select: { closedAt: true } } } });
        if (!movement || movement.cashSession.closedAt) throw new CodedError(409, "CASH_SESSION_CLOSED", "O caixa em que este pagamento saiu já foi fechado. Faça o acerto no caixa atual e cancele depois.");
        await tx.cashMovement.create({ data: { cashSessionId: movement.cashSessionId, storeId, type: "SUPRIMENTO", amountCents: p.totalCents, reason: "OUTRO", reasonText: `Estorno do pagamento do entregador ${p.deliverer.name}`, createdByUserId: userId, createdByRole: panelRoleSchema.enum.OWNER } });
      }
      await tx.order.updateMany({ where: { delivererPayoutId: id }, data: { delivererPayoutId: null } });
      await tx.delivererPaidDay.deleteMany({ where: { payoutId: id } });
      const canceled = await tx.delivererPayout.update({ where: { id }, data: { canceledAt: new Date(), canceledByUserId: userId } });
      await logDelivererEvent(tx, { storeId, delivererId: p.delivererId, type: "PAYOUT_CANCELED", data: { payoutId: id, totalCents: p.totalCents }, userId });
      return canceled;
    });
    logAudit({ storeId, userId, action: "deliverer.payout_cancel", targetType: "DelivererPayout", targetId: id, metadata: { totalCents: payout.totalCents } });
    return { payout };
  });

  app.get("/api/deliverer-payouts", owner, async (request) => {
    const { storeId } = request.user;
    const q = request.query as { delivererId?: string };
    const rows = await prisma.delivererPayout.findMany({ where: { storeId, ...(q.delivererId ? { delivererId: q.delivererId } : {}) }, orderBy: { createdAt: "desc" }, take: 200, include: { deliverer: { select: { name: true } } } });
    return { payouts: rows.map((p) => ({ ...p, delivererName: p.deliverer.name, deliverer: undefined })) };
  });

  // ---------- Histórico ----------
  app.get("/api/deliverer-events", panel, async (request) => {
    const { storeId } = request.user;
    const q = request.query as { delivererId?: string; cursor?: string };
    const rows = await prisma.delivererEvent.findMany({
      where: { storeId, ...(q.delivererId ? { delivererId: q.delivererId } : {}), ...(q.cursor ? { id: { lt: q.cursor } } : {}) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 101, include: { deliverer: { select: { name: true } } },
    });
    const page = rows.slice(0, 100);
    const owner = isOwner(request);
    const userIds = [...new Set(page.map((e) => e.userId).filter((u): u is string => !!u))];
    const users = new Map(userIds.length ? (await prisma.user.findMany({ where: { storeId, id: { in: userIds } }, select: { id: true, email: true } })).map((u) => [u.id, u.email]) : []);
    const MONEY = new Set(["PAYOUT", "PAYOUT_CANCELED"]);
    return {
      events: page.filter((e) => owner || !MONEY.has(e.type)).map((e) => {
        const data = (e.data ?? {}) as Record<string, unknown>;
        if (!owner) delete data.feeCents;
        return { id: e.id, type: e.type, orderId: e.orderId, createdAt: e.createdAt, delivererId: e.delivererId, delivererName: e.deliverer?.name ?? null, userEmail: e.userId ? users.get(e.userId) ?? null : null, data };
      }),
      nextCursor: rows.length > 100 ? page[page.length - 1].id : null,
    };
  });

  // ---------- Relatório (dono) ----------
  async function buildDeliveryReport(storeId: string, query: { from?: string; to?: string; delivererId?: string }) {
    const tz = await storeTimeZone(storeId);
    const range = resolveRange({ from: query.from, to: query.to }, new Date(), tz);
    if ("error" in range) return null;
    const deliverers = await prisma.deliverer.findMany({ where: { storeId, ...(query.delivererId ? { id: query.delivererId } : {}) }, orderBy: { name: "asc" } });
    const orders = await prisma.order.findMany({ where: { storeId, type: "DELIVERY", status: "CONCLUIDO", delivererId: { in: deliverers.map((d) => d.id) }, updatedAt: { gte: new Date(range.fromUtc.getTime() - 86_400_000) } }, select: { id: true, delivererId: true, deliveryFeeCents: true } });
    const times = await deliveryTimes(prisma, orders.map((o) => o.id));
    const inPeriod = orders.filter((o) => { const t = times.get(o.id)?.doneAt; return t && t >= range.fromUtc && t < range.toExclusiveUtc; });
    const events = await prisma.delivererEvent.groupBy({ by: ["delivererId", "type"], where: { storeId, type: { in: ["ORDER_CANCELED", "ISSUE"] }, createdAt: { gte: range.fromUtc, lt: range.toExclusiveUtc } }, _count: { _all: true } });
    const payouts = await prisma.delivererPayout.groupBy({ by: ["delivererId"], where: { storeId, canceledAt: null, createdAt: { gte: range.fromUtc, lt: range.toExclusiveUtc } }, _sum: { totalCents: true } });
    const byDay = new Map<string, number>();
    for (const o of inPeriod) { const day = dayIn(times.get(o.id)!.doneAt!, tz); byDay.set(day, (byDay.get(day) ?? 0) + 1); }
    const rows = [];
    for (const d of deliverers) {
      const mine = inPeriod.filter((o) => o.delivererId === d.id);
      const durations = mine.map((o) => { const t = times.get(o.id)!; return t.outAt && t.doneAt ? (t.doneAt.getTime() - t.outAt.getTime()) / 60_000 : null; }).filter((m): m is number => m !== null);
      const ev = (type: string) => events.find((e) => e.delivererId === d.id && e.type === type)?._count._all ?? 0;
      rows.push({
        delivererId: d.id, name: d.name, active: d.active, delivered: mine.length, canceled: ev("ORDER_CANCELED"), issues: ev("ISSUE"),
        averageMinutes: durations.length ? Math.round(durations.reduce((s, m) => s + m, 0) / durations.length) : null,
        deliveryFeesCents: mine.reduce((s, o) => s + o.deliveryFeeCents, 0),
        paidCents: payouts.find((p) => p.delivererId === d.id)?._sum.totalCents ?? 0,
        pendingCents: (await unpaidFor(prisma, storeId, d, tz)).totalCents,
      });
    }
    return { fromDate: range.fromDate, toDate: range.toDate, deliverers: rows, byDay: [...byDay.entries()].sort().map(([day, count]) => ({ day, count })) };
  }

  app.get("/api/deliveries/report", owner, async (request, reply) => {
    const report = await buildDeliveryReport(request.user.storeId, request.query as { from?: string; to?: string; delivererId?: string });
    if (!report) return reply.code(400).send({ error: "Período inválido.", code: "REPORT_RANGE_INVALID" });
    return report;
  });

  app.get("/api/deliveries/report.csv", { ...owner, config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request, reply) => {
    const { storeId, userId } = request.user;
    const report = await buildDeliveryReport(storeId, request.query as { from?: string; to?: string; delivererId?: string });
    if (!report) return reply.code(400).send({ error: "Período inválido.", code: "REPORT_RANGE_INVALID" });
    const rows: (string | number)[][] = [
      ["Entregador", "Entregas", "Canceladas", "Ocorrências", "Tempo médio (min)", "Taxas de entrega (R$)", "Pago no período (R$)", "A pagar hoje (R$)"],
      ...report.deliverers.map((r) => [r.name, r.delivered, r.canceled, r.issues, r.averageMinutes ?? "", reais(r.deliveryFeesCents), reais(r.paidCents), reais(r.pendingCents)]),
    ];
    logAudit({ storeId, userId, action: "delivery.export", targetType: "Store", targetId: storeId, metadata: { from: report.fromDate, to: report.toDate } });
    return reply.header("Content-Type", "text/csv; charset=utf-8").header("Content-Disposition", `attachment; filename="entregas-${report.fromDate}-a-${report.toDate}.csv"`).header("Cache-Control", "no-store").send(toCsv(rows));
  });
};

export default deliveriesRoutes;
