import { randomBytes } from "node:crypto";
import type { FastifyPluginAsync, FastifyReply } from "fastify";
import { prisma } from "@meucardapio/db";
import {
  brPhoneDigits, canChangeReservationStatus, createReservationSchema, errorMessages, PHONE_INVALID_MESSAGE, publicReservationRequestSchema, RESERVATION_ONLINE_MAX_DAYS,
  RESERVATION_ONLINE_MIN_LEAD_MIN, reservationHoldWindow, reservationSettingsSchema, reservationsQuerySchema, updateReservationSchema,
} from "@meucardapio/shared-types";
import { logAudit } from "../lib/audit";
import { clientIpOf } from "../lib/clientIp";
import { clientKey } from "../lib/clientKey";
import { limited, tooMany } from "../lib/slidingLimit";
import { getEntitlements, requireFeature } from "../lib/subscription";
import { hashToken } from "../lib/tokenHash";
import { publishToStore } from "../realtime/hub";
import { CodedError, useDomainErrors } from "../shared/errors";

// SALÃO 3D (opcional): reservas de mesa, dentro do recurso `floor_3d`. A equipe cria e muda no painel.
// O CLIENTE só PEDE reserva pelo link da loja (quando o dono liga `reservationsOnline`): entra REQUESTED, sem mesa, e a equipe
// confirma (BOOKED, escolhendo a mesa) ou recusa (CANCELED). O cliente acompanha pelo código que recebeu (só o hash fica no banco).
// A mesa aparece como "Reservada" no mapa de 30 min antes do horário até o gerente marcar Chegou/Não veio/Cancelada
// (regra em reservationHoldsTable, shared-types). "Chegou" (SEATED) põe as pessoas na mesa.
const OPEN_REQUESTS_CAP = 30; // teto de pedidos de reserva aguardando a equipe, por loja (o link é público)
const REQUESTS_PER_MINUTE_PER_IP = 2;
const newReservationToken = () => "mcr_" + randomBytes(32).toString("base64url");
const RESERVATION_TOKEN_FORMAT = /^mcr_[A-Za-z0-9_-]{43}$/;

function publicHeaders(reply: FastifyReply) {
  reply.header("Referrer-Policy", "no-referrer").header("X-Robots-Tag", "noindex, nofollow").header("Cache-Control", "no-store");
}

/** Loja do link público que aceita pedido de reserva agora (Mesa ligada + chave do dono + recurso do plano); null = não aceita. */
async function onlineStore(slug: string) {
  const store = await prisma.store.findUnique({ where: { slug }, select: { id: true, platformSuspendedAt: true, reservationsOnline: true, tableEnabled: true } });
  if (!store || store.platformSuspendedAt) return { store: null, accepting: false };
  const accepting = store.tableEnabled && store.reservationsOnline && (await getEntitlements(store.id)).features.includes("floor_3d");
  return { store, accepting };
}
const view = (r: { id: string; tableId: string | null; customerName: string; customerPhone: string | null; partySize: number; startsAt: Date; durationMin: number; status: string; notes: string | null; table?: { label: string } | null }) => ({
  id: r.id,
  tableId: r.tableId,
  tableLabel: r.table?.label ?? null,
  customerName: r.customerName,
  customerPhone: r.customerPhone,
  partySize: r.partySize,
  startsAt: r.startsAt.toISOString(),
  durationMin: r.durationMin,
  status: r.status,
  notes: r.notes,
});

async function assertTable(storeId: string, tableId: string | null | undefined) {
  if (!tableId) return;
  const table = await prisma.table.findFirst({ where: { id: tableId, storeId }, select: { id: true } });
  if (!table) throw new CodedError(404, "TABLE_NOT_FOUND", "Mesa não encontrada.");
}

/** Outra reserva ATIVA na mesma mesa com horário sobreposto? */
async function assertNoOverlap(storeId: string, tableId: string | null | undefined, startsAt: Date, durationMin: number, ignoreId?: string) {
  if (!tableId) return;
  const end = new Date(startsAt.getTime() + durationMin * 60_000);
  const clash = await prisma.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Reservation"
    WHERE "storeId" = ${storeId} AND "tableId" = ${tableId} AND "status" = 'BOOKED' AND "id" <> ${ignoreId ?? ""}
      AND "startsAt" < ${end} AND "startsAt" + ("durationMin" * interval '1 minute') > ${startsAt}
    LIMIT 1`;
  if (clash.length) throw new CodedError(409, "RESERVATION_OVERLAP", "Esta mesa já tem reserva nesse horário.");
}

/** Frase do primeiro campo com problema (antes o painel recebia só "Corpo inválido."). */
const RESERVATION_FIELD_MESSAGES: Record<string, string> = {
  customerName: "Informe o nome de quem reservou.",
  customerPhone: PHONE_INVALID_MESSAGE,
  partySize: "Informe de 1 a 100 pessoas.",
  startsAt: "Confira o dia e a hora da reserva.",
  durationMin: "A duração vai de 15 minutos a 12 horas.",
  notes: "A observação passou de 300 caracteres.",
};
const reservationFieldMessage = (field: string | number | undefined) => RESERVATION_FIELD_MESSAGES[String(field)] ?? "Corpo inválido.";

// A equipe pode anotar quem acabou de chegar; antes disso a reserva sumiria da lista sem ninguém poder cancelar.
const PAST_TOLERANCE_MS = 15 * 60_000;
function assertNotPast(startsAt: Date) {
  if (startsAt.getTime() < Date.now() - PAST_TOLERANCE_MS) throw new CodedError(400, "RESERVATION_IN_PAST", errorMessages.RESERVATION_IN_PAST.message);
}

const reservationRoutes: FastifyPluginAsync = async (app) => {
  useDomainErrors(app);
  const panel = { preHandler: [app.requirePanelAuth, requireFeature("floor_3d")] };

  app.get("/api/reservations", panel, async (request, reply) => {
    const parsed = reservationsQuerySchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: "Período inválido.", code: "VALIDATION_ERROR" });
    // padrão: desde o limite de atraso da reserva que ainda prende mesa (toda mesa "Reservada" do salão aparece aqui)
    const from = parsed.data.from ? new Date(parsed.data.from) : reservationHoldWindow().from;
    const to = parsed.data.to ? new Date(parsed.data.to) : new Date(from.getTime() + 7 * 24 * 3600_000);
    const storeId = request.user.storeId;
    const [rows, requested, store] = await Promise.all([
      prisma.reservation.findMany({
        where: { storeId, startsAt: { gte: from, lte: to } },
        orderBy: { startsAt: "asc" },
        take: 500,
        include: { table: { select: { label: true } } },
      }),
      // pedidos do cliente aguardando a equipe aparecem SEMPRE (mesmo fora do período), para ninguém ficar sem resposta
      prisma.reservation.findMany({
        where: { storeId, status: "REQUESTED", startsAt: { gte: new Date() }, NOT: { startsAt: { gte: from, lte: to } } },
        orderBy: { startsAt: "asc" },
        take: OPEN_REQUESTS_CAP,
        include: { table: { select: { label: true } } },
      }),
      prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: { reservationsOnline: true } }),
    ]);
    return { reservations: [...requested, ...rows].map(view), settings: { online: store.reservationsOnline } };
  });

  // Liga/desliga o pedido de reserva pelo link da loja (só o dono).
  app.post("/api/reservations/settings", { preHandler: [app.requirePanelAuth, app.requireOwner, requireFeature("floor_3d")] }, async (request, reply) => {
    const { storeId, userId } = request.user;
    const parsed = reservationSettingsSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Corpo inválido.", code: "VALIDATION_ERROR", fields: parsed.error.flatten().fieldErrors });
    await prisma.store.update({ where: { id: storeId }, data: { reservationsOnline: parsed.data.online } });
    logAudit({ storeId, userId, action: "reservation.settings", targetType: "Store", targetId: storeId, metadata: { online: parsed.data.online } });
    return { settings: { online: parsed.data.online } };
  });

  app.post("/api/reservations", panel, async (request, reply) => {
    const { storeId, userId } = request.user;
    const parsed = createReservationSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: reservationFieldMessage(parsed.error.issues[0]?.path[0]), code: "VALIDATION_ERROR", fields: parsed.error.flatten().fieldErrors });
    const input = parsed.data;
    const startsAt = new Date(input.startsAt);
    const durationMin = input.durationMin ?? 90;
    assertNotPast(startsAt);
    await assertTable(storeId, input.tableId);
    await assertNoOverlap(storeId, input.tableId, startsAt, durationMin);
    const created = await prisma.reservation.create({
      data: { storeId, tableId: input.tableId ?? null, customerName: input.customerName, customerPhone: input.customerPhone ?? null, partySize: input.partySize, startsAt, durationMin, notes: input.notes ?? null, createdByUserId: userId },
      include: { table: { select: { label: true } } },
    });
    // auditoria sem nome/telefone do cliente (dado pessoal fica só na reserva)
    logAudit({ storeId, userId, action: "reservation.create", targetType: "Reservation", targetId: created.id, metadata: { tableId: created.tableId, partySize: created.partySize, startsAt: created.startsAt.toISOString() } });
    if (created.tableId) publishToStore(storeId, { type: "table.updated", tableId: created.tableId });
    return reply.code(201).send({ reservation: view(created) });
  });

  app.patch("/api/reservations/:id", panel, async (request, reply) => {
    const { storeId, userId } = request.user;
    const { id } = request.params as { id: string };
    const parsed = updateReservationSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: reservationFieldMessage(parsed.error.issues[0]?.path[0]), code: "VALIDATION_ERROR", fields: parsed.error.flatten().fieldErrors });
    const input = parsed.data;
    const current = await prisma.reservation.findFirst({ where: { id, storeId } });
    if (!current) throw new CodedError(404, "RESERVATION_NOT_FOUND", "Reserva não encontrada.");
    if (input.status && !canChangeReservationStatus(current.status, input.status)) {
      throw new CodedError(409, "RESERVATION_INVALID_TRANSITION", errorMessages.RESERVATION_INVALID_TRANSITION.message);
    }
    const tableId = input.tableId !== undefined ? input.tableId : current.tableId;
    const startsAt = input.startsAt ? new Date(input.startsAt) : current.startsAt;
    const durationMin = input.durationMin ?? current.durationMin;
    if (input.startsAt && startsAt.getTime() !== current.startsAt.getTime()) assertNotPast(startsAt); // mudar só a situação de uma reserva antiga continua valendo
    await assertTable(storeId, tableId);
    if ((input.status ?? current.status) === "BOOKED") await assertNoOverlap(storeId, tableId, startsAt, durationMin, id);

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.reservation.update({
        where: { id },
        data: {
          tableId: tableId ?? null,
          startsAt,
          durationMin,
          ...(input.customerName !== undefined ? { customerName: input.customerName } : {}),
          ...(input.customerPhone !== undefined ? { customerPhone: input.customerPhone } : {}),
          ...(input.partySize !== undefined ? { partySize: input.partySize } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          ...(input.status ? { status: input.status } : {}),
        },
        include: { table: { select: { label: true } } },
      });
      // "Chegou": as pessoas da reserva sentam na mesa (se ninguém informou antes)
      if (input.status === "SEATED" && row.tableId) await tx.table.updateMany({ where: { id: row.tableId, storeId, guests: null }, data: { guests: Math.min(50, row.partySize) } });
      return row;
    });
    logAudit({ storeId, userId, action: "reservation.update", targetType: "Reservation", targetId: id, metadata: { status: updated.status, tableId: updated.tableId, ...(current.status === "REQUESTED" && updated.status !== "REQUESTED" ? { from: "REQUESTED" } : {}) } });
    for (const t of new Set([current.tableId, updated.tableId])) if (t) publishToStore(storeId, { type: "table.updated", tableId: t });
    return { reservation: view(updated) };
  });

  // ---------- Público (link da loja) ----------
  // O botão "Reservar mesa" do linktree e do cardápio aparece pelo `store.reservations` do cardápio público (lib/menuView).
  app.post("/stores/:slug/reservations", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request, reply) => {
    publicHeaders(reply);
    const { slug } = request.params as { slug: string };
    const { store, accepting } = await onlineStore(slug);
    if (!store) return reply.code(404).send({ error: "Loja não encontrada.", code: "STORE_NOT_FOUND" });
    if (!accepting) throw new CodedError(409, "RESERVATIONS_OFFLINE", "Este restaurante não recebe pedidos de reserva pelo link. Fale com ele pelo telefone ou WhatsApp.");
    if (limited(`reservation-request:${store.id}:${clientKey(clientIpOf(request))}`, REQUESTS_PER_MINUTE_PER_IP)) return tooMany(reply);

    const parsed = publicReservationRequestSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Confira os dados da reserva.", code: "VALIDATION_ERROR", fields: parsed.error.flatten().fieldErrors });
    const input = parsed.data;
    const startsAt = new Date(input.startsAt);
    const now = Date.now();
    if (startsAt.getTime() < now + RESERVATION_ONLINE_MIN_LEAD_MIN * 60_000 || startsAt.getTime() > now + RESERVATION_ONLINE_MAX_DAYS * 24 * 3600_000) {
      throw new CodedError(400, "RESERVATION_TIME_INVALID", `Escolha um horário a partir de ${RESERVATION_ONLINE_MIN_LEAD_MIN} minutos daqui e em até ${RESERVATION_ONLINE_MAX_DAYS} dias.`);
    }
    if ((await prisma.reservation.count({ where: { storeId: store.id, status: "REQUESTED" } })) >= OPEN_REQUESTS_CAP) {
      throw new CodedError(429, "RESERVATION_REQUESTS_FULL", "O restaurante já tem muitos pedidos de reserva aguardando resposta. Tente mais tarde ou fale com ele pelo telefone.");
    }
    const token = newReservationToken();
    const created = await prisma.reservation.create({
      data: {
        storeId: store.id, status: "REQUESTED", customerName: input.customerName.normalize("NFC"), customerPhone: brPhoneDigits(input.customerPhone) ?? input.customerPhone,
        partySize: input.partySize, startsAt, notes: input.notes ?? null, createdByUserId: null, publicTokenHash: hashToken(token),
      },
      select: { id: true, partySize: true, startsAt: true },
    });
    // auditoria sem nome/telefone do cliente (dado pessoal fica só na reserva)
    logAudit({ storeId: store.id, userId: null, action: "reservation.request", targetType: "Reservation", targetId: created.id, metadata: { partySize: created.partySize, startsAt: created.startsAt.toISOString() } });
    publishToStore(store.id, { type: "table.updated", tableId: "*" }); // o Salão recarrega e mostra o pedido na gaveta de reservas
    return reply.code(201).send({ token, status: "REQUESTED", startsAt: created.startsAt.toISOString(), partySize: created.partySize });
  });

  // O cliente acompanha o pedido pelo código (no corpo, nunca na URL). Sem dado pessoal na resposta.
  app.post("/stores/:slug/reservations/lookup", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (request, reply) => {
    publicHeaders(reply);
    const { slug } = request.params as { slug: string };
    const raw = (request.body as { token?: unknown } | null)?.token;
    const token = typeof raw === "string" && RESERVATION_TOKEN_FORMAT.test(raw) ? raw : null;
    const hash = hashToken(token ?? ""); // sempre calcula (tempo igual com ou sem código válido)
    const row = token
      ? await prisma.reservation.findFirst({ where: { publicTokenHash: hash, store: { slug } }, select: { status: true, startsAt: true, partySize: true, table: { select: { label: true } } } })
      : null;
    if (!row) throw new CodedError(404, "RESERVATION_NOT_FOUND", "Reserva não encontrada.");
    return { status: row.status, startsAt: row.startsAt.toISOString(), partySize: row.partySize, tableLabel: row.status === "BOOKED" ? row.table?.label ?? null : null };
  });
};

export default reservationRoutes;
