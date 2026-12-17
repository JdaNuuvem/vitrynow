import { z } from "zod";
import { textField } from "./text";
import { PHONE_INVALID_MESSAGE, PHONE_MAX_INPUT, isValidBrPhone } from "./phone";

// SALÃO 3D: planta do salão (mesas + elementos fixos) e o STATUS operacional da mesa. Fonte única: a API calcula
// o status com `tableStatusOf` e a tela só desenha; ninguém repete a regra.

export const TABLE_SHAPES = ["SQUARE", "ROUND", "RECT"] as const;
export const FLOOR_ELEMENT_KINDS = ["WALL", "COUNTER", "PLANT", "DOOR", "STAIRS"] as const;
// Formato do salão (as paredes em volta das mesas): retangular (segue as mesas), quadrado ou em U (vão na frente).
export const ROOM_SHAPES = ["RECT", "SQUARE", "U"] as const;
export type RoomShape = (typeof ROOM_SHAPES)[number];
export const ROOM_SHAPE_LABEL: Record<RoomShape, string> = { RECT: "Retangular", SQUARE: "Quadrado", U: "Em U" };
export const FLOOR_MAX_ELEMENTS = 200;
export const FLOOR_LIMIT_METERS = 200;
// Tamanho do salão (metros). Sem tamanho = automático: as paredes seguem as mesas. Com tamanho, as paredes ficam fixas,
// centradas na origem da planta (x = 0, z = 0).
export const ROOM_SIZE_MIN_METERS = 4;
export const ROOM_SIZE_MAX_METERS = 100;
// Andares: o salão tem um ou dois. Cada mesa e cada elemento fica num andar (1 = térreo).
export const FLOOR_LEVELS = [1, 2] as const;
export type FloorLevel = (typeof FLOOR_LEVELS)[number];
export const FLOOR_LEVEL_LABEL: Record<FloorLevel, string> = { 1: "Térreo", 2: "Andar de cima" };
export const FLOOR_UPSTAIRS_IN_USE_MESSAGE = "Há mesas ou elementos no andar de cima: leve-os para o térreo antes de deixar o salão com um andar só.";

const coord = z.number().finite().min(-FLOOR_LIMIT_METERS).max(FLOOR_LIMIT_METERS);
const rotation = z.number().int().min(0).max(359);
const area = textField({ max: 40, min: 1 }).nullable().optional();
const level = z.union([z.literal(1), z.literal(2)]);
const roomSide = z.number().finite().min(ROOM_SIZE_MIN_METERS).max(ROOM_SIZE_MAX_METERS);
export const roomSizeSchema = z.object({ width: roomSide, depth: roomSide }).strict();
export type RoomSize = z.infer<typeof roomSizeSchema>;

export const tableLayoutSchema = z.object({
  posX: coord.optional(),
  posZ: coord.optional(),
  rotation: rotation.optional(),
  shape: z.enum(TABLE_SHAPES).optional(),
  seats: z.number().int().min(1).max(20).optional(),
  area,
  floor: level.optional(),
}).strict();

export const floorElementSchema = z.object({
  kind: z.enum(FLOOR_ELEMENT_KINDS),
  posX: coord,
  posZ: coord,
  width: z.number().finite().positive().max(100),
  depth: z.number().finite().positive().max(100),
  rotation,
  area,
  floor: level.optional(),
}).strict();
export type FloorElementInput = z.infer<typeof floorElementSchema>;

// Salvar a planta inteira (modo edição): posição das mesas + lista COMPLETA de elementos (substitui a anterior).
export const floorLayoutSchema = z.object({
  tables: z.array(tableLayoutSchema.extend({ id: z.string().min(1).max(50) })).max(500),
  elements: z.array(floorElementSchema).max(FLOOR_MAX_ELEMENTS),
  roomShape: z.enum(ROOM_SHAPES).optional(),
  // null = automático (paredes seguem as mesas); ausente = não muda
  roomSize: roomSizeSchema.nullable().optional(),
  floorCount: level.optional(),
}).strict()
  .refine((v) => new Set(v.tables.map((t) => t.id)).size === v.tables.length, "mesa repetida")
  .refine((v) => v.floorCount !== 1 || [...v.tables, ...v.elements].every((x) => (x.floor ?? 1) === 1), FLOOR_UPSTAIRS_IN_USE_MESSAGE);
export type FloorLayoutInput = z.infer<typeof floorLayoutSchema>;

// Avisos do QR que a equipe marca como atendidos.
export const tableAlertClearSchema = z.object({ kind: z.enum(["CALL_WAITER", "ASK_BILL", "ALL"]) }).strict();

// Status operacional, do mais urgente para o menos.
export const TABLE_STATUSES = ["INACTIVE", "ASK_BILL", "CALL_WAITER", "WAITING", "OCCUPIED", "RESERVED", "FREE"] as const;
export type TableStatus = (typeof TABLE_STATUSES)[number];

export const TABLE_STATUS_LABEL: Record<TableStatus, string> = {
  INACTIVE: "Inativa",
  ASK_BILL: "Pediu a conta",
  CALL_WAITER: "Chamou o garçom",
  WAITING: "Aguardando atendimento",
  OCCUPIED: "Ocupada",
  RESERVED: "Reservada",
  FREE: "Livre",
};

export function tableStatusOf(t: { active: boolean; pendingOrders: number; accountOrders: number; callWaiterAt: Date | string | null; askBillAt: Date | string | null; reservedSoon?: boolean; guests?: number | null }): TableStatus {
  if (!t.active) return "INACTIVE";
  if (t.askBillAt) return "ASK_BILL";
  if (t.callWaiterAt) return "CALL_WAITER";
  if (t.pendingOrders > 0) return "WAITING";
  if (t.accountOrders > 0 || (t.guests ?? 0) > 0) return "OCCUPIED"; // pessoas sentadas sem pedido ainda = ocupada
  if (t.reservedSoon) return "RESERVED";
  return "FREE";
}

// ---------- Juntar mesas (dia a dia) ----------
// Mesas juntas viram UM grupo: a principal (a que foi tocada primeiro) + as juntadas. Uma conta só; ao receber, se separam.
export const TABLE_JOIN_MAX = 8; // mesas por grupo
// P15 (auditoria de exceções): pedido de mesa aceito que ainda não chegou à mesa (a cozinha não terminou ou o garçom não entregou).
// A conta mostra quantos; depois de receber, a mesa aparece como "Paga, aguardando pratos" (só texto: o status e o 3D não mudam).
export const TABLE_UNDELIVERED_STATUSES = ["CONFIRMADO", "EM_PREPARO", "PRONTO"] as const;
/** Por quantas horas depois de receber a mesa ainda avisa "aguardando pratos" (pedido esquecido sem baixa não marca a mesa para sempre). */
export const TABLE_PAID_AWAITING_HOURS = 6;
export const TABLE_PAID_AWAITING_LABEL = "Paga, aguardando pratos";

// SALÃO 3D — etapa da cozinha na mesa: quantos pedidos da conta (ainda não recebida) estão em cada etapa.
// Vem de GET /api/tables (`kitchen`); muda pelo tempo real `order.updated`. Não muda o status da mesa (continua "Ocupada").
export type TableKitchenStage = (typeof TABLE_UNDELIVERED_STATUSES)[number];
export type TableKitchen = Record<TableKitchenStage, number>;
export const TABLE_KITCHEN_LABEL: Record<TableKitchenStage, string> = {
  CONFIRMADO: "Na cozinha",
  EM_PREPARO: "Em preparo",
  PRONTO: "Pronto para servir",
};
export const emptyTableKitchen = (): TableKitchen =>
  Object.fromEntries(TABLE_UNDELIVERED_STATUSES.map((s) => [s, 0])) as TableKitchen;
// SALÃO 3D — tempo médio de atendimento (HUD), pedidos de MESA do dia (fuso da loja), pelo histórico de status:
// preparo = aceito → pronto; atendimento = pedido feito → entregue na mesa. Cancelado não entra.
export const SERVICE_TIME_MARKS = { accepted: "CONFIRMADO", ready: "PRONTO", served: "CONCLUIDO" } as const;
export type ServiceTimeSummary = {
  /** Início do dia da loja (ISO) — a janela vai daí até agora. */
  since: string;
  prepAvgSeconds: number | null;
  prepCount: number;
  serveAvgSeconds: number | null;
  serveCount: number;
};

/** Etapa que a mesa mostra: a mais adiantada com pedido (pronto pede o garçom; depois em preparo; depois na cozinha). */
export function tableKitchenStage(kitchen: Partial<TableKitchen> | null | undefined): TableKitchenStage | null {
  if (!kitchen) return null;
  for (let i = TABLE_UNDELIVERED_STATUSES.length - 1; i >= 0; i -= 1) {
    const stage = TABLE_UNDELIVERED_STATUSES[i];
    if ((kitchen[stage] ?? 0) > 0) return stage;
  }
  return null;
}
export const tableJoinSchema = z.object({ tableIds: z.array(z.string().min(1).max(50)).min(1).max(TABLE_JOIN_MAX - 1) }).strict()
  .refine((v) => new Set(v.tableIds).size === v.tableIds.length, "mesa repetida");

/**
 * Lugares de mesas juntas lado a lado: cada emenda perde as 2 cadeiras das pontas que se encostam
 * (2 mesas de 4 = 6 lugares; 3 mesas de 4 = 8). Nunca menos que a maior mesa do grupo.
 */
export function joinedSeats(seats: readonly number[]): number {
  if (seats.length === 0) return 0;
  const total = seats.reduce((sum, n) => sum + n, 0) - 2 * (seats.length - 1);
  return Math.max(Math.max(...seats), total);
}

// ---------- Opcionais do salão ----------
// Reserva PRENDE a mesa (status "Reservada" no salão): decisão do dono, quem libera é o gerente do salão.
// A reserva "Reservada" (BOOKED) com mesa prende a mesa a partir de 30 min antes do horário e NÃO expira sozinha: fica até
// alguém marcar "Chegou" (a mesa segue o fluxo normal, ocupada), "Não veio" ou "Cancelada" (a mesa volta a livre).
// Trava de segurança: reserva esquecida para de prender 6 h depois do horário (some do salão, mas continua na gaveta de
// reservas, que lista a partir das mesmas 6 h atrás, para o gerente acertar a situação).
export const RESERVATION_SOON_BEFORE_MIN = 30;
export const RESERVATION_HOLD_MAX_LATE_MIN = 6 * 60;
// REQUESTED = pedida pelo cliente no link da loja; a equipe confirma (BOOKED) ou recusa (CANCELED). A equipe nunca volta uma reserva para REQUESTED.
export const RESERVATION_STATUSES = ["REQUESTED", "BOOKED", "SEATED", "CANCELED", "NO_SHOW"] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];
export const RESERVATION_PANEL_STATUSES = ["BOOKED", "SEATED", "CANCELED", "NO_SHOW"] as const;
export const RESERVATION_STATUS_LABEL: Record<ReservationStatus, string> = { REQUESTED: "Aguardando confirmação", BOOKED: "Reservada", SEATED: "Chegou", CANCELED: "Cancelada", NO_SHOW: "Não veio" };
/** O que o CLIENTE lê ao acompanhar o pedido de reserva (a equipe vê RESERVATION_STATUS_LABEL). */
export const RESERVATION_CUSTOMER_LABEL: Record<ReservationStatus, string> = { REQUESTED: "Aguardando o restaurante confirmar", BOOKED: "Reserva confirmada", SEATED: "Você chegou. Bom apetite!", CANCELED: "Reserva não confirmada ou cancelada", NO_SHOW: "Reserva encerrada" };
// A14: trocas de situação permitidas (fonte única; o servidor recusa as demais com RESERVATION_INVALID_TRANSITION).
// "Chegou" é final. "Cancelada" e "Não veio" podem voltar a "Reservada" (engano) e "Não veio" pode virar "Chegou" (atrasou).
// O pedido do cliente (REQUESTED) só vira "Reservada" (confirmado) ou "Cancelada" (recusado); ninguém volta uma reserva para REQUESTED.
export const RESERVATION_TRANSITIONS: Record<ReservationStatus, readonly ReservationStatus[]> = {
  REQUESTED: ["BOOKED", "CANCELED"],
  BOOKED: ["SEATED", "CANCELED", "NO_SHOW"],
  SEATED: [],
  CANCELED: ["BOOKED"],
  NO_SHOW: ["BOOKED", "SEATED"],
};
export const canChangeReservationStatus = (from: ReservationStatus, to: ReservationStatus): boolean => from === to || RESERVATION_TRANSITIONS[from].includes(to);

const toMs = (v: Date | string | number) => (typeof v === "number" ? v : new Date(v).getTime());
/** Janela de horários (startsAt) de reserva que pode prender uma mesa AGORA: do limite de atraso até 30 min à frente. */
export function reservationHoldWindow(now: Date | number = Date.now()): { from: Date; to: Date } {
  const n = toMs(now);
  return { from: new Date(n - RESERVATION_HOLD_MAX_LATE_MIN * 60_000), to: new Date(n + RESERVATION_SOON_BEFORE_MIN * 60_000) };
}
/** A reserva prende a mesa agora? (BOOKED, com mesa, dentro da janela). Fonte única: a API usa para o status da mesa. */
export function reservationHoldsTable(r: { status: string; tableId: string | null; startsAt: Date | string }, now: Date | number = Date.now()): boolean {
  if (r.status !== "BOOKED" || !r.tableId) return false;
  const { from, to } = reservationHoldWindow(now);
  const at = toMs(r.startsAt);
  return at >= from.getTime() && at <= to.getTime();
}

// Pedido de reserva pelo cliente (link público da loja). Limites do pedido; a equipe ajusta mesa e duração ao confirmar.
export const RESERVATION_ONLINE_MAX_PARTY = 20;
export const RESERVATION_ONLINE_MAX_DAYS = 60;
export const RESERVATION_ONLINE_MIN_LEAD_MIN = 30;

const isoInstant = z.string().max(40).refine((v) => !Number.isNaN(new Date(v).getTime()), "data inválida");

export const createReservationSchema = z.object({
  tableId: z.string().min(1).max(50).nullable().optional(),
  customerName: textField({ max: 80, min: 1 }),
  customerPhone: z.string().trim().max(PHONE_MAX_INPUT, PHONE_INVALID_MESSAGE).refine(isValidBrPhone, PHONE_INVALID_MESSAGE).optional(), // regra única do telefone (./phone)
  partySize: z.number().int().min(1).max(100),
  startsAt: isoInstant,
  durationMin: z.number().int().min(15).max(720).optional(),
  notes: textField({ max: 300, multiline: true }).optional(),
}).strict();
export type CreateReservationInput = z.infer<typeof createReservationSchema>;

export const updateReservationSchema = createReservationSchema.partial().extend({ status: z.enum(RESERVATION_PANEL_STATUSES).optional() }).strict()
  .refine((v) => Object.keys(v).length > 0, "nada para alterar");

export const reservationsQuerySchema = z.object({ from: isoInstant.optional(), to: isoInstant.optional() });

/** Corpo do pedido de reserva do cliente. Telefone obrigatório: é por ele que o restaurante combina a reserva. */
export const publicReservationRequestSchema = z.object({
  customerName: textField({ max: 80, min: 1 }),
  customerPhone: z.string().trim().max(PHONE_MAX_INPUT, PHONE_INVALID_MESSAGE).refine(isValidBrPhone, PHONE_INVALID_MESSAGE),
  partySize: z.number().int().min(1).max(RESERVATION_ONLINE_MAX_PARTY),
  startsAt: isoInstant,
  notes: textField({ max: 300, multiline: true }).optional(),
}).strict();
export type PublicReservationRequestInput = z.infer<typeof publicReservationRequestSchema>;
/** Liga/desliga o pedido de reserva pelo link da loja (só o dono). */
export const reservationSettingsSchema = z.object({ online: z.boolean() }).strict();

// Garçom responsável (null = ninguém) e pessoas na mesa (null = não informado).
export const tableWaiterSchema = z.object({ userId: z.string().min(1).max(50).nullable() }).strict();
export const tableGuestsSchema = z.object({ guests: z.number().int().min(1).max(50).nullable() }).strict();
// Nome de exibição da equipe (garçom no salão). Fonte única do "nome ou parte do e-mail".
export const memberDisplayNameSchema = z.object({ displayName: textField({ max: 40, min: 1 }).nullable() }).strict();
export function memberName(user: { displayName?: string | null; email: string }): string {
  return user.displayName?.trim() || user.email.split("@")[0];
}
