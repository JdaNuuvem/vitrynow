import { clientIpOf } from "../lib/clientIp";
import { minOrderMessage, QUEUED_ORDER_STATUSES } from "@meucardapio/shared-types";
import { buildOrderLines } from "../lib/orderItems";
import { quoteOrder } from "../lib/quoteOrder";
import { randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { Prisma, prisma } from "@meucardapio/db";
import { createTableOrderSchema, createTableSchema, panelRoleSchema, qrSettingsSchema, receiveTableSchema, reverseReceiptSchema, floorLayoutSchema, FLOOR_UPSTAIRS_IN_USE_MESSAGE, reservationHoldsTable, reservationHoldWindow, tableAlertClearSchema, tableGuestsSchema, tableJoinSchema, tableStatusOf, tableWaiterSchema, updateTableSchema, memberName, TABLE_JOIN_MAX, TABLE_PAID_AWAITING_HOURS, TABLE_UNDELIVERED_STATUSES, emptyTableKitchen, type TableKitchen, type TableKitchenStage } from "@meucardapio/shared-types";
import { getEntitlements, getRequestEntitlements, requireFeature } from "../lib/subscription";
import { logAudit, toRow } from "../lib/audit";
import { customerMessageFor, messageActorFor } from "../lib/cancelMessages";
import { buildMenuView } from "../lib/menuView";
import { clientKey } from "../lib/clientKey";
import { ORDER_TX_OPTIONS } from "../lib/order-code";
import { newOrderToken } from "../lib/orderToken";
import { idempotencyKeyOf, orderBodyHash, tableOrderTokens } from "../lib/orderIdempotency";
import { toOrderPaymentMethod } from "../lib/paymentMethod";
import { SALE_STATUSES } from "../lib/saleLines";
import { qrOrderingActive, serviceModeRefusal } from "../lib/serviceModes";
import { limited, tooMany } from "../lib/slidingLimit";
import { soldOutNow } from "../lib/stockOut";
import { hashToken } from "../lib/tokenHash";
import { TABLE_WAITER_FEE_SELECT, waiterOfTables } from "../lib/waiterFees";
import { mfaProofAccepted } from "../lib/mfaGate";
import { orderService } from "../modules/orders/orders.module";
import { publishToStore } from "../realtime/hub";
import { CodedError, useDomainErrors } from "../shared/errors";
import { groupLabel, tableGroupOf } from "../lib/tableGroups";
import { serviceTimeToday } from "../lib/serviceTime";

// API-22 — mesa e QR (ADR-0002 nível 1; spec do Leonardo B, RN-MB-01..13).
// Segurança (ADR-0002 §7): o QR é estático e NÃO abre a conta da mesa. O primeiro pedido emite um token anônimo do APARELHO (256 bits; só o hash vai ao banco)
// e o cliente só vê os pedidos feitos com aquele token. Token inexistente, mesa inativa e slug divergente respondem o MESMO 404 (D2-3).

export const DEVICE_TOKEN_HEADER = "x-device-token";
const MAX_TOKEN_LENGTH = 200;
const DEVICE_TOKEN_FORMAT = /^mcd_[A-Za-z0-9_-]{43}$/; // R1: token fora do formato nunca é aceito (fixação de token); emite-se um novo
const QR_OPEN_CAP = 10; // Atlas/Nightingale C2: teto de pedidos ABERTOS (PENDENTE, CONFIRMADO, EM_PREPARO) por mesa: o QR imprime ao chegar e cada pedido gasta papel. Editável pela plataforma
const QR_BURST_PENDING = 5; // RN-MB-08: tantos pedidos PENDENTE na mesa => alerta no painel (não bloqueia o cliente)
const newDeviceToken = () => {
  const token = "mcd_" + randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
};
const newQrToken = () => "mcq_" + randomBytes(32).toString("base64url"); // >=128 bits, opaco, nunca derivado de id/slug

const notFound = (reply: FastifyReply) => reply.code(404).send({ error: "Mesa não encontrada.", code: "TABLE_NOT_FOUND" });

function publicHeaders(reply: FastifyReply) {
  reply.header("Referrer-Policy", "no-referrer").header("X-Robots-Tag", "noindex, nofollow").header("Cache-Control", "no-store");
}

/** Mesa ativa da loja `slug` com o `qrToken`; null em qualquer divergência (resposta única). */
async function resolveTable(slug: string, qrToken: string) {
  if (!qrToken || qrToken.length > MAX_TOKEN_LENGTH) return null;
  const table = await prisma.table.findUnique({ where: { qrToken }, include: { store: true } });
  if (!table || !table.active || table.store.slug !== slug) return null;
  return { table, store: table.store };
}

type TableReplay = { status: number; body: Record<string, unknown> };
const tableBodyHash = (tableId: string, body: unknown) => orderBodyHash("table-order-body-v1", { tableId, body });

// A6: repetição do MESMO pedido da mesa (a resposta se perdeu e o celular reenviou com a mesma Idempotency-Key). Devolve o pedido já gravado,
// com os mesmos tokens; nunca cria outro. `null` = a chave ainda não foi usada nesta loja.
async function replayTableOrder(storeId: string, tableId: string, key: string, rawBody: unknown): Promise<TableReplay | null> {
  const existing = await prisma.order.findUnique({
    where: { storeId_manualKey: { storeId, manualKey: key } },
    select: { id: true, code: true, status: true, source: true, tableId: true, manualBodyHash: true, deviceTokenHash: true },
  });
  if (!existing) return null;
  const parsed = createTableOrderSchema.safeParse(rawBody);
  if (existing.source !== "QR_MESA" || existing.tableId !== tableId || !parsed.success || existing.manualBodyHash !== tableBodyHash(tableId, parsed.data)) {
    return { status: 409, body: { error: "Este pedido já foi enviado. Atualize a página para fazer um novo.", code: "IDEMPOTENCY_KEY_REUSED" } };
  }
  if (existing.status === "CANCELADO") return { status: 409, body: { error: "Este pedido foi cancelado. Faça o pedido de novo.", code: "ORDER_CANCELED" } };
  const tokens = tableOrderTokens(storeId, key);
  return {
    status: 200,
    body: {
      orderId: existing.id, code: existing.code, status: existing.status, token: tokens.order.token,
      ...(existing.deviceTokenHash === tokens.device.hash ? { deviceToken: tokens.device.token } : {}),
      replay: true,
    },
  };
}

function deviceTokenOf(request: FastifyRequest): string | null {
  const raw = request.headers[DEVICE_TOKEN_HEADER];
  return typeof raw === "string" && raw.length <= MAX_TOKEN_LENGTH && DEVICE_TOKEN_FORMAT.test(raw) ? raw : null;
}

const RECEIVES_PER_MINUTE = 60;
// Conta da mesa (RN-MB-02, virtual): pedidos ACEITOS (CONFIRMADO em diante), não cancelados, ainda não recebidos.
// Mesas juntas: a conta é a soma das mesas do grupo (ids).
const RECENT_RECEIPTS_HOURS = 24; // P8: recebimentos que a conta da mesa mostra (e o dono pode estornar)
const accountWhere = (storeId: string, tableIds: string[]) => ({ storeId, tableId: { in: tableIds }, receiptId: null, paidAt: null, awaitingPayment: false, status: { in: [...SALE_STATUSES] } });

/** Salvar a planta com um andar só e ainda há coisa no andar de cima: desfaz a transação. */
class UpstairsInUse extends Error {}

type TableRow = { id: string; label: string; qrToken: string; active: boolean; position: number; posX: number; posZ: number; rotation: number; shape: string; seats: number; area: string | null; floor?: number; callWaiterAt: Date | null; askBillAt: Date | null; guests?: number | null; joinedToId?: string | null; waiterUserId?: string | null; waiter?: { id: string; email: string; displayName: string | null } | null };
const tableView = (t: TableRow, slug: string) => ({
  id: t.id,
  label: t.label,
  active: t.active,
  position: t.position,
  qrToken: t.qrToken,
  qrPath: `/loja/${slug}/m/${t.qrToken}`,
  // SALÃO 3D: planta e avisos guardados
  layout: { posX: t.posX, posZ: t.posZ, rotation: t.rotation, shape: t.shape, seats: t.seats, area: t.area, floor: t.floor ?? 1 },
  callWaiterAt: t.callWaiterAt?.toISOString() ?? null,
  askBillAt: t.askBillAt?.toISOString() ?? null,
  guests: t.guests ?? null,
  joinedToId: t.joinedToId ?? null, // JUNTAR MESAS: mesa principal do grupo (null = sozinha ou é a principal)
  waiter: t.waiter ? { id: t.waiter.id, name: memberName(t.waiter) } : null, // nome de exibição ou a parte do e-mail antes do @
});

const tableRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  useDomainErrors(app);

  // ---------- Painel ----------
  app.get("/api/tables", { preHandler: app.requirePanelAuth }, async (request) => {
    const { storeId } = request.user;
    const [store, tables, pending, account, awaiting, inKitchen] = await Promise.all([
      prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: { slug: true, tableEnabled: true, qrOrderingEnabled: true, qrOrdersNeedApproval: true, serviceFeePercent: true } }),
      prisma.table.findMany({ where: { storeId }, orderBy: [{ position: "asc" }, { label: "asc" }], include: { waiter: { select: { id: true, email: true, displayName: true } } } }),
      prisma.order.groupBy({ by: ["tableId"], where: { storeId, tableId: { not: null }, receiptId: null, status: "PENDENTE" }, _count: { _all: true }, _min: { createdAt: true } }),
      prisma.order.groupBy({ by: ["tableId"], where: { storeId, tableId: { not: null }, receiptId: null, paidAt: null, awaitingPayment: false, status: { in: [...SALE_STATUSES] } }, _count: { _all: true }, _sum: { totalCents: true }, _min: { createdAt: true } }),
      // P15: mesa já RECEBIDA com prato ainda a caminho (aceito, em preparo ou pronto sem entregar), nas últimas horas.
      prisma.order.groupBy({
        by: ["tableId"],
        where: { storeId, tableId: { not: null }, receiptId: { not: null }, status: { in: [...TABLE_UNDELIVERED_STATUSES] }, paidAt: { gte: new Date(Date.now() - TABLE_PAID_AWAITING_HOURS * 3600_000) } },
        _count: { _all: true },
      }),
      // SALÃO 3D: pedidos da conta em cada etapa da cozinha (na cozinha, em preparo, pronto sem entregar)
      prisma.order.groupBy({ by: ["tableId", "status"], where: { storeId, tableId: { not: null }, receiptId: null, status: { in: [...TABLE_UNDELIVERED_STATUSES] } }, _count: { _all: true } }),
    ]);
    const awaitingBy = new Map(awaiting.map((a) => [a.tableId, a._count._all]));
    const kitchenBy = new Map<string, TableKitchen>();
    for (const k of inKitchen) {
      if (!k.tableId) continue;
      const row = kitchenBy.get(k.tableId) ?? emptyTableKitchen();
      row[k.status as TableKitchenStage] = k._count._all;
      kitchenBy.set(k.tableId, row);
    }
    // próxima reserva de cada mesa: a mais antiga ainda "Reservada" que pode prender a mesa (regra em shared-types:
    // reservationHoldsTable, sem expirar até o gerente marcar Chegou/Não veio) ou a próxima das 24 h seguintes
    const now = Date.now();
    const upcoming = await prisma.reservation.findMany({
      where: { storeId, status: "BOOKED", tableId: { not: null }, startsAt: { gte: reservationHoldWindow(now).from, lte: new Date(now + 24 * 3600_000) } },
      orderBy: { startsAt: "asc" },
      select: { id: true, tableId: true, customerName: true, partySize: true, startsAt: true, status: true },
    });
    // SALÃO 3D: pedidos de reserva do cliente aguardando a equipe (o botão "Reservas" mostra quantos)
    const reservationRequests = await prisma.reservation.count({ where: { storeId, status: "REQUESTED", startsAt: { gte: new Date(now) } } });
    const nextBy = new Map<string, (typeof upcoming)[number]>();
    for (const r of upcoming) if (r.tableId && !nextBy.has(r.tableId)) nextBy.set(r.tableId, r);
    const pendingBy = new Map(pending.map((p) => [p.tableId, p._count._all]));
    // "aberta desde" = 1º item lançado na mesa, inclusive pedido do QR ainda aguardando aprovação
    const pendingSince = new Map(pending.map((p) => [p.tableId, p._min.createdAt]));
    const firstOf = (...dates: (Date | null | undefined)[]) => dates.filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
    const accountBy = new Map(account.map((a) => [a.tableId, { count: a._count._all, totalCents: a._sum.totalCents ?? 0, openedAt: a._min.createdAt }]));
    // JUNTAR MESAS: o grupo tem UM status (as mesas juntas aparecem iguais): avisos de qualquer uma, pedidos e pessoas somados.
    const leaderOf = (t: { id: string; joinedToId: string | null }) => t.joinedToId ?? t.id;
    const groupInput = new Map<string, { active: boolean; pendingOrders: number; accountOrders: number; callWaiterAt: Date | null; askBillAt: Date | null; reservedSoon: boolean; guests: number }>();
    for (const t of tables) {
      const next = nextBy.get(t.id);
      const g = groupInput.get(leaderOf(t)) ?? { active: true, pendingOrders: 0, accountOrders: 0, callWaiterAt: null, askBillAt: null, reservedSoon: false, guests: 0 };
      g.active &&= t.active;
      g.pendingOrders += pendingBy.get(t.id) ?? 0;
      g.accountOrders += accountBy.get(t.id)?.count ?? 0;
      g.callWaiterAt ??= t.callWaiterAt;
      g.askBillAt ??= t.askBillAt;
      g.reservedSoon ||= !!next && reservationHoldsTable(next, now);
      g.guests += t.guests ?? 0;
      groupInput.set(leaderOf(t), g);
    }
    return {
      settings: { tableEnabled: store.tableEnabled, qrOrderingEnabled: store.qrOrderingEnabled, qrOrdersNeedApproval: store.qrOrdersNeedApproval, serviceFeePercent: store.serviceFeePercent },
      reservationRequests,
      tables: tables.map((t) => {
        const acc = accountBy.get(t.id);
        const pendingOrders = pendingBy.get(t.id) ?? 0;
        // RN-MB-02: livre = sem pedido aceito a receber e sem pedido PENDENTE.
        const accountOrders = acc?.count ?? 0;
        // SALÃO 3D: status calculado AQUI (fonte única, shared-types) e "aberta desde" = 1º pedido da conta
        const next = nextBy.get(t.id);
        const reservedSoon = !!next && reservationHoldsTable(next, now);
        const alone = tableStatusOf({ active: t.active, pendingOrders, accountOrders, callWaiterAt: t.callWaiterAt, askBillAt: t.askBillAt, reservedSoon, guests: t.guests });
        const group = groupInput.get(leaderOf(t))!;
        const status = t.active ? tableStatusOf(group) : alone;
        return { ...tableView(t, store.slug), pendingOrders, accountOrders, paidAwaitingOrders: awaitingBy.get(t.id) ?? 0, kitchen: kitchenBy.get(t.id) ?? emptyTableKitchen(), accountCents: acc?.totalCents ?? 0, free: pendingOrders === 0 && !acc, status, openedAt: firstOf(acc?.openedAt, pendingSince.get(t.id))?.toISOString() ?? null, nextReservation: next ? { id: next.id, customerName: next.customerName, partySize: next.partySize, startsAt: next.startsAt.toISOString(), holdsTable: reservedSoon } : null };
      }),
    };
  });

  // SALÃO 3D (HUD): tempo médio de preparo e de atendimento dos pedidos de mesa de hoje, do histórico real de status.
  app.get("/api/tables/service-time", { preHandler: app.requirePanelAuth }, async (request) => serviceTimeToday(request.user.storeId));

  app.post("/api/tables", { preHandler: [app.requirePanelAuth, app.requireOwner] }, async (request, reply) => {
    const { storeId, userId } = request.user;
    const parsed = createTableSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Corpo inválido.", code: "VALIDATION_ERROR", fields: parsed.error.flatten().fieldErrors });
    const store = await prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: { slug: true } });
    try {
      // SALÃO 3D: mesa nova entra na próxima vaga da grade (6 por fileira, 2,5 m); o dono arruma no modo edição.
      const n = await prisma.table.count({ where: { storeId } });
      const table = await prisma.table.create({ data: { storeId, label: parsed.data.label, position: parsed.data.position ?? 0, qrToken: newQrToken(), posX: (n % 6) * 2.5, posZ: Math.floor(n / 6) * 2.5 } });
      logAudit({ storeId, userId, action: "table.create", targetType: "Table", targetId: table.id, metadata: { label: table.label } });
      return reply.code(201).send({ table: tableView(table, store.slug) });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new CodedError(409, "TABLE_LABEL_TAKEN", "Já existe uma mesa com esse nome.");
      throw error;
    }
  });

  app.patch("/api/tables/:id", { preHandler: [app.requirePanelAuth, app.requireOwner] }, async (request, reply) => {
    const { storeId, userId } = request.user;
    const { id } = request.params as { id: string };
    const parsed = updateTableSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Corpo inválido.", code: "VALIDATION_ERROR", fields: parsed.error.flatten().fieldErrors });
    const store = await prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: { slug: true } });
    try {
      // storeId no where: mesa de outra loja não existe para esta (404, nunca 403).
      const result = await prisma.table.updateMany({ where: { id, storeId }, data: parsed.data });
      if (result.count === 0) return notFound(reply);
      // JUNTAR MESAS: mesa desativada sai do grupo (e, se era a principal, o grupo se desfaz)
      if (parsed.data.active === false) await prisma.table.updateMany({ where: { storeId, OR: [{ id }, { joinedToId: id }] }, data: { joinedToId: null } });
      const table = await prisma.table.findFirstOrThrow({ where: { id, storeId } });
      logAudit({ storeId, userId, action: "table.update", targetType: "Table", targetId: id, metadata: parsed.data });
      publishToStore(storeId, { type: "table.updated", tableId: id });
      return { table: tableView(table, store.slug) };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new CodedError(409, "TABLE_LABEL_TAKEN", "Já existe uma mesa com esse nome.");
      throw error;
    }
  });

  // "Trocar QR" (RN-MB-12): um clique, auditado; o QR impresso antigo passa a responder o 404 padrão.
  app.post("/api/tables/:id/regenerate-qr", { preHandler: [app.requirePanelAuth, app.requireOwner] }, async (request, reply) => {
    const { storeId, userId } = request.user;
    const { id } = request.params as { id: string };
    const result = await prisma.table.updateMany({ where: { id, storeId }, data: { qrToken: newQrToken() } });
    if (result.count === 0) return notFound(reply);
    const [table, store] = await Promise.all([prisma.table.findFirstOrThrow({ where: { id, storeId } }), prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: { slug: true } })]);
    logAudit({ storeId, userId, action: "table.regenerate_qr", targetType: "Table", targetId: id });
    return { table: tableView(table, store.slug) };
  });

  app.delete("/api/tables/:id", { preHandler: [app.requirePanelAuth, app.requireOwner] }, async (request, reply) => {
    const { storeId, userId } = request.user;
    const { id } = request.params as { id: string };
    const table = await prisma.table.findFirst({ where: { id, storeId }, select: { id: true, label: true } });
    if (!table) return notFound(reply);
    try {
      await prisma.table.delete({ where: { id } });
    } catch (error) {
      // FK de Order: mesa com pedido não se apaga (histórico/caixa); desative.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") throw new CodedError(409, "TABLE_HAS_ORDERS", "A mesa tem pedidos. Desative-a em vez de apagar.");
      throw error;
    }
    logAudit({ storeId, userId, action: "table.delete", targetType: "Table", targetId: id, metadata: { label: table.label } });
    return reply.code(204).send();
  });

  // Configuração do QR (RN-MB-01/15). Desligar o aceite exige confirmar o aviso.
  app.post("/api/store/qr-settings", { preHandler: [app.requirePanelAuth, app.requireOwner] }, async (request, reply) => {
    const { storeId, userId } = request.user;
    const parsed = qrSettingsSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Corpo inválido.", code: "VALIDATION_ERROR", fields: parsed.error.flatten().fieldErrors });
    const { qrOrderingEnabled, qrOrdersNeedApproval, confirmNoApproval, serviceFeePercent } = parsed.data;
    if (qrOrdersNeedApproval === false && !confirmNoApproval) {
      throw new CodedError(400, "CONFIRMATION_REQUIRED", "Sem o aceite, qualquer pessoa com o QR poderá lançar pedidos já aceitos, que entram direto no andamento da cozinha. Confirme para desligar o aceite.");
    }
    const store = await prisma.store.update({
      where: { id: storeId },
      data: { qrOrderingEnabled, qrOrdersNeedApproval, serviceFeePercent },
      select: { qrOrderingEnabled: true, qrOrdersNeedApproval: true, serviceFeePercent: true },
    });
    logAudit({ storeId, userId, action: "store.qr_settings", targetType: "Store", targetId: storeId, metadata: { qrOrderingEnabled, qrOrdersNeedApproval, serviceFeePercent } });
    return { settings: store };
  });

  // Conta da mesa para a EQUIPE (RN-MB-02): a lista e o total só existem aqui, nunca no QR do cliente (RN-MB-06).
  app.get("/api/tables/:id/account", { preHandler: app.requirePanelAuth }, async (request, reply) => {
    const { storeId } = request.user;
    const { id } = request.params as { id: string };
    // JUNTAR MESAS: mesa de um grupo mostra a conta do GRUPO (qualquer mesa do grupo dá a mesma conta)
    const group = await tableGroupOf(prisma, storeId, id);
    if (!group) return notFound(reply);
    const table = { id: group.leaderId, label: groupLabel(group.labels) };
    const [orders, pendingList, receipts] = await Promise.all([
      prisma.order.findMany({
        where: accountWhere(storeId, group.ids),
        orderBy: { createdAt: "asc" },
        select: { id: true, code: true, status: true, totalCents: true, createdAt: true, customerName: true, tableId: true /* P9: a tela não oferece a mesa onde o pedido já está */, items: { where: { canceledAt: null }, select: { productName: true, quantity: true, unitPriceCents: true, additionals: { select: { name: true, priceCents: true } } } } }, // P6: item cancelado sai da conta
      }),
      // A10: os pendentes vêm listados (id) para o garçom aceitar/recusar daqui (POST /api/orders/:id/transition e /cancel já valem para MESAS).
      prisma.order.findMany({ where: { storeId, tableId: { in: group.ids }, receiptId: null, status: "PENDENTE" }, orderBy: { createdAt: "asc" }, select: { id: true, code: true, createdAt: true, customerName: true, totalCents: true } }),
      // P8: recebimentos das últimas 24 h desta mesa (ou do grupo), ainda não estornados: a tela mostra e o dono pode estornar.
      prisma.receipt.findMany({
        where: { storeId, tableId: { in: group.ids }, reversedAt: null, receivedAt: { gte: new Date(Date.now() - RECENT_RECEIPTS_HOURS * 3_600_000) } },
        orderBy: { receivedAt: "desc" },
        take: 5,
        select: { id: true, receivedAt: true, totalCents: true, payments: { select: { method: true, amountCents: true } }, _count: { select: { orders: true } } },
      }),
    ]);
    const recentReceipts = receipts.map(({ _count, ...r }) => ({ ...r, orders: _count.orders }));
    const tables = group.ids.map((tableId, i) => ({ id: tableId, label: group.labels[i] }));
    // C9: a linha vem com o TOTAL (unitário + adicionais legados, × quantidade; RN-B8-03) e os nomes dos adicionais: as linhas somam a conta.
    const withLines = orders.map((order) => ({
      ...order,
      items: order.items.map(({ additionals, ...item }) => ({
        ...item,
        additionals: additionals.map((additional) => additional.name),
        lineTotalCents: (item.unitPriceCents + additionals.reduce((sum, additional) => sum + additional.priceCents, 0)) * item.quantity,
      })),
    }));
    // P15: quantos pedidos da conta ainda não chegaram à mesa (receber continua liberado; a tela avisa).
    const undeliveredOrders = orders.filter((o) => (TABLE_UNDELIVERED_STATUSES as readonly string[]).includes(o.status)).length;
    return { table, tables, orders: withLines, pendingOrders: pendingList.length, pendingOrderList: pendingList, undeliveredOrders, totalCents: orders.reduce((sum, o) => sum + o.totalCents, 0), recentReceipts };
  });

  // RECEBER A MESA (API-24/42/43; RN-MB-03/04/05, ADR-0012): soma a conta no SERVIDOR e grava UM Receipt, marcando os pedidos.
  // Todos os planos: taxa de serviço opcional (percentual da loja) e desconto em R$. PRO (`tab_service`): pagamento dividido em várias formas.
  app.post("/api/tables/:id/receive", { preHandler: app.requirePanelAuth }, async (request, reply) => {
    const { storeId, userId, role } = request.user;
    const { id } = request.params as { id: string };
    if (limited(`table-receive:${userId}`, RECEIVES_PER_MINUTE)) return tooMany(reply);
    const parsed = receiveTableSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Corpo inválido.", code: "VALIDATION_ERROR", fields: parsed.error.flatten().fieldErrors });
    const input = parsed.data;
    // Partes do pagamento: uma (paymentMethod) ou várias (payments, só PRO). Valores das partes conferidos contra o total dentro da transação.
    const parts: { method: NonNullable<ReturnType<typeof toOrderPaymentMethod>>; amountCents?: number; changeForCents?: number }[] = [];
    for (const part of input.payments ?? [{ method: input.paymentMethod!, changeForCents: input.changeForCents }]) {
      const method = toOrderPaymentMethod(part.method);
      if (!method) return reply.code(400).send({ error: "Forma de pagamento inválida.", code: "PAYMENT_METHOD_REQUIRED" });
      if (part.changeForCents !== undefined && method !== "DINHEIRO") return reply.code(400).send({ error: "Troco só vale para pagamento em dinheiro.", code: "CHANGE_ONLY_CASH" });
      parts.push({ method, amountCents: "amountCents" in part ? part.amountCents : undefined, changeForCents: part.changeForCents });
    }
    if (input.payments) {
      const entitlements = await getRequestEntitlements(request, storeId);
      if (!entitlements.features.includes("tab_service")) {
        return reply.code(402).send({ error: "Dividir a conta não está disponível no seu plano.", code: "FEATURE_LOCKED", feature: "tab_service", details: { feature: "tab_service" } });
      }
    }
    const method = parts[0].method; // forma principal (compatível com a resposta antiga)
    const [table, store] = await Promise.all([
      tableGroupOf(prisma, storeId, id),
      prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: { serviceFeePercent: true, manualDiscountStaffLimitPercent: true } }),
    ]);
    if (!table) return notFound(reply);
    // JUNTAR MESAS: recebe a conta do GRUPO inteiro; a nota fica na mesa principal e o grupo se desfaz.
    const { leaderId, ids: groupIds } = table;
    if (input.includeServiceFee && store.serviceFeePercent === 0) return reply.code(400).send({ error: "Esta loja não cobra taxa de serviço.", code: "SERVICE_FEE_DISABLED" });

    const receipt = await prisma.$transaction(async (tx) => {
      // Trava os pedidos da mesa: cancelar e receber ao mesmo tempo se enfileiram (o cancelamento só vale com receiptId nulo).
      // ORDER BY "id": duas transações que travam VÁRIAS linhas têm de travá-las na MESMA ordem, senão o plano da consulta (que muda sob carga) as cruza e dá deadlock (500).
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "storeId" = ${storeId} AND "tableId" IN (${Prisma.join(groupIds)}) AND "receiptId" IS NULL ORDER BY "id" FOR UPDATE`;
      // CA-MB-13: pedido PENDENTE bloqueia; aceitar ou recusar antes.
      const pending = await tx.order.count({ where: { storeId, tableId: { in: groupIds }, receiptId: null, status: "PENDENTE" } });
      if (pending > 0) throw new CodedError(409, "PENDING_ORDERS", "Aceite ou recuse os pedidos pendentes da mesa antes de receber.", { details: { pendingOrders: pending } });
      const orders = await tx.order.findMany({ where: accountWhere(storeId, groupIds), select: { id: true, totalCents: true } });
      const subtotalCents = orders.reduce((sum, o) => sum + o.totalCents, 0);
      if (orders.length === 0 || subtotalCents <= 0) throw new CodedError(409, "NOTHING_TO_RECEIVE", "Esta mesa não tem conta a receber.");
      if (input.expectedTotalCents !== undefined && input.expectedTotalCents !== subtotalCents) {
        throw new CodedError(409, "TOTAL_CHANGED", "A conta da mesa mudou. Confira o novo total.", { details: { totalCents: subtotalCents } });
      }
      const serviceFeeCents = input.includeServiceFee ? Math.round((subtotalCents * store.serviceFeePercent) / 100) : 0;
      const discountCents = input.discountCents ?? 0;
      const totalCents = subtotalCents + serviceFeeCents - discountCents;
      if (totalCents <= 0) throw new CodedError(400, "DISCOUNT_TOO_HIGH", "O desconto não pode zerar a conta. Para cortesia total, cancele os pedidos.");
      // Mesmo limite do pedido manual (RN-B2-06): STAFF até o percentual da loja sobre a conta com taxa; acima, só o dono.
      if (discountCents > 0 && role !== panelRoleSchema.enum.OWNER && discountCents * 100 > (subtotalCents + serviceFeeCents) * store.manualDiscountStaffLimitPercent) {
        throw new CodedError(403, "DISCOUNT_ABOVE_LIMIT", "Desconto acima do seu limite. Peça ao dono.", { details: { limitPercent: store.manualDiscountStaffLimitPercent } });
      }
      // Uma forma: ela leva o total. Várias: a soma das partes tem de bater com o total, centavo a centavo.
      if (parts.length === 1) parts[0].amountCents = totalCents;
      const paid = parts.reduce((sum, p) => sum + (p.amountCents ?? 0), 0);
      if (paid !== totalCents) throw new CodedError(400, "PAYMENTS_MISMATCH", "A soma das formas de pagamento não bate com o total da conta.", { details: { totalCents, paidCents: paid } });
      for (const p of parts) {
        if (p.changeForCents !== undefined && p.changeForCents < p.amountCents!) throw new CodedError(400, "CHANGE_TOO_LOW", "O valor para troco precisa cobrir a parte paga em dinheiro.");
      }
      // RN-MB-03/CA-MB-04: dinheiro só com caixa ABERTO. FOR SHARE: o fechamento (FOR UPDATE) espera este recebimento terminar.
      let cashSessionId: string | null = null;
      if (parts.some((p) => p.method === "DINHEIRO")) {
        const open = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "CashSession" WHERE "storeId" = ${storeId} AND "closedAt" IS NULL FOR SHARE`;
        if (open.length === 0) throw new CodedError(409, "CASH_REQUIRED", "Abra o caixa para receber esta mesa em dinheiro.");
        cashSessionId = open[0].id;
      }
      const receivedAt = new Date();
      // 10% DO GARÇOM: a taxa desta conta é de quem atende a mesa agora (lido dentro da transação).
      const waiter = waiterOfTables(leaderId, await tx.table.findMany({ where: { id: { in: groupIds }, storeId }, orderBy: [{ position: "asc" }, { label: "asc" }], select: TABLE_WAITER_FEE_SELECT }));
      const created = await tx.receipt.create({
        data: {
          storeId,
          kind: "TABLE",
          tableId: leaderId,
          subtotalCents,
          serviceFeeCents,
          discountCents,
          totalCents,
          receivedAt,
          receivedByUserId: userId,
          waiterUserId: waiter?.id ?? null,
          waiterName: waiter?.name ?? null,
          cashSessionId,
          payments: { create: parts.map((p) => ({ method: p.method, amountCents: p.amountCents!, changeForCents: p.changeForCents ?? null })) },
        },
        include: { payments: true },
      });
      const marked = await tx.order.updateMany({ where: { id: { in: orders.map((o) => o.id) }, storeId, receiptId: null }, data: { receiptId: created.id, paidAt: receivedAt } });
      if (marked.count !== orders.length) throw new CodedError(409, "ORDER_STATE_CHANGED", "A conta da mesa mudou enquanto você agia. Atualize a tela.");
      // mesa(s) recebida(s): avisos e pessoas encerrados; mesas juntas se separam
      await tx.table.updateMany({ where: { id: { in: groupIds }, storeId }, data: { callWaiterAt: null, askBillAt: null, guests: null, joinedToId: null } });
      // P1 (auditoria de exceções): o registro entra NA MESMA transação (dinheiro e desconto não ficam sem rastro). P2: motivo do desconto, só o código.
      await tx.auditLog.create({
        data: toRow({
          storeId, userId, action: "table.receive", targetType: "Receipt", targetId: created.id,
          metadata: {
            tableId: leaderId, tableIds: groupIds, method, methods: parts.map((p) => p.method), subtotalCents, serviceFeeCents, discountCents, totalCents, orders: orders.length,
            waiterUserId: waiter?.id ?? null,
            ...(discountCents > 0 ? { discountReason: input.discountReason } : {}),
          },
        }),
      });
      return { ...created, orderIds: orders.map((o) => o.id) };
    }, ORDER_TX_OPTIONS);
    for (const orderId of receipt.orderIds) publishToStore(storeId, { type: "order.updated", orderId });
    for (const tableId of groupIds) publishToStore(storeId, { type: "table.updated", tableId });
    const single = parts.length === 1 ? parts[0] : null;
    return reply.code(201).send({
      receipt: {
        id: receipt.id,
        subtotalCents: receipt.subtotalCents,
        serviceFeeCents: receipt.serviceFeeCents,
        discountCents: receipt.discountCents,
        totalCents: receipt.totalCents,
        receivedAt: receipt.receivedAt,
        method,
        waiter: receipt.waiterUserId ? { id: receipt.waiterUserId, name: receipt.waiterName ?? "" } : null, // de quem é a taxa
        changeForCents: single?.changeForCents ?? null,
        changeDueCents: single?.changeForCents !== undefined ? single.changeForCents - receipt.totalCents : null,
        payments: receipt.payments.map((p) => ({ method: p.method, amountCents: p.amountCents, changeForCents: p.changeForCents, changeDueCents: p.changeForCents !== null ? p.changeForCents - p.amountCents : null })),
        orderIds: receipt.orderIds,
      },
    });
  });

  // P8 (auditoria de exceções): ESTORNAR O RECEBIMENTO e reabrir a conta. Só o dono, com o código de segurança e motivo. O recebimento
  // fica marcado (nunca apagado) e deixa de ser venda; os pedidos voltam para a conta aberta da mesa; o dinheiro recebido sai do caixa
  // ABERTO como DEVOLUCAO (sem caixa aberto: 409 CASH_REQUIRED). Cartão, Pix e vale voltam em `toReturn` (a loja devolve) e na auditoria.
  // Uma transação, travas na ordem recebimento → pedidos (por id) → caixa. Mesas juntas não se juntam de novo: cada pedido volta à sua mesa.
  app.post("/api/receipts/:id/reverse", { preHandler: [app.requirePanelAuth, app.requireOwner] }, async (request, reply) => {
    const { storeId, userId } = request.user;
    const { id } = request.params as { id: string };
    const parsed = reverseReceiptSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Escolha o motivo do estorno.", code: "VALIDATION_ERROR", fields: parsed.error.flatten().fieldErrors });
    const reason = parsed.data.reason;
    const text = reason.code === "OUTRO" ? (reason.text ?? "").trim() : "";
    if (reason.code === "OUTRO" && !text) return reply.code(400).send({ error: "Escreva o motivo do estorno.", code: "RECEIPT_REVERSE_TEXT_REQUIRED" });
    // Confere antes de gastar o código de segurança (recebimento de outra loja = 404, igual a inexistente).
    const found = await prisma.receipt.findFirst({ where: { id, storeId }, select: { reversedAt: true } });
    if (!found) return reply.code(404).send({ error: "Recebimento não encontrado.", code: "RECEIPT_NOT_FOUND" });
    if (found.reversedAt) return reply.code(409).send({ error: "Este recebimento já foi estornado.", code: "RECEIPT_ALREADY_REVERSED" });
    if (!(await mfaProofAccepted(request, "refund"))) return reply.code(403).send({ error: "Confirmação de segurança necessária.", code: "MFA_REQUIRED", purpose: "refund" });

    const result = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ reversedAt: Date | null; tableId: string | null; totalCents: number }[]>`
        SELECT "reversedAt", "tableId", "totalCents" FROM "Receipt" WHERE "id" = ${id} AND "storeId" = ${storeId} FOR UPDATE`;
      if (!locked[0]) throw new CodedError(404, "RECEIPT_NOT_FOUND", "Recebimento não encontrado.");
      if (locked[0].reversedAt) throw new CodedError(409, "RECEIPT_ALREADY_REVERSED", "Este recebimento já foi estornado.");
      const orders = await tx.$queryRaw<{ id: string; tableId: string | null }[]>`
        SELECT "id", "tableId" FROM "Order" WHERE "storeId" = ${storeId} AND "receiptId" = ${id} ORDER BY "id" FOR UPDATE`;
      const payments = await tx.receiptPayment.findMany({ where: { receiptId: id, storeId }, select: { method: true, amountCents: true } });
      const cashCents = payments.filter((p) => p.method === "DINHEIRO").reduce((sum, p) => sum + p.amountCents, 0);
      let movementId: string | null = null;
      if (cashCents > 0) {
        const open = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "CashSession" WHERE "storeId" = ${storeId} AND "closedAt" IS NULL ORDER BY "openedAt" DESC LIMIT 1 FOR UPDATE`;
        if (!open[0]) throw new CodedError(409, "CASH_REQUIRED", "Abra o caixa para devolver o dinheiro deste recebimento.");
        const movement = await tx.cashMovement.create({
          data: { cashSessionId: open[0].id, storeId, type: "DEVOLUCAO", amountCents: cashCents, reason: "DEVOLUCAO_CLIENTE", createdByUserId: userId, createdByRole: panelRoleSchema.enum.OWNER },
        });
        movementId = movement.id;
      }
      const orderIds = orders.map((o) => o.id);
      await tx.receipt.update({
        where: { id },
        data: { reversedAt: new Date(), reversedByUserId: userId, reversalReason: reason.code, reversalReasonText: text || null, reversalCashMovementId: movementId, reversedOrderIds: orderIds },
      });
      // Os pedidos voltam a ser a conta aberta da mesa (sem recebimento e sem "pago"); o histórico de cada um fica como estava.
      await tx.order.updateMany({ where: { id: { in: orderIds }, storeId, receiptId: id }, data: { receiptId: null, paidAt: null } });
      const toReturn = payments.filter((p) => p.method !== "DINHEIRO").map((p) => ({ method: p.method, amountCents: p.amountCents }));
      await tx.auditLog.create({
        data: toRow({
          storeId, userId, action: "table.receive_reverse", targetType: "Receipt", targetId: id,
          metadata: { tableId: locked[0].tableId, totalCents: locked[0].totalCents, cashCents, toReturn, orders: orderIds.length, reason: reason.code },
        }),
      });
      return { orderIds, tableIds: [...new Set(orders.map((o) => o.tableId).filter((t): t is string => !!t))], cashCents, toReturn };
    }, ORDER_TX_OPTIONS);
    for (const orderId of result.orderIds) publishToStore(storeId, { type: "order.updated", orderId });
    for (const tableId of result.tableIds) publishToStore(storeId, { type: "table.updated", tableId });
    return { reversed: { id, orderIds: result.orderIds, cashCents: result.cashCents, toReturn: result.toReturn } };
  });

  // 10% DO GARÇOM: o dono corrige de quem é a taxa de uma conta já recebida (mesa sem garçom ou com a pessoa errada). Só muda a pessoa,
  // nunca o dinheiro; fica na auditoria com quem era antes.
  app.patch("/api/receipts/:id/waiter", { preHandler: [app.requirePanelAuth, app.requireOwner] }, async (request, reply) => {
    const { storeId, userId } = request.user;
    const { id } = request.params as { id: string };
    const parsed = tableWaiterSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Corpo inválido.", code: "VALIDATION_ERROR", fields: parsed.error.flatten().fieldErrors });
    const target = parsed.data.userId;
    const receipt = await prisma.receipt.findFirst({ where: { id, storeId }, select: { reversedAt: true, waiterUserId: true } });
    if (!receipt) return reply.code(404).send({ error: "Recebimento não encontrado.", code: "RECEIPT_NOT_FOUND" });
    if (receipt.reversedAt) return reply.code(409).send({ error: "Este recebimento já foi estornado.", code: "RECEIPT_ALREADY_REVERSED" });
    const person = target ? await prisma.user.findFirst({ where: { id: target, storeId }, select: { id: true, email: true, displayName: true } }) : null;
    if (target && !person) throw new CodedError(404, "USER_NOT_FOUND", "Pessoa da equipe não encontrada.");
    const waiter = person ? { id: person.id, name: memberName(person) } : null;
    await prisma.$transaction([
      prisma.receipt.updateMany({ where: { id, storeId, reversedAt: null }, data: { waiterUserId: waiter?.id ?? null, waiterName: waiter?.name ?? null } }),
      prisma.auditLog.create({ data: toRow({ storeId, userId, action: "receipt.waiter", targetType: "Receipt", targetId: id, metadata: { waiterUserId: target, previousWaiterUserId: receipt.waiterUserId } }) }),
    ]);
    return { receipt: { id, waiter } };
  });

  // ---------- SALÃO 3D ----------
  // Aviso do QR atendido (qualquer pessoa da equipe): some do mapa e da lista.
  app.post("/api/tables/:id/alerts/clear", { preHandler: app.requirePanelAuth }, async (request, reply) => {
    const { storeId, userId } = request.user;
    const { id } = request.params as { id: string };
    const parsed = tableAlertClearSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Corpo inválido.", code: "VALIDATION_ERROR", fields: parsed.error.flatten().fieldErrors });
    const { kind } = parsed.data;
    const data = kind === "ALL" ? { callWaiterAt: null, askBillAt: null } : kind === "ASK_BILL" ? { askBillAt: null } : { callWaiterAt: null };
    const result = await prisma.table.updateMany({ where: { id, storeId }, data });
    if (result.count === 0) return notFound(reply);
    logAudit({ storeId, userId, action: "table.alert_clear", targetType: "Table", targetId: id, metadata: { kind } });
    publishToStore(storeId, { type: "table.updated", tableId: id });
    return { ok: true };
  });

  // Garçom responsável: o dono escolhe qualquer pessoa da equipe; o garçom só assume a mesa para si (ou larga a que é dele).
  app.post("/api/tables/:id/waiter", { preHandler: app.requirePanelAuth }, async (request, reply) => {
    const { storeId, userId, role } = request.user;
    const { id } = request.params as { id: string };
    const parsed = tableWaiterSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Corpo inválido.", code: "VALIDATION_ERROR", fields: parsed.error.flatten().fieldErrors });
    const target = parsed.data.userId;
    const table = await prisma.table.findFirst({ where: { id, storeId }, select: { waiterUserId: true } });
    if (!table) return notFound(reply);
    if (role !== panelRoleSchema.enum.OWNER) {
      const allowed = target === userId || (target === null && table.waiterUserId === userId);
      if (!allowed) throw new CodedError(403, "FORBIDDEN_ROLE", "Você só pode assumir a mesa para você. Peça ao dono para trocar o garçom.");
      // A taxa da conta vai para o garçom da mesa: com conta aberta, só o dono passa a mesa de uma pessoa para outra.
      if (target && table.waiterUserId && table.waiterUserId !== userId) {
        const group = await tableGroupOf(prisma, storeId, id);
        const open = await prisma.order.count({ where: accountWhere(storeId, group?.ids ?? [id]) });
        if (open > 0) throw new CodedError(409, "TABLE_HAS_WAITER", "Esta mesa já está com outro garçom e tem conta aberta. Peça ao dono para trocar.");
      }
    }
    if (target && !(await prisma.user.findFirst({ where: { id: target, storeId }, select: { id: true } }))) {
      throw new CodedError(404, "USER_NOT_FOUND", "Pessoa da equipe não encontrada.");
    }
    // P1: troca de garçom e o registro juntos (quem responde pela mesa nunca muda sem rastro).
    await prisma.$transaction([
      prisma.table.updateMany({ where: { id, storeId }, data: { waiterUserId: target } }),
      prisma.auditLog.create({ data: toRow({ storeId, userId, action: "table.waiter", targetType: "Table", targetId: id, metadata: { waiterUserId: target, previousWaiterUserId: table.waiterUserId } }) }),
    ]);
    publishToStore(storeId, { type: "table.updated", tableId: id });
    return { ok: true };
  });

  // Pessoas sentadas agora (qualquer pessoa da equipe). Zera ao receber a mesa.
  app.post("/api/tables/:id/guests", { preHandler: app.requirePanelAuth }, async (request, reply) => {
    const { storeId, userId } = request.user;
    const { id } = request.params as { id: string };
    const parsed = tableGuestsSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Corpo inválido.", code: "VALIDATION_ERROR", fields: parsed.error.flatten().fieldErrors });
    const result = await prisma.table.updateMany({ where: { id, storeId }, data: { guests: parsed.data.guests } });
    if (result.count === 0) return notFound(reply);
    logAudit({ storeId, userId, action: "table.guests", targetType: "Table", targetId: id, metadata: { guests: parsed.data.guests } });
    publishToStore(storeId, { type: "table.updated", tableId: id });
    return { ok: true };
  });

  // JUNTAR MESAS (dia a dia, qualquer pessoa da equipe): junta outras mesas a esta. Uma conta só; separa ao receber.
  app.post("/api/tables/:id/join", { preHandler: app.requirePanelAuth }, async (request, reply) => {
    const { storeId, userId } = request.user;
    const { id } = request.params as { id: string };
    const parsed = tableJoinSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Corpo inválido.", code: "VALIDATION_ERROR", fields: parsed.error.flatten().fieldErrors });
    const group = await prisma.$transaction(async (tx) => {
      const current = await tableGroupOf(tx, storeId, id);
      if (!current) return null;
      const targets = parsed.data.tableIds;
      // trava as mesas envolvidas, sempre na mesma ordem (dois "juntar" ao mesmo tempo se enfileiram, sem deadlock)
      await tx.$queryRaw`SELECT "id" FROM "Table" WHERE "storeId" = ${storeId} AND "id" IN (${Prisma.join([...current.ids, ...targets])}) ORDER BY "id" FOR UPDATE`;
      const rows = await tx.table.findMany({ where: { storeId, id: { in: [current.leaderId, ...targets] } }, select: { id: true, active: true, joinedToId: true, _count: { select: { joined: true } } } });
      const leader = rows.find((r) => r.id === current.leaderId);
      const others = rows.filter((r) => targets.includes(r.id));
      if (!leader?.active || others.length !== targets.length || others.some((r) => !r.active) || targets.some((t) => current.ids.includes(t))) {
        throw new CodedError(400, "TABLE_JOIN_INVALID", "Escolha outras mesas ativas para juntar com esta.");
      }
      if (current.ids.length + targets.length > TABLE_JOIN_MAX) throw new CodedError(400, "TABLE_JOIN_INVALID", `Dá para juntar até ${TABLE_JOIN_MAX} mesas.`);
      if (others.some((r) => r.joinedToId !== null || r._count.joined > 0)) throw new CodedError(409, "TABLE_ALREADY_JOINED", "Uma das mesas já está junta com outra. Separe antes de juntar de novo.");
      await tx.table.updateMany({ where: { storeId, id: { in: targets } }, data: { joinedToId: current.leaderId } });
      const joined = await tableGroupOf(tx, storeId, current.leaderId);
      // P1: juntar e o registro na mesma transação (sem motivo obrigatório: é rotina do salão).
      if (joined) await tx.auditLog.create({ data: toRow({ storeId, userId, action: "table.join", targetType: "Table", targetId: joined.leaderId, metadata: { tableIds: joined.ids, labels: joined.labels } }) });
      return joined;
    });
    if (!group) return notFound(reply);
    for (const tableId of group.ids) publishToStore(storeId, { type: "table.updated", tableId });
    return { group: { leaderId: group.leaderId, tableIds: group.ids, label: groupLabel(group.labels) } };
  });

  // Separar as mesas juntas (a conta volta a ser de cada mesa: cada pedido continua na mesa onde foi feito).
  app.post("/api/tables/:id/separate", { preHandler: app.requirePanelAuth }, async (request, reply) => {
    const { storeId, userId } = request.user;
    const { id } = request.params as { id: string };
    const group = await tableGroupOf(prisma, storeId, id);
    if (!group) return notFound(reply);
    if (group.ids.length > 1) {
      // P1: separar e o registro juntos.
      await prisma.$transaction([
        prisma.table.updateMany({ where: { storeId, joinedToId: group.leaderId }, data: { joinedToId: null } }),
        prisma.auditLog.create({ data: toRow({ storeId, userId, action: "table.separate", targetType: "Table", targetId: group.leaderId, metadata: { tableIds: group.ids, labels: group.labels } }) }),
      ]);
      for (const tableId of group.ids) publishToStore(storeId, { type: "table.updated", tableId });
    }
    return { ok: true };
  });

  // Planta: elementos fixos do salão (as mesas e seus status vêm de GET /api/tables).
  app.get("/api/floor", { preHandler: [app.requirePanelAuth, requireFeature("floor_3d")] }, async (request) => {
    const [elements, store] = await Promise.all([
      prisma.floorElement.findMany({ where: { storeId: request.user.storeId }, orderBy: { id: "asc" } }),
      prisma.store.findUnique({ where: { id: request.user.storeId }, select: { roomShape: true, roomWidth: true, roomDepth: true, floorCount: true } }),
    ]);
    // roomSize nulo = automático (as paredes seguem as mesas)
    const roomSize = store?.roomWidth && store.roomDepth ? { width: store.roomWidth, depth: store.roomDepth } : null;
    return { elements: elements.map(({ storeId: _s, ...e }) => e), roomShape: store?.roomShape ?? "RECT", roomSize, floorCount: store?.floorCount === 2 ? 2 : 1 };
  });

  // Salvar a planta (modo edição, só o dono): posição/formato/lugares/setor das mesas e a lista COMPLETA de elementos, numa transação.
  app.put("/api/floor", { preHandler: [app.requirePanelAuth, app.requireOwner, requireFeature("floor_3d")] }, async (request, reply) => {
    const { storeId, userId } = request.user;
    const parsed = floorLayoutSchema.safeParse(request.body);
    if (!parsed.success) {
      const upstairs = parsed.error.issues.some((i) => i.message === FLOOR_UPSTAIRS_IN_USE_MESSAGE);
      return reply.code(400).send({ error: upstairs ? FLOOR_UPSTAIRS_IN_USE_MESSAGE : "Corpo inválido.", code: "VALIDATION_ERROR", fields: parsed.error.flatten().fieldErrors });
    }
    const { tables, elements, roomShape, roomSize, floorCount } = parsed.data;
    const owned = await prisma.table.count({ where: { storeId, id: { in: tables.map((t) => t.id) } } });
    if (owned !== tables.length) return notFound(reply);
    const store: Prisma.StoreUpdateInput = {
      ...(roomShape ? { roomShape } : {}),
      ...(roomSize !== undefined ? { roomWidth: roomSize?.width ?? null, roomDepth: roomSize?.depth ?? null } : {}),
      ...(floorCount ? { floorCount } : {}),
    };
    const saved = await prisma.$transaction(async (tx) => {
      for (const { id, ...layout } of tables) await tx.table.updateMany({ where: { id, storeId }, data: layout });
      await tx.floorElement.deleteMany({ where: { storeId } });
      if (elements.length) await tx.floorElement.createMany({ data: elements.map((e) => ({ ...e, storeId })) });
      if (Object.keys(store).length) await tx.store.update({ where: { id: storeId }, data: store });
      // um andar só: nenhuma mesa pode ficar no andar de cima (também as que não vieram na lista)
      const current = await tx.store.findUnique({ where: { id: storeId }, select: { floorCount: true } });
      if (current?.floorCount !== 2 && (elements.some((e) => (e.floor ?? 1) !== 1) || (await tx.table.count({ where: { storeId, floor: { not: 1 } } })))) throw new UpstairsInUse();
      return true;
    }).catch((e: unknown) => (e instanceof UpstairsInUse ? false : Promise.reject(e)));
    if (!saved) return reply.code(409).send({ error: FLOOR_UPSTAIRS_IN_USE_MESSAGE, code: "FLOOR_UPSTAIRS_IN_USE" });
    logAudit({ storeId, userId, action: "floor.save", targetType: "Store", targetId: storeId, metadata: { tables: tables.length, elements: elements.length, ...(roomShape ? { roomShape } : {}), ...(roomSize !== undefined ? { roomSize } : {}), ...(floorCount ? { floorCount } : {}) } });
    publishToStore(storeId, { type: "table.updated", tableId: "*" });
    return { ok: true };
  });

  // ---------- Público (QR) ----------
  const PUBLIC_LIMIT = { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } };

  // Linktree da mesa (NFC): só o nome da mesa, para a página mostrar "Mesa 12" (o cardápio vem à parte).
  app.get("/stores/:slug/tables/:qrToken", PUBLIC_LIMIT, async (request, reply) => {
    publicHeaders(reply);
    const { slug, qrToken } = request.params as { slug: string; qrToken: string };
    const found = await resolveTable(slug, qrToken);
    if (!found) return notFound(reply);
    return { table: { label: found.table.label } };
  });

  app.get("/stores/:slug/tables/:qrToken/menu", PUBLIC_LIMIT, async (request, reply) => {
    publicHeaders(reply);
    const { slug, qrToken } = request.params as { slug: string; qrToken: string };
    const found = await resolveTable(slug, qrToken);
    if (!found) return notFound(reply);
    const [menu, entitlements] = await Promise.all([buildMenuView(found.store), getEntitlements(found.store.id)]);
    return { ...menu, table: { label: found.table.label }, qr: { orderingEnabled: qrOrderingActive(found.store, entitlements), needsApproval: found.store.qrOrdersNeedApproval } };
  });

  app.post("/stores/:slug/tables/:qrToken/orders", { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } }, async (request, reply) => {
    publicHeaders(reply);
    const { slug, qrToken } = request.params as { slug: string; qrToken: string };
    const found = await resolveTable(slug, qrToken);
    if (!found) return notFound(reply);
    const { table, store } = found;
    // A6/P3: chave de repetição OPCIONAL (cabeçalho Idempotency-Key, mesmo formato da vitrine). Sem chave, o comportamento é o de antes.
    // A repetição vem ANTES dos limites, do teto de abertos e do "loja fechada", como na vitrine: o reenvio depois de uma queda de rede
    // não é pedido novo, mesmo que o próprio pedido tenha completado o limite ou o teto.
    const idempotencyKey = idempotencyKeyOf(request.headers);
    if (idempotencyKey === null) return reply.code(400).send({ error: "Idempotency-Key inválida.", code: "IDEMPOTENCY_KEY_INVALID" });
    if (idempotencyKey) {
      const replayed = await replayTableOrder(store.id, table.id, idempotencyKey, request.body);
      if (replayed) return reply.code(replayed.status).send(replayed.body);
    }
    // D2-2: limite duplo — rígido por (mesa, IP), generoso por mesa (não derruba a mesa inteira por um abusador).
    if (limited(`qr-order:${table.id}:${clientKey(clientIpOf(request))}`, 6) || limited(`qr-order-table:${table.id}`, 12)) return tooMany(reply);

    const modeOff = serviceModeRefusal(store, "TABLE");
    if (modeOff) return reply.code(409).send(modeOff);
    if (!qrOrderingActive(store, await getEntitlements(store.id))) return reply.code(409).send({ error: "Esta loja não recebe pedidos pelo QR. Chame o atendente.", code: "QR_ORDERING_DISABLED" });
    if (!store.acceptingOrders) return reply.code(409).send({ error: "A loja não está aceitando pedidos no momento.", code: "STORE_CLOSED" });

    const parsed = createTableOrderSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Corpo inválido.", code: "VALIDATION_ERROR", fields: parsed.error.flatten().fieldErrors });
    const input = parsed.data;

    const products = await prisma.product.findMany({ where: { storeId: store.id, id: { in: input.items.map((i) => i.productId) } }, include: { additionals: true } });
    if (products.length !== new Set(input.items.map((i) => i.productId)).size) {
      return reply.code(400).send({ error: "Um ou mais produtos não estão mais no cardápio. Atualize a página.", code: "PRODUCT_NOT_FOUND" });
    }
    const now = new Date();
    const soldOutIds = new Set((await soldOutNow(prisma, store.id, products, now)).map((p) => p.id)); // P12 (D4)
    const unavailable = products.filter((p) => !p.active || soldOutIds.has(p.id));
    if (unavailable.length > 0) {
      return reply.code(400).send({
        error: `Item indisponível no momento: ${unavailable.map((p) => p.name).join(", ")}.`,
        code: "ITEM_UNAVAILABLE",
        details: { items: unavailable.map((p) => ({ id: p.id, name: p.name })) },
      });
    }
    const built = await buildOrderLines(store.id, products, input.items);
    if (!built.ok) return reply.code(built.status).send(built.body);
    const itemsData = built.lines;
    const { subtotalCents, totalCents: quotedTotalCents } = quoteOrder({ lineTotalsCents: itemsData.map((i) => i.lineTotalCents) }); // D5
    if (store.minOrderCents !== null && subtotalCents < store.minOrderCents) {
      return reply.code(400).send({ error: minOrderMessage(store.minOrderCents), code: "MIN_ORDER" });
    }

    if ((await prisma.order.count({ where: { storeId: store.id, tableId: table.id, status: { in: [...QUEUED_ORDER_STATUSES] } } })) >= QR_OPEN_CAP) {
      return reply.code(429).send({ error: "Há muitos pedidos abertos nesta mesa. Chame o atendente.", code: "TABLE_BUSY" });
    }

    // Token do aparelho: reaproveita o enviado; senão emite um novo (devolvido UMA vez). Só o hash vai ao banco.
    // P3: com chave, os tokens emitidos aqui são derivados dela (a repetição devolve os mesmos); sem chave, aleatórios como sempre.
    const sent = deviceTokenOf(request);
    const derived = idempotencyKey ? tableOrderTokens(store.id, idempotencyKey) : null;
    const device = sent ? { token: sent, hash: hashToken(sent), issued: false } : { ...(derived?.device ?? newDeviceToken()), issued: true };
    const orderToken = derived?.order ?? newOrderToken();
    const direct = !store.qrOrdersNeedApproval; // sem aceite: entra CONFIRMADO e vai à cozinha

    let order: Awaited<ReturnType<typeof orderService.create>>;
    try {
      order = await orderService.create({
        origin: "TABLE",
        storeId: store.id,
        items: itemsData,
        release: true, // decisão do Claudio (18/11): imprime AO CHEGAR, com ou sem aceite; o aceite só muda o estado
        fields: () => ({
          tableId: table.id,
          deviceTokenHash: device.hash,
          type: "MESA",
          status: direct ? "CONFIRMADO" : "PENDENTE",
          customerName: input.customerName?.normalize("NFC"),
          // Telefone opcional, só para promoções e cupons: mandar é autorizar (a data fica como registro do consentimento).
          ...(input.customerPhone ? { customerPhone: input.customerPhone, promoOptInAt: now } : {}),
          notes: input.notes,
          subtotalCents,
          totalCents: quotedTotalCents, // sem desconto, taxa nem forma de pagamento: o recebimento é na mesa (API-24)
          paymentMethod: null,
          awaitingPayment: false,
          publicTokenHash: orderToken.hash,
          ...(idempotencyKey ? { manualKey: idempotencyKey, manualBodyHash: tableBodyHash(table.id, input) } : {}),
          statusHistory: { create: { status: direct ? "CONFIRMADO" : "PENDENTE" } },
        }),
      });
    } catch (error) {
      // Duas tentativas com a mesma chave ao mesmo tempo: a segunda perde no índice único e recebe o pedido da primeira.
      if (idempotencyKey && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const replayed = await replayTableOrder(store.id, table.id, idempotencyKey, request.body);
        if (replayed) return reply.code(replayed.status).send(replayed.body);
      }
      throw error;
    }
    // Rajada (RN-MB-08): muitos PENDENTE na mesma mesa => alerta no painel.
    if (!direct) {
      const pending = await prisma.order.count({ where: { storeId: store.id, tableId: table.id, status: "PENDENTE" } });
      if (pending >= QR_BURST_PENDING) publishToStore(store.id, { type: "table.alert", tableId: table.id, kind: "BURST" });
    }
    return reply.code(201).send({ orderId: order.id, code: order.code, status: order.status, token: orderToken.token, ...(device.issued ? { deviceToken: device.token } : {}) });
  });

  // "Minha mesa" (RN-MB-06): SÓ os pedidos deste aparelho, nesta mesa. Sem token válido: lista vazia (CA-MB-07), nunca o consumo da mesa.
  app.get("/stores/:slug/tables/:qrToken/my-orders", PUBLIC_LIMIT, async (request, reply) => {
    publicHeaders(reply);
    const { slug, qrToken } = request.params as { slug: string; qrToken: string };
    const found = await resolveTable(slug, qrToken);
    if (!found) return notFound(reply);
    const token = deviceTokenOf(request);
    const hash = hashToken(token ?? ""); // sempre calcula (tempo igual com ou sem token)
    const orders = token
      ? await prisma.order.findMany({
          where: { storeId: found.store.id, tableId: found.table.id, deviceTokenHash: hash },
          orderBy: { createdAt: "asc" },
          take: 100,
          select: {
            id: true,
            code: true,
            status: true,
            totalCents: true,
            createdAt: true,
            statusHistory: { where: { kind: "CANCEL" }, orderBy: { seq: "desc" }, take: 1, select: { reasonCode: true, source: true } },
            items: { where: { canceledAt: null }, select: {
              productName: true,
              quantity: true,
              unitPriceCents: true,
              notes: true,
              additionals: { select: { name: true, priceCents: true } },
              options: { select: { groupName: true, name: true, priceCents: true, quantity: true, priceMode: true } },
            } },
          },
        })
      : [];
    return {
      table: { label: found.table.label },
      // pedido recusado: a frase fixa do motivo (a mesma do acompanhamento), nunca o texto livre da loja
      orders: orders.map(({ statusHistory: [cancel], ...order }) => ({
        ...order,
        cancelReason: order.status === "CANCELADO" && cancel ? { customerMessage: customerMessageFor(cancel.reasonCode, messageActorFor(cancel.source)) } : null,
      })),
    };
  });

  // "Chamar atendente" e "Pedir a conta" (RN-MB-09): só avisam a equipe; no máximo 1 por minuto por mesa e tipo.
  for (const [path, kind] of [["call-waiter", "CALL_WAITER"], ["ask-bill", "ASK_BILL"]] as const) {
    app.post(`/stores/:slug/tables/:qrToken/${path}`, PUBLIC_LIMIT, async (request, reply) => {
      publicHeaders(reply);
      const { slug, qrToken } = request.params as { slug: string; qrToken: string };
      const found = await resolveTable(slug, qrToken);
      if (!found) return notFound(reply);
      // MODALIDADES: com a Mesa desligada só chama quem ainda tem pedido em aberto na mesa (para terminar e pagar a conta).
      const modeOff = serviceModeRefusal(found.store, "TABLE");
      if (modeOff && (await prisma.order.count({ where: { storeId: found.store.id, tableId: found.table.id, receiptId: null, paidAt: null, status: { not: "CANCELADO" } } })) === 0) {
        return reply.code(409).send(modeOff);
      }
      if (limited(`qr-alert:${found.table.id}:${kind}`, 1)) return reply.code(200).send({ notified: false, throttled: true });
      // SALÃO 3D: o aviso fica guardado até a equipe marcar como atendido (só grava a 1ª vez: mantém a hora original)
      await prisma.table.updateMany({ where: { id: found.table.id, ...(kind === "ASK_BILL" ? { askBillAt: null } : { callWaiterAt: null }) }, data: kind === "ASK_BILL" ? { askBillAt: new Date() } : { callWaiterAt: new Date() } });
      publishToStore(found.store.id, { type: "table.alert", tableId: found.table.id, kind });
      return reply.code(200).send({ notified: true });
    });
  }
};

export default tableRoutes;
