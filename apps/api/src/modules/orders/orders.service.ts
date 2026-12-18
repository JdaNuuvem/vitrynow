import { panelRoleSchema, sanitizeText, charLength, textTooLongMessage, TEXT_TOO_LONG_CODE, CANCEL_REQUEST_KITCHEN_ANSWERS, CANCEL_REQUEST_REJECT_TEXT_MAX } from "@meucardapio/shared-types";
import { type Prisma, type prisma as prismaClient, type Order, type OrderCancelRequest, type OrderStatus, type Payment, type PrintMode } from "@meucardapio/db";
import { KITCHEN_CANCELED_CAP, KITCHEN_CANCELED_WINDOW_MIN, KITCHEN_ORDERS_CAP, memberName, ORDER_TIMELINE_CAP, SERVE_ORDERS_CAP, UNDO_REASON_CODES, UNDO_REASON_TEXT_MAX, type OrderTimelineEntry, type UndoReasonCode, type KitchenBoardView, type KitchenCanceledView, type KitchenOrderView, type ServeBoardView, type ServeOrderView, type WaiterBoardView, type WaiterCallView, type WsServerMessage } from "@meucardapio/shared-types";
import { CodedError } from "../../shared/errors";
import { createOrder, type CreateOrderCommand } from "./orders.create";
import type { AuditLogger } from "../../shared/audit";
import { gatewayOfPayment } from "../storePayments/gateway";
import { ORDER_TX_OPTIONS } from "../../lib/order-code";
import { cancelPendingTickets, enqueueCancelNoticeIfPrinted, enqueueOrderTicket, lockPrintMode } from "../printJobs/printJobs.queue";
import { customerMessageFor, messageActorFor, moneyLineFor } from "../../lib/cancelMessages";
import {
  FINAL_STATUSES,
  HUMAN_REASON_CODES,
  SYSTEM_REASON_CODES,
  DELIVERY_UNDO_WINDOW_MS, UNDO_WINDOW_MS,
  allowedTransitions,
  blockedTransitions,
  isRefundInProgress,
  type BlockedTransition,
  canCancel,
  canDecideCancelRequest,
  canRequestCancel,
  holdsMoney,
  isAdvanceAllowed,
  type Actor as ActorKind,
  type CancelPower,
  type Role,
} from "../../lib/orderStateMachine";
import { MAX_REFUND_AUTO_ATTEMPTS, refundAutoRetryable } from "../../lib/refundPolicy";
import { toCancelRequestView, toPanelOrder, type ContactAccess } from "./orders.view";
import { loadPrintMode } from "../printJobs/printMode.service";
import { optionLine, tableLabelOf } from "../../lib/printable";
import { itemEditBlock } from "../../lib/orderItemEdit";
import { addOrderItems, cancelOrderItem } from "./orders.items";
import { moveOrderTable, type TableMoveInput } from "./orders.tableMove";
import { remakeAllowed, remakeOrder, type RemakeInput } from "./orders.remake";
import type { OrderLine } from "../../lib/orderItems";
import { authorizeContactView } from "./contactAccess";
import { assertPhoneSearchRate, HISTORY_STAFF_FULL_PHONE_DIGITS, OPEN_ORDER_STATUSES, parseSearch, recordPhoneRefusal, searchOrderHistory, type HistoryQuery } from "./orders.history";
import { closedTodayIds, KANBAN_OLD_OPEN_CAP, KANBAN_TODAY_OPEN_HARD_CAP } from "./orders.kanban";
import { safeTimeZone, startOfStoreDay } from "../../lib/storeTime";
import { deductStockForOrder, reverseStockForOrder, type StockAlert } from "../../lib/stock";
import { soldOutNow } from "../../lib/stockOut";
import { paidReturnOf } from "../../lib/paidReturn";
import { logDelivererEvent } from "../../lib/deliveries";
import { notifyOrderCanceled, notifyOrderStatus } from "../whatsapp/notifications";
import { enqueueIfoodCancel, enqueueIfoodStatus, isIfoodOrder } from "../ifood/ifood.outbox";

type Db = typeof prismaClient;
type Tx = Prisma.TransactionClient;

// Kanban (RN-KB-01): pedidos em andamento; teto de segurança para não devolver a loja inteira se algo ficar preso.
const OPEN_STATUSES: OrderStatus[] = [...OPEN_ORDER_STATUSES];
export const INTERNAL_NOTE_MAX = 500;
export const CANCEL_REASON_TEXT_MAX = 500; // texto do motivo "OUTRO" (a tela já limita em 500)

// `manager` = funcionário com a função GERENTE (decisão D1 do dono): cancela em preparo e decide pedido de cancelamento.
export type PanelActor = { storeId: string; userId: string; role: Role; manager?: boolean };
const powerOf = (actor: PanelActor): CancelPower => ({ manager: actor.role === panelRoleSchema.enum.STAFF && actor.manager === true });
// P7: só o pedido de cancelamento EM ABERTO acompanha o pedido nas leituras do painel (o histórico fica na linha do tempo).
const PENDING_CANCEL_REQUEST = { where: { status: "PENDING" as const }, orderBy: { createdAt: "desc" as const }, take: 1 };
// Sem campo editável ao cliente (GRW-15): o texto que o cliente vê é derivado de (código, ator) em lib/cancelMessages.
export type CancelReason = { code: string; text?: string };
export type RefundOutcome = "NONE" | "DONE" | "PENDING";
export const ABANDON_CODES = ["MP_RECUSA", "PAGAMENTO_ANTIGO", "CONTA_DESCONECTADA", "ACERTADO_COM_CLIENTE", "OUTRO"] as const;
export type AbandonCode = (typeof ABANDON_CODES)[number];
export const MANUAL_REFUND_CODES = ["DEVOLVIDO_NO_APP_MP", "CONTA_ANTIGA", "OUTRO"] as const;
export type ManualRefundCode = (typeof MANUAL_REFUND_CODES)[number];

// Quem origina o cancelamento (persistido em Payment.refundContext para concluir depois do estorno).
type CancelOrigin = {
  source: "PANEL" | "CUSTOMER" | "SYSTEM" | "WEBHOOK";
  userId: string | null;
  actor: ActorKind;
  reason: CancelReason;
  // Preenchido quando o PROVEDOR já devolveu o dinheiro mas a Tx 2 (cancelar o pedido) ainda não concluiu: a retentativa
  // não chama o provedor de novo, só refaz a Tx 2 (estorno chamado UMA só vez).
  providerRefundedAt?: string;
  // Expiração do PIX (API-06): se o pagamento aparecer APROVADO (webhook que chegou no meio), NÃO cancela nem estorna: o pedido segue pago.
  skipIfPaid?: boolean;
  // Painel: o pedido aceito JÁ FOI PREPARADO. Os insumos não voltam ao estoque: viram desperdício (PEDIDO_CANCELADO).
  stockWasted?: boolean;
};

// Teto de tentativas AUTOMÁTICAS de estorno (o job de conciliação da API-06 para aqui; o "Tentar estorno" manual do dono segue valendo).
// Ao atingir o teto o alerta é emitido UMA vez (auditoria + log), para a loja e a operação resolverem com o Mercado Pago.
export { MAX_REFUND_AUTO_ATTEMPTS, refundAutoRetryable };

// Código do erro do provedor para o log (diagnóstico do CL-13 e da conciliação): SÓ status HTTP e código de causa, em lista
// restrita de caracteres. Nunca a mensagem, a descrição nem o corpo (podem trazer dado do pagador ou do pedido).
export function providerErrorCode(error: unknown): string {
  const safe = (v: unknown) => (typeof v === "string" || typeof v === "number") && /^[A-Za-z0-9_.-]{1,30}$/.test(String(v)) ? String(v) : "?";
  const e = (error ?? {}) as { status?: unknown; statusCode?: unknown; cause?: unknown };
  const cause = Array.isArray(e.cause) ? (e.cause[0] as { code?: unknown } | undefined) : (e.cause as { code?: unknown } | undefined);
  return `status=${safe(e.status ?? e.statusCode)} code=${safe(cause?.code)}`;
}

type OrderWithPayment = Order & { payment: Payment | null };
type PanelOrderSource = import("./orders.view").PanelOrderSource;
type HistoryRow = {
  status: OrderStatus;
  kind: string;
  source: string;
  userId: string | null;
  createdAt: Date;
  reasonCode: string | null;
  reasonText: string | null;
  customerMessage: string | null;
};

const err = (status: number, code: string, message: string) => new CodedError(status, code, message);
// Ordem "para frente" do pedido (sincronização com o iFood: evento atrasado nunca faz o status voltar).
const STATUS_RANK: Record<OrderStatus, number> = { PENDENTE: 0, CONFIRMADO: 1, EM_PREPARO: 2, PRONTO: 3, SAIU_PARA_ENTREGA: 4, CONCLUIDO: 5, CANCELADO: 6 };
const STATE_CHANGED = () => err(409, "ORDER_STATE_CHANGED", "O pedido mudou enquanto você agia. Atualize a tela.");

// Regras do pedido (ADR-0007 + contrato b3). O servidor é a única fonte das transições: toda
// mudança é um UPDATE condicional (`WHERE status = :esperado`); contagem 0 ⇒ outro agente
// (cliente, outro usuário, webhook) chegou antes. Efeitos colaterais só depois de a transição vencer.
// O que o painel precisa saber além da linha do pedido: modo de impressão da loja e se o dinheiro caiu num caixa já fechado.
// Itens como vão no tíquete da cozinha (nome com peso, adicionais e opções), sem preço: o mesmo nos ativos e nos cancelados.
const KITCHEN_ITEMS = { orderBy: { id: "asc" }, include: { additionals: true, options: { orderBy: { id: "asc" } } } } as const satisfies Prisma.Order$itemsArgs;
type KitchenItemRow = Prisma.OrderItemGetPayload<{ include: { additionals: true; options: true } }>;
function kitchenItem(item: KitchenItemRow) {
  return {
    id: item.id,
    quantity: item.quantity,
    name: item.weightGrams ? `${item.productName} (${item.weightGrams} g)` : item.productName,
    notes: item.notes,
    extras: [...item.additionals.map((a) => a.name), ...item.options.map((o) => optionLine(o.groupName, o.name, o.quantity))],
    // P6: item cancelado depois do pedido feito fica na tela da cozinha, riscado ("não fazer"), em vez de sumir sem aviso.
    ...(item.canceledAt ? { canceled: true } : {}),
  };
}
// P6: a lista, o quadro e as respostas das ações mostram só os itens ATIVOS (o cancelado fica no detalhe, riscado).
const ACTIVE_ITEMS = { where: { canceledAt: null } } as const satisfies Prisma.Order$itemsArgs;

type PanelFacts = { printMode: PrintMode; cashClosed: boolean; soldOutItems?: string[] };

export class OrderService {
  constructor(
    private readonly db: Db,
    private readonly audit: AuditLogger,
    private readonly publish: (storeId: string, message: WsServerMessage) => void,
    private readonly now: () => Date = () => new Date(),
  ) {}

  // D12: única porta de criação de pedido (vitrine, mesa, balcão).
  create(command: CreateOrderCommand) {
    return createOrder(this.db, this.publish, command);
  }

  // Toda transação do pedido usa as mesmas opções (espera e duração folgadas): a fila por lock conta no relógio da
  // transação e, com o padrão de 5 s, estourava sob carga virando 500 em fluxo de dinheiro.
  private runTx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.$transaction(fn, ORDER_TX_OPTIONS);
  }

  // ───────────── Leitura (kanban) ─────────────
  // RN-KB-01..05: pedidos em aberto, de qualquer data, mais os concluídos/cancelados DO DIA (fuso da loja). Todo aberto de HOJE
  // entra sempre; os abertos de dias anteriores têm teto (KANBAN_OLD_OPEN_CAP, os mais antigos primeiro) e o que passar dele
  // vem em `openHidden` com `openCapped` (o painel avisa e leva ao Histórico › Em aberto). Só os encerrados do dia são
  // paginados, por cursor (instante do encerramento, mais recente primeiro). PIX ainda não pago fica de fora (RN-KB-07).
  async list(actor: PanelActor, query: { cursor?: string; limit?: number }) {
    const limit = Math.min(Math.max(query.limit || 100, 1), 200);
    const store = await this.db.store.findUnique({ where: { id: actor.storeId }, select: { timezone: true, printMode: true } });
    const timezone = safeTimeZone(store?.timezone);
    const now = this.now();
    const todayStart = startOfStoreDay(now, timezone, 0);
    const include = { items: ACTIVE_ITEMS, deliverer: true, table: { select: { label: true } }, payment: true, statusHistory: { orderBy: { seq: "desc" as const }, take: 3 }, cancelRequests: PENDING_CANCEL_REQUEST };
    const openWhere = { storeId: actor.storeId, awaitingPayment: false, held: false, status: { in: OPEN_STATUSES } }; // agendado retido fica fora até a liberação (API-40)

    const [older, today] = await Promise.all([
      query.cursor ? [] : this.db.order.findMany({ where: { ...openWhere, createdAt: { lt: todayStart } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], include, take: KANBAN_OLD_OPEN_CAP }),
      query.cursor ? [] : this.db.order.findMany({ where: { ...openWhere, createdAt: { gte: todayStart } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], include, take: KANBAN_TODAY_OPEN_HARD_CAP }),
    ]);
    // Só conta no banco quando bateu no teto (o caso comum não paga a consulta extra).
    let openHidden = 0;
    if (older.length >= KANBAN_OLD_OPEN_CAP) openHidden += Math.max(0, (await this.db.order.count({ where: { ...openWhere, createdAt: { lt: todayStart } } })) - older.length);
    if (today.length >= KANBAN_TODAY_OPEN_HARD_CAP) openHidden += Math.max(0, (await this.db.order.count({ where: { ...openWhere, createdAt: { gte: todayStart } } })) - today.length);
    const open = [...older, ...today];

    const page = await closedTodayIds(this.db, actor.storeId, todayStart, limit, query.cursor);
    const found = page.ids.length ? await this.db.order.findMany({ where: { id: { in: page.ids }, storeId: actor.storeId }, include }) : [];
    const byId = new Map(found.map((o) => [o.id, o]));
    const closed = page.ids.map((id) => byId.get(id)).filter((o): o is NonNullable<typeof o> => !!o);

    const orders = [...open, ...closed];
    const [roles, cashClosed, names, soldOut] = await Promise.all([
      this.rolesOf(orders.flatMap((o) => o.statusHistory.map((h) => h.userId))),
      this.closedCashIds(actor.storeId, orders),
      this.namesOf(actor.storeId, orders.flatMap((o) => o.cancelRequests.map((r) => r.requestedById))),
      this.soldOutItemsOf(actor.storeId, open),
    ]);
    const facts = { printMode: store?.printMode ?? "LEGACY" };
    const decorate = ({ statusHistory, ...order }: (typeof orders)[number]) =>
      this.decorate(order, statusHistory, actor, roles, undefined, { ...facts, cashClosed: cashClosed.has(order.id), soldOutItems: soldOut.get(order.id) ?? [] }, names);
    const decoratedOpen = open.map(decorate);
    // Dentro de cada coluna, quem espera há mais tempo no estado fica no topo (RN-KB-04); a tela agrupa por status.
    decoratedOpen.sort((a, b) => a.statusChangedAt.getTime() - b.statusChangedAt.getTime());
    return {
      orders: [...decoratedOpen, ...closed.map(decorate)],
      nextCursor: page.nextCursor,
      serverNow: now,
      timezone,
      // Início do "hoje" da loja: pedido aberto criado ANTES disto leva o selo "de ontem" (RN-KB-03).
      todayStartsAt: todayStart,
      openCount: open.length,
      staleOpenCount: open.filter((o) => o.createdAt < todayStart).length,
      openCapped: openHidden > 0,
      openHidden,
    };
  }

  // Modo cozinha (Pedidos › Modo cozinha): pedidos ACEITOS e EM PREPARO, com tudo que vai no tíquete da cozinha (itens, opções,
  // adicionais, observações, mesa) e nada que a cozinha não usa (telefone, endereço, valores, pagamento). Pedido novo ainda não
  // aceito fica no balcão: aqui só a contagem. Mesmo filtro do quadro (PIX aguardando e agendado retido ficam de fora).
  async kitchen(actor: PanelActor): Promise<KitchenBoardView> {
    const base = { storeId: actor.storeId, awaitingPayment: false, held: false };
    const [rows, waitingAccept, canceled] = await Promise.all([
      this.db.order.findMany({
        where: { ...base, status: { in: ["CONFIRMADO", "EM_PREPARO"] } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: KITCHEN_ORDERS_CAP + 1,
        include: {
          payment: { select: { status: true } },
          table: { select: { label: true } },
          items: KITCHEN_ITEMS,
          statusHistory: { orderBy: { seq: "desc" }, take: 1, select: { createdAt: true, kind: true, detail: true } },
          cancelRequests: PENDING_CANCEL_REQUEST,
        },
      }),
      this.db.order.count({ where: { ...base, status: "PENDENTE" } }),
      this.kitchenCanceled(actor.storeId),
    ]);
    const capped = rows.length > KITCHEN_ORDERS_CAP;
    const names = await this.namesOf(actor.storeId, rows.flatMap((o) => o.cancelRequests.map((r) => r.requestedById)));
    const orders = rows.slice(0, KITCHEN_ORDERS_CAP).map((order): KitchenOrderView => ({
      id: order.id,
      code: order.code,
      type: order.type,
      status: order.status as KitchenOrderView["status"],
      tableLabel: order.table ? tableLabelOf(order.table.label) : null,
      customerName: order.customerName,
      notes: order.notes,
      createdAt: order.createdAt.toISOString(),
      statusChangedAt: (order.statusHistory[0]?.createdAt ?? order.createdAt).toISOString(),
      items: order.items.map(kitchenItem),
      allowedTransitions: allowedTransitions(order, actor.role, powerOf(actor)),
      cancelRequest: order.cancelRequests[0] ? toCancelRequestView(order.cancelRequests[0], names) : null,
      // P10: voltou para REFAZER (a última mudança foi o "Refazer"): a cozinha vê quais pratos.
      remake: order.statusHistory[0]?.kind === "REMAKE" ? order.statusHistory[0].detail ?? "" : null,
    }));
    // Quem espera há mais tempo no estado fica no topo (mesma regra do quadro, RN-KB-04).
    orders.sort((a, b) => Date.parse(a.statusChangedAt) - Date.parse(b.statusChangedAt));
    return { orders, canceled, waitingAccept, capped, serverNow: this.now().toISOString() };
  }

  // P4 (auditoria de exceções): pedido que estava NA COZINHA (aceito ou em preparo) e foi cancelado nos últimos minutos. Antes ele
  // sumia da tela sem aviso e a cozinha podia continuar preparando. Parte do histórico (índice status+data): só as linhas de
  // cancelamento recentes desta loja, e depois os pedidos delas. Cancelado de PRONTO não entra (a cozinha já tinha terminado).
  private async kitchenCanceled(storeId: string): Promise<KitchenCanceledView[]> {
    const since = new Date(this.now().getTime() - KITCHEN_CANCELED_WINDOW_MIN * 60_000);
    const rows = await this.db.orderStatusHistory.findMany({
      where: { storeId, status: "CANCELADO", createdAt: { gte: since } },
      orderBy: { seq: "desc" },
      take: KITCHEN_CANCELED_CAP,
      select: { orderId: true, reasonCode: true, createdAt: true },
    });
    if (rows.length === 0) return [];
    const orders = await this.db.order.findMany({
      where: { id: { in: rows.map((row) => row.orderId) }, storeId, status: "CANCELADO", awaitingPayment: false, held: false },
      include: {
        table: { select: { label: true } },
        items: KITCHEN_ITEMS,
        statusHistory: { orderBy: { seq: "desc" }, take: 2, select: { status: true } },
      },
    });
    const byId = new Map(orders.map((order) => [order.id, order]));
    const out: KitchenCanceledView[] = [];
    for (const row of rows) {
      const order = byId.get(row.orderId);
      const was = order?.statusHistory[1]?.status;
      if (!order || (was !== "CONFIRMADO" && was !== "EM_PREPARO")) continue;
      byId.delete(row.orderId); // duas linhas de cancelamento do mesmo pedido (não deveria haver): um cartão só
      out.push({
        id: order.id,
        code: order.code,
        type: order.type,
        tableLabel: order.table ? tableLabelOf(order.table.label) : null,
        customerName: order.customerName,
        canceledAt: row.createdAt.toISOString(),
        wasStatus: was,
        reasonCode: row.reasonCode,
        items: order.items.map(kitchenItem),
      });
    }
    return out;
  }

  // Aviso ao garçom: pedidos de MESA prontos na cozinha e ainda não entregues. Só o necessário para levar o prato (mesa, itens, nome);
  // sem telefone, valores nem pagamento. As mesas do próprio garçom vêm primeiro; dentro de cada grupo, quem espera há mais tempo.
  async readyToServe(actor: PanelActor): Promise<ServeBoardView> {
    const rows = await this.db.order.findMany({
      where: { storeId: actor.storeId, type: "MESA", status: "PRONTO", tableId: { not: null } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: SERVE_ORDERS_CAP,
      include: {
        payment: { select: { status: true } },
        table: { select: { label: true, waiterUserId: true, waiter: { select: { email: true, displayName: true } } } },
        items: { where: { canceledAt: null }, orderBy: { id: "asc" }, select: { id: true, quantity: true, productName: true, weightGrams: true } },
        statusHistory: { orderBy: { seq: "desc" }, take: 1, select: { createdAt: true } },
      },
    });
    const orders = rows
      .filter((order) => order.table && order.tableId)
      .map((order): ServeOrderView => {
        const serve = allowedTransitions(order, actor.role).find((t) => t.kind === "ADVANCE" && t.to === "CONCLUIDO");
        return {
          id: order.id,
          code: order.code,
          tableId: order.tableId!,
          tableLabel: tableLabelOf(order.table!.label),
          waiterName: order.table!.waiter ? memberName(order.table!.waiter) : null,
          mine: order.table!.waiterUserId === actor.userId,
          customerName: order.customerName,
          readySince: (order.statusHistory[0]?.createdAt ?? order.createdAt).toISOString(),
          items: order.items.map((item) => ({ id: item.id, quantity: item.quantity, name: item.weightGrams ? `${item.productName} (${item.weightGrams} g)` : item.productName })),
          serve: serve ? { to: serve.to, label: serve.label } : null,
        };
      })
      .sort((a, b) => Number(b.mine) - Number(a.mine) || Date.parse(a.readySince) - Date.parse(b.readySince));
    return { orders, serverNow: this.now().toISOString() };
  }

  // Modo garçom: os pratos prontos (os mesmos do aviso) e os chamados das mesas ainda não atendidos ("Chamar atendente" e
  // "Pedir a conta"). Só mesa, tipo, hora e garçom responsável. Mesa desativada não conta (o QR dela não chama). Uma mesa que
  // chamou e pediu a conta aparece duas vezes: cada aviso é atendido à parte (POST /api/tables/:id/alerts/clear).
  async waiterBoard(actor: PanelActor): Promise<WaiterBoardView> {
    const [serve, tables] = await Promise.all([
      this.readyToServe(actor),
      this.db.table.findMany({
        where: { storeId: actor.storeId, active: true, OR: [{ callWaiterAt: { not: null } }, { askBillAt: { not: null } }] },
        orderBy: [{ position: "asc" }, { label: "asc" }],
        take: SERVE_ORDERS_CAP,
        select: { id: true, label: true, callWaiterAt: true, askBillAt: true, waiterUserId: true, waiter: { select: { email: true, displayName: true } } },
      }),
    ]);
    const calls: WaiterCallView[] = [];
    for (const table of tables) {
      const base = { tableId: table.id, tableLabel: tableLabelOf(table.label), waiterName: table.waiter ? memberName(table.waiter) : null, mine: table.waiterUserId === actor.userId };
      if (table.callWaiterAt) calls.push({ ...base, kind: "CALL_WAITER", since: table.callWaiterAt.toISOString() });
      if (table.askBillAt) calls.push({ ...base, kind: "ASK_BILL", since: table.askBillAt.toISOString() });
    }
    calls.sort((a, b) => Number(b.mine) - Number(a.mine) || Date.parse(a.since) - Date.parse(b.since));
    return { ...serve, calls };
  }

  // Histórico (RN-HP): busca e filtros por período; só linhas de lista (telefone mascarado, sem endereço).
  async history(actor: PanelActor, query: HistoryQuery) {
    const store = await this.db.store.findUnique({ where: { id: actor.storeId }, select: { timezone: true } });
    // Busca por telefone do STAFF é um "este número é cliente?": 10 por hora e rastro ESTRITO (gravado antes de responder; se
    // não gravar, não responde: falha fechada como o contato completo). Nunca os dígitos, só o tamanho do termo.
    const search = parseSearch(query.q, actor.role);
    let skipPhone = false;
    if (search?.phone && actor.role !== panelRoleSchema.enum.OWNER) {
      try {
        assertPhoneSearchRate(actor.userId, this.now().getTime());
      } catch (error) {
        // A recusa deixa rastro (só contagem, nunca os dígitos), mas só a 1ª da hora e nas marcas 10/100/1000: o dono vê o padrão sem ruído.
        const refusals = recordPhoneRefusal(actor.userId, this.now().getTime());
        if (refusals !== null) this.audit.log({ storeId: actor.storeId, userId: actor.userId, action: "order.history_phone_search_blocked", targetType: "Store", targetId: actor.storeId, metadata: { termLength: search.phone.length, refusals } });
        // Termo só de dígitos que cabe num CÓDIGO de pedido (< 10 dígitos): não leva 429, cai para código e nome (sem o telefone, sem oráculo).
        if (search.code !== null && search.phone.length < HISTORY_STAFF_FULL_PHONE_DIGITS) skipPhone = true;
        else throw error;
      }
      if (!skipPhone) {
        try {
          await this.audit.logStrict({ storeId: actor.storeId, userId: actor.userId, action: "order.history_phone_search", targetType: "Store", targetId: actor.storeId, metadata: { termLength: search.phone.length } });
        } catch (error) {
          // A causa vai em `cause` e a rota a registra pelo serializador seguro do log (nunca console.error com o erro bruto).
          throw Object.assign(err(503, "AUDIT_UNAVAILABLE", "Busca por telefone indisponível agora. Busque pelo código ou pelo nome, ou tente de novo em instantes."), { cause: error });
        }
      }
    }
    return searchOrderHistory(this.db, actor.storeId, safeTimeZone(store?.timezone), this.now(), query, actor.role, { skipPhone });
  }

  // Observação interna do pedido (API-54): texto livre da equipe, nunca ao cliente nem ao tíquete. A auditoria registra
  // QUE mudou e o tamanho, nunca o texto (pode ter dado pessoal). SQL direto de propósito: anotar não é atividade do pedido e
  // não pode mexer em `updatedAt` (que o kanban e os relatórios leem; QA-28 H1).
  async setInternalNote(actor: PanelActor, orderId: string, note: string | null) {
    const text = note === null ? null : note.trim() || null;
    if (text && text.length > INTERNAL_NOTE_MAX) throw err(400, "NOTE_TOO_LONG", `A observação pode ter até ${INTERNAL_NOTE_MAX} caracteres.`);
    const updated = await this.db.$executeRaw`UPDATE "Order" SET "internalNote" = ${text} WHERE "id" = ${orderId} AND "storeId" = ${actor.storeId}`;
    if (updated !== 1) throw err(404, "ORDER_NOT_FOUND", "Pedido não encontrado.");
    this.audit.log({ storeId: actor.storeId, userId: actor.userId, action: "order.internal_note", targetType: "Order", targetId: orderId, metadata: { length: text?.length ?? 0 } });
    return { internalNote: text };
  }

  // Pix pela CHAVE da loja (sem Mercado Pago): o dinheiro cai direto na conta do lojista e ninguém avisa o sistema. A equipe
  // confere no app do banco e marca "Pix recebido": grava `paidAt` (vira dinheiro recebido no caixa e nos relatórios).
  // Só vale para pedido PIX SEM cobrança do Mercado Pago (essa se confirma sozinha) e ainda não marcado; nunca desmarca.
  async confirmPixReceived(actor: PanelActor, orderId: string) {
    const paidAt = this.now();
    const updated = await this.db.order.updateMany({
      where: { id: orderId, storeId: actor.storeId, paymentMethod: "PIX", paidAt: null, status: { not: "CANCELADO" }, payment: { is: null } },
      data: { paidAt },
    });
    if (updated.count !== 1) {
      const exists = await this.db.order.findFirst({ where: { id: orderId, storeId: actor.storeId }, select: { id: true } });
      if (!exists) throw err(404, "ORDER_NOT_FOUND", "Pedido não encontrado.");
      throw err(409, "PIX_CONFIRM_INVALID", "Este pedido não tem Pix pela chave da loja para confirmar (ou já foi confirmado).");
    }
    this.audit.log({ storeId: actor.storeId, userId: actor.userId, action: "order.pix_received", targetType: "Order", targetId: orderId, metadata: {} });
    this.publish(actor.storeId, { type: "order.updated", orderId });
    return { paidAt };
  }

  async get(actor: PanelActor, orderId: string) {
    const order = await this.db.order.findFirst({
      where: { id: orderId, storeId: actor.storeId },
      include: { items: ACTIVE_ITEMS, deliverer: true, table: { select: { label: true } }, payment: true, statusHistory: { orderBy: { seq: "desc" }, take: 3 }, cancelRequests: PENDING_CANCEL_REQUEST },
    });
    if (!order) throw err(404, "ORDER_NOT_FOUND", "Pedido não encontrado.");
    const { statusHistory, ...rest } = order;
    const [roles, facts, names, soldOut] = await Promise.all([
      this.rolesOf(statusHistory.map((h) => h.userId)),
      this.factsOf(actor.storeId, order),
      this.namesOf(actor.storeId, order.cancelRequests.map((r) => r.requestedById)),
      this.soldOutItemsOf(actor.storeId, [order]),
    ]);
    return this.decorate(rest, statusHistory, actor, roles, undefined, { ...facts, soldOutItems: soldOut.get(order.id) ?? [] }, names);
  }

  // Detalhe do pedido (PRD-15): contato completo conforme papel e idade; a abertura com dado completo é auditada
  // (`order.view_contact`, sem o dado na linha), uma vez por usuário+pedido a cada 10 min.
  async detail(actor: PanelActor, orderId: string) {
    const order = await this.db.order.findFirst({
      where: { id: orderId, storeId: actor.storeId },
      include: { items: { include: { additionals: true, options: true } }, deliverer: true, table: { select: { label: true } }, payment: true, statusHistory: { orderBy: { seq: "desc" }, take: 3 }, cancelRequests: PENDING_CANCEL_REQUEST },
    });
    if (!order) throw err(404, "ORDER_NOT_FOUND", "Pedido não encontrado.");
    const { statusHistory, ...rest } = order;
    const [roles, baseFacts, timeline, names, soldOut] = await Promise.all([
      this.rolesOf(statusHistory.map((h) => h.userId)),
      this.factsOf(actor.storeId, order),
      this.timelineOf(actor.storeId, order.id),
      this.namesOf(actor.storeId, [...order.cancelRequests.map((r) => r.requestedById), ...order.items.map((i) => i.canceledById)]),
      this.soldOutItemsOf(actor.storeId, [order]),
    ]);
    const facts = { ...baseFacts, soldOutItems: soldOut.get(order.id) ?? [] };
    const closedAt = statusHistory[0]?.createdAt ?? null;
    // Contato completo só depois de o rastro estar gravado (falha fechada; ver contactAccess.ts).
    const decision = await authorizeContactView({ db: this.db, audit: this.audit, now: this.now }, actor, order, closedAt);
    return { ...this.decorate(rest, statusHistory, actor, roles, { detail: true, access: decision.access, contactUnavailable: decision.unavailable }, facts, names), timeline };
  }

  // P1 (auditoria de exceções): o histórico inteiro do pedido, na ordem, com quem fez. Nome = nome de exibição na equipe (sem ele,
  // só o papel: o e-mail nunca sai). Só no detalhe; a lista do quadro não carrega isto.
  // P7: os pedidos de cancelamento entram na mesma linha do tempo (pedido, resposta da cozinha e recusa; a aprovação é o CANCEL).
  private async timelineOf(storeId: string, orderId: string): Promise<OrderTimelineEntry[]> {
    const [rows, requests, edited, moves] = await Promise.all([
      this.db.orderStatusHistory.findMany({
        where: { orderId, storeId },
        orderBy: { seq: "asc" },
        take: ORDER_TIMELINE_CAP,
        select: { status: true, kind: true, source: true, userId: true, reasonCode: true, reasonText: true, createdAt: true, detail: true },
      }),
      this.db.orderCancelRequest.findMany({ where: { orderId, storeId }, orderBy: { createdAt: "asc" }, take: ORDER_TIMELINE_CAP }),
      // P6: itens cancelados e acrescentados depois do pedido feito.
      this.db.orderItem.findMany({
        where: { orderId, storeId, OR: [{ canceledAt: { not: null } }, { addedAt: { not: null } }] },
        orderBy: { id: "asc" },
        take: ORDER_TIMELINE_CAP,
        select: { quantity: true, productName: true, weightGrams: true, canceledAt: true, canceledById: true, cancelReasonCode: true, cancelReasonText: true, addedAt: true, addedById: true },
      }),
      // P9: trocas de mesa.
      this.db.orderTableMove.findMany({ where: { orderId, storeId }, orderBy: { createdAt: "asc" }, take: ORDER_TIMELINE_CAP }),
    ]);
    const ids = [
      ...new Set(
        [
          ...rows.map((row) => row.userId),
          ...requests.flatMap((r) => [r.requestedById, r.kitchenAnsweredById, r.decidedById]),
          ...edited.flatMap((i) => [i.canceledById, i.addedById]),
          ...moves.map((m) => m.userId),
        ].filter((id): id is string => !!id),
      ),
    ];
    const users = ids.length === 0 ? [] : await this.db.user.findMany({ where: { id: { in: ids }, storeId }, select: { id: true, role: true, displayName: true } });
    const byId = new Map(users.map((user) => [user.id, user]));
    const who = (userId: string | null) => {
      const user = userId ? byId.get(userId) : undefined;
      return { by: user?.displayName?.trim() || null, byRole: user?.role ?? null };
    };
    const entries: OrderTimelineEntry[] = rows.map((row) => ({
      at: row.createdAt.toISOString(),
      status: row.status,
      kind: row.kind,
      source: row.source,
      ...who(row.userId),
      reasonCode: row.reasonCode,
      reasonText: row.reasonText,
      ...(row.kind === "REMAKE" ? { item: row.detail } : {}), // P10: os pratos mandados refazer
    }));
    for (const r of requests) {
      entries.push({ at: r.createdAt.toISOString(), status: "", kind: "CANCEL_REQUEST", source: "PANEL", ...who(r.requestedById), reasonCode: r.reasonCode, reasonText: r.reasonText });
      if (r.kitchenAnsweredAt && r.kitchenAnswer) {
        entries.push({ at: r.kitchenAnsweredAt.toISOString(), status: "", kind: "CANCEL_REQUEST_KITCHEN", source: "PANEL", ...who(r.kitchenAnsweredById), reasonCode: r.kitchenAnswer, reasonText: null });
      }
      if (r.status === "REJECTED" && r.decidedAt) {
        entries.push({ at: r.decidedAt.toISOString(), status: "", kind: "CANCEL_REQUEST_REJECTED", source: "PANEL", ...who(r.decidedById), reasonCode: null, reasonText: r.decisionText });
      }
    }
    // P6: cada item cancelado é uma linha; os acrescentados juntos (mesmo instante e mesma pessoa) viram uma linha só.
    const itemText = (i: { quantity: number; productName: string; weightGrams: number | null }) => `${i.quantity}× ${i.weightGrams ? `${i.productName} (${i.weightGrams} g)` : i.productName}`;
    const additions = new Map<string, { at: Date; by: string | null; items: string[] }>();
    for (const i of edited) {
      if (i.canceledAt) {
        entries.push({ at: i.canceledAt.toISOString(), status: "", kind: "ITEM_CANCEL", source: "PANEL", ...who(i.canceledById), reasonCode: i.cancelReasonCode, reasonText: i.cancelReasonText, item: itemText(i) });
      }
      if (i.addedAt) {
        const key = `${i.addedAt.toISOString()}|${i.addedById ?? ""}`;
        const group = additions.get(key) ?? { at: i.addedAt, by: i.addedById, items: [] };
        group.items.push(itemText(i));
        additions.set(key, group);
      }
    }
    for (const group of additions.values()) {
      entries.push({ at: group.at.toISOString(), status: "", kind: "ITEM_ADD", source: "PANEL", ...who(group.by), reasonCode: null, reasonText: null, item: group.items.join(", ") });
    }
    for (const m of moves) {
      entries.push({ at: m.createdAt.toISOString(), status: "", kind: "TABLE_MOVE", source: "PANEL", ...who(m.userId), reasonCode: m.reasonCode, reasonText: m.reasonText, item: `${m.fromLabel} → ${m.toLabel}` });
    }
    // Ordem do tempo; no mesmo instante, o histórico do pedido antes (sort estável).
    return entries.sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).slice(0, ORDER_TIMELINE_CAP);
  }

  // Fatos da loja e do caixa que a máquina de estados precisa para não liberar botão que falha (P5) e para a faixa
  // "Avise a cozinha" (P4: o painel só sabe que a impressora não avisa a cozinha se souber o modo de impressão).
  private async factsOf(storeId: string, order: Pick<Order, "id" | "status" | "paymentMethod" | "paidAt" | "type">): Promise<PanelFacts> {
    const [printMode, cashClosed] = await Promise.all([loadPrintMode(this.db, storeId), this.closedCashIds(storeId, [order])]);
    return { printMode, cashClosed: cashClosed.has(order.id) };
  }

  // P12 (D4): pedido PENDENTE com produto que esgotou depois de chegar (manual ou pelo estoque) → nomes dos itens, para o aviso
  // "Esgotado" no quadro e no detalhe. Só PENDENTE: o aceito já baixou o estoque dele (a falta é de quem vem depois). Pega
  // também o pedido do iFood e o agendado liberado, que entram sem passar pela checagem do balcão.
  private async soldOutItemsOf(
    storeId: string,
    orders: { id: string; status: OrderStatus; items: { productId: string | null; productName: string; canceledAt: Date | null }[] }[],
  ): Promise<Map<string, string[]>> {
    const pending = orders.filter((o) => o.status === "PENDENTE");
    const ids = [...new Set(pending.flatMap((o) => o.items.filter((i) => !i.canceledAt && i.productId).map((i) => i.productId!)))];
    if (ids.length === 0) return new Map();
    const products = await this.db.product.findMany({ where: { storeId, id: { in: ids } }, select: { id: true, soldOut: true, soldOutUntil: true } });
    const out = new Set((await soldOutNow(this.db, storeId, products, this.now())).map((p) => p.id));
    const result = new Map<string, string[]>();
    for (const order of pending) {
      const names = [...new Set(order.items.filter((i) => !i.canceledAt && i.productId && out.has(i.productId)).map((i) => i.productName))];
      if (names.length) result.set(order.id, names);
    }
    return result;
  }

  // Pedidos ABERTOS cujo dinheiro entrou num caixa que já fechou: a mesma regra de closedCashSessionOf, em lote (uma consulta só
  // para o quadro inteiro). Só pedido em dinheiro, pago e fora de mesa pode cair aqui.
  private async closedCashIds(storeId: string, orders: Pick<Order, "id" | "status" | "paymentMethod" | "paidAt" | "type">[]): Promise<Set<string>> {
    const candidates = orders.filter((o) => !FINAL_STATUSES.includes(o.status) && o.paymentMethod === "DINHEIRO" && o.paidAt && o.type !== "MESA");
    if (candidates.length === 0) return new Set();
    const times = candidates.map((o) => o.paidAt!.getTime());
    const sessions = await this.db.cashSession.findMany({
      where: { storeId, closedAt: { not: null, gte: new Date(Math.min(...times)) }, openedAt: { lte: new Date(Math.max(...times)) } },
      select: { openedAt: true, closedAt: true },
    });
    return new Set(candidates.filter((o) => sessions.some((s) => s.openedAt <= o.paidAt! && s.closedAt! >= o.paidAt!)).map((o) => o.id));
  }

  // Nome de exibição na equipe (sem nome, null; o e-mail nunca sai). Só usuários desta loja.
  private async namesOf(storeId: string, userIds: (string | null)[]): Promise<Map<string, string | null>> {
    const ids = [...new Set(userIds.filter((u): u is string => !!u))];
    if (ids.length === 0) return new Map();
    const users = await this.db.user.findMany({ where: { id: { in: ids }, storeId }, select: { id: true, displayName: true } });
    return new Map(users.map((u) => [u.id, u.displayName?.trim() || null]));
  }

  private async rolesOf(userIds: (string | null)[]) {
    const ids = [...new Set(userIds.filter((u): u is string => !!u))];
    if (ids.length === 0) return new Map<string, string>();
    const users = await this.db.user.findMany({ where: { id: { in: ids } }, select: { id: true, role: true } });
    return new Map(users.map((u) => [u.id, u.role as string]));
  }

  // Monta a resposta do painel por ALLOWLIST (orders.view.ts): nunca espalha a linha do Prisma.
  private decorate(
    order: PanelOrderSource & { cancelRequests?: OrderCancelRequest[] },
    history: HistoryRow[],
    actor: PanelActor,
    roles: Map<string, string>,
    opts: { detail: boolean; access: ContactAccess; contactUnavailable?: "AUDIT_UNAVAILABLE" | null } = { detail: false, access: "MASKED" },
    facts: PanelFacts = { printMode: "LEGACY", cashClosed: false },
    names: Map<string, string | null> = new Map(),
  ) {
    const role = actor.role;
    const power = powerOf(actor);
    const last = history[0];
    const undo = this.undoInfo(order, history, role, power);
    const machine = { ...order, cashClosed: facts.cashClosed };
    const pendingRequest = order.cancelRequests?.[0] ?? null;
    // P6: o que este usuário pode fazer com os itens (só no detalhe). Bloqueio = por que os itens não mudam.
    const itemBlock = opts.detail ? itemEditBlock(order) : null;
    const itemEdit = opts.detail ? { block: itemBlock, canCancel: !itemBlock && canCancel(machine, role, power), canAdd: !itemBlock } : undefined;
    // P10: "Refazer" (só no detalhe): pedido de mesa pronto ou entregue, conta aberta, para o dono e o gerente.
    const canRemake = opts.detail ? remakeAllowed(order) && (role === panelRoleSchema.enum.OWNER || power.manager === true) : undefined;
    const cancelRow = order.status === "CANCELADO" && last?.kind === "CANCEL" ? last : null;
    return toPanelOrder(
      order,
      {
        statusChangedAt: last?.createdAt ?? order.createdAt,
        serverNow: this.now(),
        allowedTransitions: allowedTransitions(machine, role, power),
        blocked: [...blockedTransitions(machine, role, power), ...this.undoBlocked(order, history, role, power)],
        printMode: facts.printMode,
        soldOutItems: facts.soldOutItems ?? [],
        canUndo: undo.canUndo,
        undoUntil: undo.until?.toISOString() ?? null,
        cancel: cancelRow && {
          reasonCode: cancelRow.reasonCode,
          reasonText: cancelRow.reasonText,
          // Frase fixa por (motivo, ator): texto livre nunca chega ao cliente. A linha de dinheiro é calculada agora.
          customerMessage: customerMessageFor(cancelRow.reasonCode, messageActorFor(cancelRow.source as "PANEL" | "CUSTOMER" | "SYSTEM" | "WEBHOOK")),
          moneyLine: moneyLineFor(order.payment, cancelRow.reasonCode),
          at: cancelRow.createdAt.toISOString(),
          by: cancelRow.source === "CUSTOMER" ? "CUSTOMER" : cancelRow.source === "PANEL" ? (roles.get(cancelRow.userId ?? "") ?? panelRoleSchema.enum.OWNER) : "SYSTEM",
          // P16: o que voltar ao cliente (lançado no caixa ou "devolver" pela maquininha, Pix ou vale); null = nada pela loja.
          paidReturn: paidReturnOf(order),
        },
        cancelRequest: pendingRequest ? toCancelRequestView(pendingRequest, names) : null,
        canRequestCancel: !pendingRequest && canRequestCancel(machine, role, power),
        canDecideCancelRequest: !!pendingRequest && canDecideCancelRequest(role, power),
        itemEdit,
        canRemake,
        names,
      },
      opts,
    );
  }

  // P10 (auditoria de exceções): "Entregue na mesa" por engano. Pedido de MESA que acabou de ir de Pronto para Concluído, com a conta
  // ainda aberta (não recebida nem paga): o dono e o gerente voltam para Pronto (o prato volta ao aviso do garçom) nos primeiros
  // 15 min, com motivo. Depois disso, ninguém (nem o dono): a correção vira "Refazer" ou "Mudar de mesa". null = não é esse caso.
  private deliveryUndo(order: Pick<OrderWithPayment, "type" | "status" | "receiptId" | "paidAt" | "payment">, history: Pick<HistoryRow, "kind" | "status" | "createdAt">[], role: Role, power: CancelPower): "OPEN" | "EXPIRED" | null {
    const [last, prev] = history;
    if (order.type !== "MESA" || order.status !== "CONCLUIDO" || !last || !prev || last.kind !== "ADVANCE" || last.status !== "CONCLUIDO" || prev.status !== "PRONTO") return null;
    if (order.receiptId || order.paidAt || order.payment?.status === "ESTORNO_PENDENTE") return null;
    if (role !== panelRoleSchema.enum.OWNER && power.manager !== true) return null;
    return this.now().getTime() - last.createdAt.getTime() > DELIVERY_UNDO_WINDOW_MS ? "EXPIRED" : "OPEN";
  }

  // Desfazer só vale para a última ação "para frente" (kind ADVANCE) e nunca depois de um desfazer.
  private undoInfo(order: OrderWithPayment, history: HistoryRow[], role: Role, power: CancelPower = {}): { canUndo: boolean; until: Date | null } {
    const delivery = this.deliveryUndo(order, history, role, power);
    if (delivery) return delivery === "OPEN" ? { canUndo: true, until: new Date(history[0].createdAt.getTime() + DELIVERY_UNDO_WINDOW_MS) } : { canUndo: false, until: null };
    const [last, prev] = history;
    if (!last || !prev || FINAL_STATUSES.includes(order.status) || last.kind !== "ADVANCE" || last.status !== order.status) {
      return { canUndo: false, until: null };
    }
    if (order.payment?.status === "ESTORNO_PENDENTE") return { canUndo: false, until: null };
    if (role === panelRoleSchema.enum.OWNER) return { canUndo: true, until: null };
    const deadline = new Date(last.createdAt.getTime() + UNDO_WINDOW_MS);
    const open = this.now() <= deadline;
    return { canUndo: open, until: open ? deadline : null };
  }

  // Desfazer existe (última ação "para frente") mas não está disponível para este usuário.
  private undoBlocked(order: OrderWithPayment, history: HistoryRow[], role: Role, power: CancelPower = {}): BlockedTransition[] {
    const delivery = this.deliveryUndo(order, history, role, power);
    if (delivery) return delivery === "EXPIRED" ? [{ to: "PRONTO", kind: "UNDO", reason: "DELIVERY_UNDO_EXPIRED" }] : [];
    const [last, prev] = history;
    if (!last || !prev || FINAL_STATUSES.includes(order.status) || last.kind !== "ADVANCE" || last.status !== order.status) return [];
    if (isRefundInProgress(order.payment)) return [{ to: prev.status, kind: "UNDO", reason: "REFUND_PENDING" }];
    if (role !== panelRoleSchema.enum.OWNER && this.now().getTime() - last.createdAt.getTime() > UNDO_WINDOW_MS) {
      return [{ to: prev.status, kind: "UNDO", reason: "UNDO_WINDOW_EXPIRED" }];
    }
    return [];
  }

  // ───────────── Avançar ─────────────
  async transition(actor: PanelActor, orderId: string, to: OrderStatus) {
    const order = await this.load(actor.storeId, orderId);
    if (order.payment?.status === "ESTORNO_PENDENTE") throw err(409, "REFUND_PENDING", "Há um estorno em andamento neste pedido.");
    if (!isAdvanceAllowed(order, to)) throw err(409, "INVALID_TRANSITION", "Esta mudança de status não é permitida.");

    // RN-CX-02(b): pedido pago na entrega/retirada em DINHEIRO só vira dinheiro recebido ao ser CONCLUIDO (quem vence a corrida grava `paidAt`)
    const receivesCash = to === "CONCLUIDO" && order.paymentMethod === "DINHEIRO" && !order.paidAt && order.totalCents > 0;
    let stockAlerts: StockAlert[] = [];
    await this.runTx(async (tx) => {
      // A13 (RN-B2-07, igual ao lançamento manual e à mesa): dinheiro recebido só com caixa ABERTO. FOR SHARE: o fechamento
      // (FOR UPDATE) espera esta conclusão terminar, e o dinheiro nunca cai num caixa já fechado.
      if (receivesCash) {
        const open = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "CashSession" WHERE "storeId" = ${actor.storeId} AND "closedAt" IS NULL FOR SHARE`;
        if (open.length === 0) throw err(409, "CASH_REQUIRED", "Abra o caixa para concluir este pedido pago em dinheiro.");
      }
      const moved = await tx.order.updateMany({
        where: { id: order.id, storeId: actor.storeId, status: order.status, refundLockedAt: null },
        data: { status: to, ...(receivesCash ? { paidAt: this.now() } : {}) },
      });
      if (moved.count !== 1) throw STATE_CHANGED();
      await tx.orderStatusHistory.create({ data: { orderId: order.id, storeId: actor.storeId, status: to, userId: actor.userId, source: "PANEL", kind: "ADVANCE" } });
      // P7: pedido entregue/concluído com pedido de cancelamento ainda em aberto: o pedido de cancelamento fecha sem decisão (CLOSED).
      if (to === "CONCLUIDO") await tx.orderCancelRequest.updateMany({ where: { orderId: order.id, storeId: actor.storeId, status: "PENDING" }, data: { status: "CLOSED", decidedAt: this.now() } });
      // ESTOQUE: aceitar (sair de PENDENTE) dá baixa da ficha técnica na mesma transação.
      if (order.status === "PENDENTE") stockAlerts = (await deductStockForOrder(tx, { id: order.id, storeId: actor.storeId }, this.now()))?.alerts ?? [];
      // iFood: o status volta para lá pela fila (mesma transação: ou muda aqui E avisa o iFood, ou nada muda).
      if (isIfoodOrder(order)) await enqueueIfoodStatus(tx, order, to);
    });
    this.publish(actor.storeId, { type: "order.updated", orderId: order.id });
    // API-41: aviso de WhatsApp ao cliente (fire-and-forget; nunca lança e não atrasa a resposta).
    void notifyOrderStatus({ storeId: actor.storeId, orderId: order.id, status: to }).catch(() => {});
    for (const alert of stockAlerts) this.publish(actor.storeId, { type: "stock.low", ...alert });
    return this.get(actor, order.id);
  }

  // ───────────── Desfazer ─────────────
  // P2 (auditoria de exceções): motivo do desfazer. Dentro do prazo é opcional (o aviso logo depois do toque manda TOQUE_ERRADO);
  // depois do prazo (só o dono chega lá) é obrigatório. Corpo sem zod: confere tipo, limpa o texto e limita, como no cancelamento.
  private validateUndoReason(reason: unknown, required: boolean): { reasonCode: UndoReasonCode; reasonText: string | null } | null {
    if (reason == null) {
      if (required) throw err(400, "UNDO_REASON_REQUIRED", "Escolha o motivo para desfazer.");
      return null;
    }
    const raw = reason as { code?: unknown; text?: unknown };
    const reasonCode = UNDO_REASON_CODES.find((c) => c === raw.code);
    if (!reasonCode || (raw.text != null && typeof raw.text !== "string")) throw err(400, "REASON_INVALID", "Motivo inválido.");
    const text = typeof raw.text === "string" ? sanitizeText(raw.text, { multiline: false }) : "";
    if (charLength(text) > UNDO_REASON_TEXT_MAX) throw err(400, TEXT_TOO_LONG_CODE, textTooLongMessage(UNDO_REASON_TEXT_MAX));
    if (reasonCode === "OUTRO" && !text) throw err(400, "UNDO_REASON_REQUIRED", "Descreva o motivo para desfazer.");
    return { reasonCode, reasonText: reasonCode === "OUTRO" ? text : null };
  }

  async undo(actor: PanelActor, orderId: string, reason?: unknown) {
    const order = await this.db.order.findFirst({
      where: { id: orderId, storeId: actor.storeId },
      include: { payment: true, statusHistory: { orderBy: { seq: "desc" }, take: 2 } },
    });
    if (!order) throw err(404, "ORDER_NOT_FOUND", "Pedido não encontrado.");
    // P10: "Entregue na mesa" volta para Pronto (dono e gerente, 15 min, sempre com motivo). Outro Concluído continua final.
    const delivery = this.deliveryUndo(order, order.statusHistory, actor.role, powerOf(actor));
    if (delivery === "EXPIRED") throw err(409, "DELIVERY_UNDO_EXPIRED", "O prazo para desfazer a entrega (15 min) acabou.");
    if (order.status === "CANCELADO" || (order.status === "CONCLUIDO" && delivery !== "OPEN")) throw err(409, "INVALID_TRANSITION", "Este pedido não pode ser desfeito.");
    if (order.payment?.status === "ESTORNO_PENDENTE") throw err(409, "REFUND_PENDING", "Há um estorno em andamento neste pedido.");

    const [last, prev] = order.statusHistory;
    if (!last || !prev || last.kind !== "ADVANCE" || last.status !== order.status) throw err(409, "NOTHING_TO_UNDO", "Não há ação para desfazer.");
    const late = delivery !== "OPEN" && this.now().getTime() - last.createdAt.getTime() > UNDO_WINDOW_MS;
    if (actor.role !== panelRoleSchema.enum.OWNER && late) {
      throw err(409, "UNDO_WINDOW_EXPIRED", "O prazo para desfazer acabou.");
    }
    const why = this.validateUndoReason(reason, late || delivery === "OPEN");

    await this.runTx(async (tx) => {
      const moved = await tx.order.updateMany({
        where: { id: order.id, storeId: actor.storeId, status: order.status, refundLockedAt: null },
        data: { status: prev.status },
      });
      if (moved.count !== 1) throw STATE_CHANGED();
      await tx.orderStatusHistory.create({
        data: { orderId: order.id, storeId: actor.storeId, status: prev.status, userId: actor.userId, source: "PANEL", kind: "UNDO", reasonCode: why?.reasonCode ?? null, reasonText: why?.reasonText ?? null },
      });
      // ESTOQUE: desfazer o aceite devolve a baixa (o próximo aceite baixa de novo).
      if (prev.status === "PENDENTE") await reverseStockForOrder(tx, { id: order.id, storeId: actor.storeId }, this.now());
      // P1 (auditoria de exceções): o registro entra NA MESMA transação; se não gravar, o desfazer não acontece. Só o código do motivo.
      await tx.auditLog.create({
        data: { storeId: actor.storeId, userId: actor.userId, action: "order.undo", targetType: "Order", targetId: order.id, metadata: { from: order.status, to: prev.status, ...(why ? { reason: why.reasonCode } : {}) } },
      });
    });
    this.publish(actor.storeId, { type: "order.updated", orderId: order.id });
    return this.get(actor, order.id);
  }

  // ───────────── Cancelar ─────────────
  // "Esse cancelamento vai precisar de estorno?" — a rota usa para exigir MFA.
  async needsRefund(storeId: string, orderId: string): Promise<boolean> {
    const order = await this.db.order.findFirst({ where: { id: orderId, storeId }, include: { payment: true } });
    return !!order && holdsMoney(order.payment);
  }

  validateReason(reason: CancelReason | undefined): CancelReason {
    if (!reason?.code) throw err(400, "REASON_REQUIRED", "Informe o motivo do cancelamento.");
    if (!(HUMAN_REASON_CODES as readonly string[]).includes(reason.code)) throw err(400, "REASON_INVALID", "Motivo de cancelamento inválido.");
    // Texto livre do motivo: o corpo não passa por zod, então aqui confere tipo, limpa (controles/invisíveis) e limita.
    if (reason.text != null && typeof reason.text !== "string") throw err(400, "REASON_INVALID", "Motivo de cancelamento inválido.");
    const text = reason.text ? sanitizeText(reason.text, { multiline: true }) : undefined;
    if (text && charLength(text) > CANCEL_REASON_TEXT_MAX) throw err(400, TEXT_TOO_LONG_CODE, textTooLongMessage(CANCEL_REASON_TEXT_MAX));
    if (reason.code === "OUTRO" && !text) throw err(400, "REASON_REQUIRED", "Descreva o motivo do cancelamento.");
    // `customerMessage` enviado pelo painel é IGNORADO de propósito: o cliente só vê a frase fixa do motivo.
    return { code: reason.code, text: text || undefined };
  }

  // API-59 (RN-B3-07 / RN-CX-14): o dinheiro deste pedido (DINHEIRO, `paidAt`) entrou num caixa que JÁ FECHOU? Devolve esse caixa.
  private async closedCashSessionOf(order: Pick<Order, "storeId" | "paymentMethod" | "paidAt" | "type">, db: Pick<Db, "cashSession"> | Tx = this.db) {
    if (order.paymentMethod !== "DINHEIRO" || !order.paidAt || order.type === "MESA") return null;
    return db.cashSession.findFirst({
      where: { storeId: order.storeId, closedAt: { not: null, gte: order.paidAt }, openedAt: { lte: order.paidAt } },
      select: { id: true },
    });
  }

  async cancelByPanel(actor: PanelActor, orderId: string, reason: CancelReason | undefined, acknowledgeClosedCash = false, stockWasted = false) {
    const valid = this.validateReason(reason);
    const order = await this.load(actor.storeId, orderId);
    if (FINAL_STATUSES.includes(order.status)) throw err(409, "INVALID_TRANSITION", "Este pedido já foi finalizado ou cancelado.");
    if (order.payment?.status === "ESTORNO_PENDENTE") throw err(409, "REFUND_PENDING", "Há um estorno em andamento neste pedido.");
    // iFood: quem cancela é o iFood. Pedimos lá (fila) e o pedido só vira CANCELADO aqui quando o evento CANCELLED chegar.
    if (isIfoodOrder(order)) {
      if (!canCancel(order, actor.role, powerOf(actor))) throw err(403, "FORBIDDEN_ROLE", "Só o dono da loja pode cancelar este pedido.");
      await enqueueIfoodCancel(this.db, order, valid.code);
      this.audit.log({ storeId: actor.storeId, userId: actor.userId, action: "ifood.cancel_requested", targetType: "Order", targetId: order.id, metadata: { reason: valid.code } });
      return { order: await this.get(actor, orderId), refund: "NONE" as RefundOutcome, ifoodCancelRequested: true };
    }
    if (await this.closedCashSessionOf(order)) {
      if (actor.role !== panelRoleSchema.enum.OWNER) throw err(403, "CASH_CLOSED_OWNER_ONLY", "Esse pedido é de um caixa já fechado. Só o dono pode cancelar.");
      if (!acknowledgeClosedCash) throw err(409, "CASH_CLOSED_ACK_REQUIRED", "Confirme que entende que isso afeta o caixa já fechado.");
      return this.cancelClosedCashOrder(actor, order, valid, stockWasted);
    }
    if (!canCancel(order, actor.role, powerOf(actor))) throw err(403, "FORBIDDEN_ROLE", "Só o dono ou o gerente pode cancelar este pedido agora. Peça o cancelamento.");
    const refund = await this.cancelOrder(order, { source: "PANEL", userId: actor.userId, actor: actor.role, reason: valid, ...(stockWasted ? { stockWasted: true } : {}) });
    return { order: await this.get(actor, orderId), refund };
  }

  // Cancela pedido de caixa JÁ FECHADO: cria a DEVOLUCAO no caixa ATUAL (o fechado não muda: RN-B3-07). Sem caixa aberto => 409 CASH_REQUIRED.
  // Uma transação: loja -> pedido -> caixa aberto. `Order.cashRefundMovementId` é único (idempotência). Auditoria na mesma transação.
  private async cancelClosedCashOrder(actor: PanelActor, order: OrderWithPayment, reason: CancelReason, stockWasted = false) {
    const origin: CancelOrigin = { source: "PANEL", userId: actor.userId, actor: panelRoleSchema.enum.OWNER, reason, ...(stockWasted ? { stockWasted: true } : {}) };
    const sink = { noticeQueued: false };
    const result = await this.runTx(async (tx) => {
      await lockPrintMode(tx, actor.storeId);
      const rows = await tx.$queryRaw<{ status: OrderStatus; cashRefundMovementId: string | null }[]>`SELECT "status", "cashRefundMovementId" FROM "Order" WHERE "id" = ${order.id} AND "storeId" = ${actor.storeId} FOR UPDATE`;
      const locked = rows[0];
      if (!locked) throw err(404, "ORDER_NOT_FOUND", "Pedido não encontrado.");
      if (locked.cashRefundMovementId) return false; // já cancelado e devolvido: inofensivo
      if ((FINAL_STATUSES as readonly string[]).includes(locked.status)) throw err(409, "INVALID_TRANSITION", "Este pedido já foi finalizado ou cancelado.");
      const open = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "CashSession" WHERE "storeId" = ${actor.storeId} AND "closedAt" IS NULL ORDER BY "openedAt" DESC LIMIT 1 FOR UPDATE`;
      if (!open[0]) throw err(409, "CASH_REQUIRED", "Abra o caixa para registrar a devolução.");
      if (!(await this.applyCancel(tx, order, origin, { expected: locked.status, noMoney: true, sink }))) throw STATE_CHANGED();
      const movement = await tx.cashMovement.create({
        data: { cashSessionId: open[0].id, storeId: actor.storeId, type: "DEVOLUCAO", amountCents: order.totalCents, reason: "DEVOLUCAO_CLIENTE", createdByUserId: actor.userId, createdByRole: panelRoleSchema.enum.OWNER },
      });
      await tx.order.update({ where: { id: order.id }, data: { cashRefundMovementId: movement.id } });
      await tx.auditLog.create({
        data: { storeId: actor.storeId, userId: actor.userId, action: "order.cancel_closed_cash", targetType: "Order", targetId: order.id, metadata: { reason: reason.code, amountCents: order.totalCents } },
      });
      return true;
    });
    if (result) await this.afterCancelCommitted(order, origin, sink.noticeQueued);
    return { order: await this.get(actor, order.id), refund: "NONE" as RefundOutcome };
  }

  // Cliente (cardápio público): só PENDENTE; vence quem chegar primeiro (RN-B3-03).
  async cancelByCustomer(storeId: string, orderId: string): Promise<{ status: OrderStatus; refund: RefundOutcome }> {
    const order = await this.load(storeId, orderId);
    if (order.status === "CANCELADO") return { status: "CANCELADO", refund: this.refundState(order.payment) };
    if (!canCancel(order, "CUSTOMER")) throw err(409, "ORDER_ALREADY_ACCEPTED", "A loja já aceitou o pedido. Fale com ela.");
    const refund = await this.cancelOrder(order, {
      source: "CUSTOMER",
      userId: null,
      actor: "CUSTOMER",
      reason: { code: "CLIENTE_DESISTIU" },
    });
    return { status: "CANCELADO", refund };
  }

  // Sistema (webhook, expiração): pagamento não aprovado, ou aprovado depois do cancelamento.
  async cancelBySystem(storeId: string, orderId: string, code: (typeof SYSTEM_REASON_CODES)[number], source: "SYSTEM" | "WEBHOOK" = "SYSTEM"): Promise<RefundOutcome> {
    const order = await this.load(storeId, orderId);
    if (FINAL_STATUSES.includes(order.status)) return "NONE";
    return this.cancelOrder(order, {
      source,
      userId: null,
      actor: "SYSTEM",
      reason: { code },
    });
  }

  // Expiração do PIX (job payment.expire): cancela pelo SISTEMA só se o pagamento ainda NÃO foi aprovado; pago dentro do prazo nunca perde o pedido.
  async cancelExpiredPix(storeId: string, orderId: string): Promise<RefundOutcome> {
    const order = await this.load(storeId, orderId);
    if (FINAL_STATUSES.includes(order.status)) return "NONE";
    return this.cancelOrder(order, { source: "SYSTEM", userId: null, actor: "SYSTEM", reason: { code: "PAGAMENTO_NAO_APROVADO" }, skipIfPaid: true });
  }

  private refundState(payment: Payment | null): RefundOutcome {
    if (payment?.status === "REEMBOLSADO") return "DONE";
    if (payment?.status === "ESTORNO_PENDENTE") return "PENDING";
    return "NONE";
  }

  private async cancelOrder(order: OrderWithPayment, origin: CancelOrigin): Promise<RefundOutcome> {
    // API-24 (RN-MB-05, CA-MB-12): pedido de mesa já recebido não se cancela; a correção é o estorno do recebimento (P2).
    if (order.receiptId) throw err(409, "ORDER_ALREADY_RECEIVED", "Este pedido já foi recebido na mesa e não pode ser cancelado.");
    if (holdsMoney(order.payment)) return origin.skipIfPaid ? "NONE" : this.refundSaga(order, origin);

    const sink = { noticeQueued: false };
    const completed = await this.runTx(async (tx) => {
      await lockPrintMode(tx, order.storeId); // ANTES de qualquer linha de pedido (ordem única de travas: loja → pedido → pagamento)
      const done = await this.applyCancel(tx, order, origin, { expected: order.status, noMoney: true, sink });
      if (done) await this.recordPaidReturn(tx, order, origin);
      return done;
    });
    if (!completed) {
      // Perdeu a corrida: ou o pagamento foi aprovado agora (vira saga) ou o status mudou (outro chegou antes).
      const fresh = await this.load(order.storeId, order.id);
      if (fresh.status === "CANCELADO") return this.refundState(fresh.payment);
      if (holdsMoney(fresh.payment) && origin.skipIfPaid) return "NONE"; // a decisão foi tomada no banco (UPDATE condicional), não numa leitura
      if (holdsMoney(fresh.payment) && canCancel(fresh, origin.actor)) return this.refundSaga(fresh, origin);
      if (origin.actor === "CUSTOMER") throw err(409, "ORDER_ALREADY_ACCEPTED", "A loja já aceitou o pedido. Fale com ela.");
      throw STATE_CHANGED();
    }
    await this.afterCancelCommitted(order, origin, sink.noticeQueued);

    // Cobrança que nunca chegou a existir no provedor (falha ao criar o PIX): só fechar o registro local.
    if (order.payment?.status === "PENDENTE" && !order.payment.providerPaymentId) {
      await this.db.payment.updateMany({ where: { id: order.payment.id, status: "PENDENTE", providerPaymentId: null }, data: { status: "CANCELADO" } });
    }
    // Fora da transação: cobrança aberta no MP (melhor esforço; o pedido já está cancelado — RN-B3-02).
    if (order.payment?.status === "PENDENTE" && order.payment.providerPaymentId) {
      try {
        await (await gatewayOfPayment(order.payment, order.storeId)).cancelPayment(order.payment.providerPaymentId);
        await this.db.payment.updateMany({ where: { id: order.payment.id, status: "PENDENTE" }, data: { status: "CANCELADO" } });
      } catch {
        await this.db.payment.updateMany({ where: { id: order.payment.id }, data: { lastRawStatus: "cancel_failed" } });
      }
    }
    return "NONE";
  }

  // P16 (E16): pedido pago à mão e cancelado. Dinheiro recebido no caixa ABERTO vira DEVOLUCAO nesse caixa (a trava do caixa vem
  // depois da do pedido, como no cancelamento de caixa fechado); cartão, Pix pela chave e vale ficam como "devolver ao cliente".
  // Na MESMA transação do cancelamento: ou cancela com o registro, ou nada muda. Regra em lib/paidReturn.ts.
  private async recordPaidReturn(tx: Tx, order: OrderWithPayment, origin: CancelOrigin) {
    const due = paidReturnOf({ ...order, status: "CANCELADO", cashRefundMovementId: null });
    if (!due) return;
    let inCash = false;
    if (due.method === "DINHEIRO") {
      const open = await tx.$queryRaw<{ id: string; openedAt: Date }[]>`SELECT "id", "openedAt" FROM "CashSession" WHERE "storeId" = ${order.storeId} AND "closedAt" IS NULL ORDER BY "openedAt" DESC LIMIT 1 FOR UPDATE`;
      // Recebido antes deste caixa abrir (sem caixa naquela hora): o dinheiro não está nesta gaveta; fica como "devolver ao cliente".
      if (open[0] && open[0].openedAt.getTime() <= order.paidAt!.getTime()) {
        const role = origin.actor === "CUSTOMER" || origin.actor === "SYSTEM" ? null : origin.actor;
        const movement = await tx.cashMovement.create({
          data: { cashSessionId: open[0].id, storeId: order.storeId, type: "DEVOLUCAO", amountCents: due.amountCents, reason: "DEVOLUCAO_CLIENTE", createdByUserId: origin.userId, createdByRole: role },
        });
        await tx.order.update({ where: { id: order.id }, data: { cashRefundMovementId: movement.id } });
        inCash = true;
      }
    }
    await tx.auditLog.create({
      data: { storeId: order.storeId, userId: origin.userId, action: "order.paid_return", targetType: "Order", targetId: order.id, metadata: { method: due.method, amountCents: due.amountCents, inCash, reason: origin.reason.code } },
    });
  }

  // UPDATE condicional + histórico + devolução do cupom + libera entregador (ADR-0007 §5.1).
  // Retorna false se outro agente mudou o pedido antes.
  private async applyCancel(
    tx: Tx,
    order: Pick<Order, "id" | "storeId" | "couponId">,
    origin: CancelOrigin,
    // `sink.noticeQueued` avisa quem chamou que um aviso de cancelamento foi criado (publicar print.available DEPOIS do commit).
    opts: { expected: OrderStatus | "ANY_ACTIVE"; noMoney?: boolean; sink?: { noticeQueued: boolean } },
  ): Promise<boolean> {
    const now = this.now();
    // ENTREGADORES: o cancelamento tira o entregador do pedido; antes, guarda no histórico dele quem estava com a entrega.
    const assigned = await tx.order.findUnique({ where: { id: order.id }, select: { delivererId: true, code: true } });
    const moved = await tx.order.updateMany({
      where: {
        id: order.id,
        storeId: order.storeId,
        receiptId: null, // recebido na mesa entre a leitura e a gravação: não cancela (API-24)
        status: opts.expected === "ANY_ACTIVE" ? { notIn: [...FINAL_STATUSES] } : opts.expected,
        ...(opts.noMoney ? { refundLockedAt: null, NOT: { payment: { is: { status: { in: ["APROVADO", "ESTORNO_PENDENTE"] } } } } } : {}),
      },
      data: { status: "CANCELADO", canceledAt: now, delivererId: null },
    });
    if (moved.count !== 1) return false;
    if (assigned?.delivererId) await logDelivererEvent(tx, { storeId: order.storeId, delivererId: assigned.delivererId, orderId: order.id, type: "ORDER_CANCELED", data: { code: assigned.code }, userId: origin.userId ?? null });
    // ESTOQUE: pedido aceito e cancelado devolve os insumos. Se a loja disse que JÁ FOI PREPARADO, a venda é estornada mas os
    // insumos saem de novo como desperdício (PEDIDO_CANCELADO): o saldo não infla e o custo aparece nas perdas.
    await reverseStockForOrder(tx, { id: order.id, storeId: order.storeId }, now, origin.stockWasted ? { userId: origin.userId } : undefined);
    await tx.orderStatusHistory.create({
      data: {
        orderId: order.id,
        storeId: order.storeId,
        status: "CANCELADO",
        userId: origin.userId,
        source: origin.source,
        kind: "CANCEL",
        reasonCode: origin.reason.code,
        reasonText: origin.reason.text,
        customerMessage: customerMessageFor(origin.reason.code, messageActorFor(origin.source)),
      },
    });
    // P7: o pedido de cancelamento em aberto se resolve junto. Cancelado por alguém da equipe = APROVADO por essa pessoa; pelo cliente
    // ou pelo sistema = CLOSED (ninguém decidiu).
    const byPanel = origin.source === "PANEL" && !!origin.userId;
    const approved = await tx.orderCancelRequest.updateMany({
      where: { orderId: order.id, storeId: order.storeId, status: "PENDING" },
      data: byPanel ? { status: "APPROVED", decidedById: origin.userId, decidedAt: now } : { status: "CLOSED", decidedAt: now },
    });
    // P1 (auditoria de exceções): o registro do cancelamento entra NA MESMA transação (antes era gravado depois, "se der"). Só códigos:
    // a nota do "Outro" fica no histórico do pedido, nunca na auditoria (ADR-0014). `stockWasted` = a loja disse que já tinha preparado.
    await tx.auditLog.create({
      data: {
        storeId: order.storeId,
        userId: origin.userId,
        action: "order.cancel",
        targetType: "Order",
        targetId: order.id,
        metadata: { source: origin.source, reason: origin.reason.code, ...(origin.stockWasted ? { stockWasted: true } : {}), ...(byPanel && approved.count > 0 ? { approvedRequest: true } : {}) },
      },
    });
    // Tíquete que ainda não começou a imprimir não deve sair: a cozinha não recebe pedido cancelado.
    await cancelPendingTickets(tx, { id: order.id, storeId: order.storeId });
    // Se algum tíquete já saiu (ou está saindo), a cozinha precisa do AVISO de cancelamento: criado NA MESMA transação,
    // de modo que ou o pedido cancela COM o aviso ou nada muda (antes ele era criado depois do commit com erro engolido:
    // pedido cancelado, papel na cozinha e nenhum aviso — achado C1 do Deming).
    if (await enqueueCancelNoticeIfPrinted(tx, { id: order.id, storeId: order.storeId }) && opts.sink) opts.sink.noticeQueued = true;
    if (order.couponId) {
      const released = await tx.order.updateMany({ where: { id: order.id, couponReleasedAt: null }, data: { couponReleasedAt: now } });
      if (released.count === 1) {
        await tx.coupon.updateMany({ where: { id: order.couponId, usedCount: { gt: 0 } }, data: { usedCount: { decrement: 1 } } });
      }
    }
    return true;
  }

  private async afterCancelCommitted(order: Pick<Order, "id" | "storeId" | "printedAt">, origin: CancelOrigin, noticeQueued = false) {
    this.publish(order.storeId, { type: "order.updated", orderId: order.id });
    if (noticeQueued) this.publish(order.storeId, { type: "print.available" }); // o aviso já está gravado (mesma transação)
    if (order.printedAt) this.publish(order.storeId, { type: "order.cancel_notice", orderId: order.id });
    // API-41: aviso de WhatsApp do cancelamento (fire-and-forget; nunca lança).
    void notifyOrderCanceled({ storeId: order.storeId, orderId: order.id, reasonCode: origin.reason.code, source: origin.source }).catch(() => {});
    // A auditoria do cancelamento já foi gravada na transação (applyCancel).
  }

  // ───────────── Pedido de cancelamento (P7 da auditoria de exceções, fase 2) ─────────────
  // Quem não pode cancelar agora PEDE, com o mesmo motivo do cancelamento. A cozinha responde se já preparou; o dono ou o gerente (D1)
  // aprova cancelando pelo fluxo normal (applyCancel marca APPROVED na mesma transação) ou recusa com motivo. O cliente do QR não pede
  // (D5): não há rota pública. Cada passo grava a auditoria na mesma transação; o texto livre fica na tabela, nunca na auditoria.
  async requestCancel(actor: PanelActor, orderId: string, reason: CancelReason | undefined) {
    const valid = this.validateReason(reason);
    const order = await this.load(actor.storeId, orderId);
    const facts = await this.factsOf(actor.storeId, order);
    const machine = { ...order, cashClosed: facts.cashClosed };
    if (!canRequestCancel(machine, actor.role, powerOf(actor))) {
      const direct = actor.role === panelRoleSchema.enum.OWNER || (!facts.cashClosed && canCancel(order, actor.role, powerOf(actor)));
      if (direct && !FINAL_STATUSES.includes(order.status)) throw err(409, "CANCEL_REQUEST_NOT_NEEDED", "Você pode cancelar este pedido direto, sem pedir.");
      throw err(409, "CANCEL_REQUEST_NOT_ALLOWED", "Este pedido não aceita pedido de cancelamento.");
    }
    try {
      await this.runTx(async (tx) => {
        // Trava a linha do pedido: um cancelamento ou conclusão ao mesmo tempo espera, e o que chegar depois vê o estado novo.
        const rows = await tx.$queryRaw<{ status: OrderStatus; receiptId: string | null }[]>`SELECT "status", "receiptId" FROM "Order" WHERE "id" = ${order.id} AND "storeId" = ${actor.storeId} FOR UPDATE`;
        const locked = rows[0];
        if (!locked || FINAL_STATUSES.includes(locked.status) || locked.receiptId) throw err(409, "CANCEL_REQUEST_NOT_ALLOWED", "Este pedido não aceita pedido de cancelamento.");
        await tx.orderCancelRequest.create({
          data: { storeId: actor.storeId, orderId: order.id, requestedById: actor.userId, reasonCode: valid.code, reasonText: valid.text ?? null },
        });
        await tx.auditLog.create({
          data: { storeId: actor.storeId, userId: actor.userId, action: "order.cancel_request", targetType: "Order", targetId: order.id, metadata: { reason: valid.code, status: locked.status } },
        });
      });
    } catch (error) {
      if ((error as { code?: string })?.code === "P2002") throw err(409, "CANCEL_REQUEST_EXISTS", "Já pediram o cancelamento deste pedido. Aguarde a decisão do dono ou do gerente.");
      throw error;
    }
    this.publish(actor.storeId, { type: "order.updated", orderId: order.id });
    return this.get(actor, order.id);
  }

  // A cozinha (ou quem estiver vendo o pedido) diz se já preparou: o dono decide sabendo se o insumo vira desperdício (D6). Pode corrigir.
  async answerCancelRequest(actor: PanelActor, orderId: string, answer: unknown) {
    const value = CANCEL_REQUEST_KITCHEN_ANSWERS.find((a) => a === answer);
    if (!value) throw err(400, "VALIDATION_ERROR", "Resposta inválida.");
    const done = await this.runTx(async (tx) => {
      const updated = await tx.orderCancelRequest.updateMany({
        where: { orderId, storeId: actor.storeId, status: "PENDING" },
        data: { kitchenAnswer: value, kitchenAnsweredById: actor.userId, kitchenAnsweredAt: this.now() },
      });
      if (updated.count === 0) return false;
      await tx.auditLog.create({ data: { storeId: actor.storeId, userId: actor.userId, action: "order.cancel_request_kitchen", targetType: "Order", targetId: orderId, metadata: { answer: value } } });
      return true;
    });
    if (!done) throw err(409, "CANCEL_REQUEST_NOT_FOUND", "Não há pedido de cancelamento em aberto neste pedido.");
    this.publish(actor.storeId, { type: "order.updated", orderId });
    return this.get(actor, orderId);
  }

  // Recusar: só o dono ou o gerente, com motivo (vai para a linha do tempo; a auditoria guarda só que houve recusa).
  async rejectCancelRequest(actor: PanelActor, orderId: string, text: unknown) {
    if (!canDecideCancelRequest(actor.role, powerOf(actor))) throw err(403, "FORBIDDEN_ROLE", "Só o dono ou o gerente decide o pedido de cancelamento.");
    if (text != null && typeof text !== "string") throw err(400, "VALIDATION_ERROR", "Motivo inválido.");
    const why = typeof text === "string" ? sanitizeText(text, { multiline: false }) : "";
    if (!why) throw err(400, "CANCEL_REQUEST_REJECT_REASON_REQUIRED", "Escreva o motivo da recusa.");
    if (charLength(why) > CANCEL_REQUEST_REJECT_TEXT_MAX) throw err(400, TEXT_TOO_LONG_CODE, textTooLongMessage(CANCEL_REQUEST_REJECT_TEXT_MAX));
    const done = await this.runTx(async (tx) => {
      const updated = await tx.orderCancelRequest.updateMany({
        where: { orderId, storeId: actor.storeId, status: "PENDING" },
        data: { status: "REJECTED", decidedById: actor.userId, decidedAt: this.now(), decisionText: why },
      });
      if (updated.count === 0) return false;
      await tx.auditLog.create({ data: { storeId: actor.storeId, userId: actor.userId, action: "order.cancel_request_reject", targetType: "Order", targetId: orderId, metadata: {} } });
      return true;
    });
    if (!done) throw err(409, "CANCEL_REQUEST_NOT_FOUND", "Não há pedido de cancelamento em aberto neste pedido.");
    this.publish(actor.storeId, { type: "order.updated", orderId });
    return this.get(actor, orderId);
  }

  // ───────────── Itens de um pedido já feito (P6 da auditoria de exceções, fase 2; decisão D6) ─────────────
  // Regras e passos em orders.items.ts. Motivo do cancelamento do item: a mesma lista e a mesma validação do cancelamento do pedido.
  async cancelItem(actor: PanelActor, orderId: string, itemId: string, body: { reason?: CancelReason; stockWasted?: unknown } | null | undefined) {
    const reason = this.validateReason(body?.reason);
    await cancelOrderItem(this.db, this.publish, this.now, { storeId: actor.storeId, userId: actor.userId, role: actor.role, power: powerOf(actor) }, orderId, itemId, {
      reason,
      stockWasted: body?.stockWasted === true,
    });
    return this.get(actor, orderId);
  }

  async addItems(actor: PanelActor, orderId: string, lines: OrderLine[], soldOutConfirmed: string[] = []) {
    await addOrderItems(this.db, this.publish, this.now, { storeId: actor.storeId, userId: actor.userId, role: actor.role, power: powerOf(actor) }, orderId, lines, soldOutConfirmed);
    return this.get(actor, orderId);
  }

  // ───────────── Refazer prato de mesa (P10 da auditoria de exceções, fase 2) ─────────────
  // Regras e passos em orders.remake.ts. Quem: o dono e o gerente. Devolve o pedido como fica e o resumo (o que a cozinha recebeu).
  async remake(actor: PanelActor, orderId: string, input: RemakeInput) {
    if (actor.role !== panelRoleSchema.enum.OWNER && !powerOf(actor).manager) throw err(403, "REMAKE_FORBIDDEN", "Só o dono ou o gerente manda refazer.");
    const text = input.reason.code === "OUTRO" ? (input.reason.text ?? "").trim() : "";
    if (input.reason.code === "OUTRO" && !text) throw err(400, "REMAKE_TEXT_REQUIRED", "Escreva o motivo de refazer.");
    const remake = await remakeOrder(this.db, this.publish, this.now, { storeId: actor.storeId, userId: actor.userId }, orderId, {
      ...input,
      reason: { ...input.reason, text: text || undefined }, // texto livre só em OUTRO
    });
    return { order: await this.detail(actor, orderId), remake }; // o detalhe: a tela do pedido mostra o histórico novo
  }

  // ───────────── Mudar o pedido de mesa (P9 da auditoria de exceções, fase 2) ─────────────
  // Regras e passos em orders.tableMove.ts. Devolve o pedido como fica e o resumo da troca (a tela diz se a cozinha recebeu o tíquete).
  async moveTable(actor: PanelActor, orderId: string, input: TableMoveInput) {
    const text = input.reason.code === "OUTRO" ? (input.reason.text ?? "").trim() : "";
    if (input.reason.code === "OUTRO" && !text) throw err(400, "TABLE_MOVE_TEXT_REQUIRED", "Escreva o motivo da troca de mesa.");
    const move = await moveOrderTable(this.db, this.publish, this.now, { storeId: actor.storeId, userId: actor.userId }, orderId, {
      tableId: input.tableId,
      reason: { ...input.reason, text: text || undefined }, // texto livre só em OUTRO
    });
    return { order: await this.get(actor, orderId), move: { from: move.from, to: move.to, kitchenTicket: move.kitchenTicket, kitchenNotice: move.kitchenNotice } };
  }

  // ───────────── Saga de estorno (ADR-0007 §5.2) ─────────────
  private async refundSaga(order: OrderWithPayment, origin: CancelOrigin): Promise<RefundOutcome> {
    const payment = order.payment;
    if (!payment || !payment.providerPaymentId) throw err(409, "INVALID_TRANSITION", "Pagamento sem identificador no provedor; não é possível estornar.");

    // Tx 1: trava o PEDIDO (na própria linha) + APROVADO → ESTORNO_PENDENTE, na mesma transação.
    // O guard vale para TODOS os atores (C5): se o pedido já é final, nada é tocado (409). Cliente: só PENDENTE.
    // O pagamento tardio de pedido já CANCELADO não passa por aqui: tem a sua própria Tx 1 (`refundAfterCancel`).
    const context = JSON.parse(JSON.stringify(origin)) as Prisma.InputJsonValue;
    await this.runTx(async (tx) => {
      const guard = await tx.order.updateMany({
        where: {
          id: order.id,
          storeId: order.storeId,
          ...(origin.actor === "CUSTOMER" ? { status: "PENDENTE" } : { status: { notIn: [...FINAL_STATUSES] } }),
        },
        data: { refundLockedAt: this.now() },
      });
      if (guard.count !== 1) {
        if (origin.actor === "CUSTOMER") throw err(409, "ORDER_ALREADY_ACCEPTED", "A loja já aceitou o pedido. Fale com ela.");
        throw err(409, "INVALID_TRANSITION", "Este pedido já foi finalizado ou cancelado.");
      }
      const flipped = await tx.payment.updateMany({
        where: { id: payment.id, status: "APROVADO" },
        data: { status: "ESTORNO_PENDENTE", refundRequestedAt: this.now(), refundContext: context },
      });
      if (flipped.count !== 1) {
        // Já estava em ESTORNO_PENDENTE (nova tentativa): só atualiza o contexto.
        const again = await tx.payment.updateMany({ where: { id: payment.id, status: "ESTORNO_PENDENTE" }, data: { refundContext: context } });
        if (again.count !== 1) throw STATE_CHANGED();
      }
    });
    return this.attemptRefund(payment.id);
  }

  // Tenta (ou retenta) o estorno no MP e, se der certo, conclui o cancelamento. Idempotente.
  async attemptRefund(paymentId: string): Promise<RefundOutcome> {
    const payment = await this.db.payment.findUnique({ where: { id: paymentId }, include: { order: true } });
    if (!payment) return "NONE";
    if (payment.status !== "ESTORNO_PENDENTE" || !payment.providerPaymentId) return payment.status === "REEMBOLSADO" ? "DONE" : "NONE";
    if (payment.refundAbandonedAt) return "NONE"; // API-61: o dono encerrou o estorno; nada de chamar o provedor de novo
    const order = payment.order;
    const origin = payment.refundContext as unknown as CancelOrigin | null;
    if (!origin) throw err(409, "NOT_REFUND_PENDING", "Estorno sem contexto de cancelamento.");

    if (!origin.providerRefundedAt) {
      if (!(await this.providerRefund(payment, order.storeId, payment.providerPaymentId))) {
        await this.noteRefundFailure(payment.id, order, origin, "Não foi possível estornar no Mercado Pago. Tentaremos novamente.");
        this.publish(order.storeId, { type: "payment.refund_pending", orderId: order.id });
        return "PENDING";
      }
      // O dinheiro JÁ voltou: anota antes da Tx 2. Se a anotação falhar, a retentativa chama o provedor de novo com a MESMA
      // chave de idempotência (devolve o mesmo resultado, não estorna duas vezes).
      origin.providerRefundedAt = this.now().toISOString();
      await this.db.payment
        .updateMany({ where: { id: payment.id, status: "ESTORNO_PENDENTE" }, data: { refundContext: JSON.parse(JSON.stringify(origin)) as Prisma.InputJsonValue } })
        .catch((error) => console.error("[estorno] não consegui anotar que o provedor já devolveu:", error));
    }

    // Tx 2: ESTORNO_PENDENTE → REEMBOLSADO + cancelar o pedido (qualquer estado ativo: o dinheiro já voltou).
    // Só quem vence a troca de estado do pagamento conclui (e emite os efeitos): chamadas simultâneas
    // (retry manual + job) terminam todas em "DONE", mas os efeitos rodam uma única vez.
    // Se o pedido NÃO pôde ser cancelado e não está cancelado (ex.: já concluído), o dinheiro voltou mesmo assim:
    // fica marcado para conciliação manual, com alerta — nunca REEMBOLSADO em silêncio.
    const sink = { noticeQueued: false };
    let concluded: { orderCancelled: boolean; reconcile: boolean } | null;
    try {
      concluded = await this.runTx(async (tx) => {
      // Ordem de locks ÚNICA no sistema: loja (modo de impressão) → Pedido → Pagamento (a Tx 1 da saga também começa pelo pedido).
      // Travar o pagamento primeiro aqui criava a ordem inversa e permitia deadlock quando duas tentativas se sobrepõem; e o lock da
      // loja vem ANTES do pedido porque a troca de modo o segura exclusivo e atualiza pedidos/jobs (ciclo ⇒ 40P01).
      await lockPrintMode(tx, order.storeId);
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${order.id} FOR UPDATE`;
      const flipped = await tx.payment.updateMany({
        where: { id: payment.id, status: "ESTORNO_PENDENTE" },
        data: { status: "REEMBOLSADO", refundLastError: null },
      });
      if (flipped.count !== 1) return null;
      const orderCancelled = await this.applyCancel(tx, order, origin, { expected: "ANY_ACTIVE", sink });
      let reconcile = false;
      if (!orderCancelled) {
        const current = await tx.order.findUniqueOrThrow({ where: { id: order.id }, select: { status: true } });
        if (current.status !== "CANCELADO") {
          reconcile = true;
          await tx.payment.update({
            where: { id: payment.id },
            data: { reconcileNote: `Estorno feito, mas o pedido já estava ${current.status}. Conferir com o cliente.` },
          });
        }
      }
      // Estorno concluído: a trava (`refundLockedAt` = estorno EM CURSO) sai junto, na linha do pedido já travada acima. Só com o pedido
      // CANCELADO: na conciliação ela FICA, porque sem ela um pedido com o dinheiro devolvido poderia voltar a andar (desfazer a entrega
      // da mesa, avançar, refazer). Quem precisa saber se há estorno em curso nesse caso olha o pagamento (ver `blockers` da privacidade).
      if (!reconcile) await tx.order.update({ where: { id: order.id }, data: { refundLockedAt: null } });
      return { orderCancelled, reconcile };
      });
    } catch (error) {
      // O dinheiro JÁ voltou no provedor mas a conclusão (cancelar o pedido, aviso de cancelamento...) falhou e foi desfeita
      // por inteiro: o pagamento continua ESTORNO_PENDENTE e o pedido intacto. NUNCA 500 mudo: fica pendente e visível, e o
      // "Tentar estorno" (ou o job de conciliação) refaz SÓ a Tx 2.
      console.error("[estorno] provedor devolveu, mas a conclusão do cancelamento falhou:", error);
      await this.noteRefundFailure(payment.id, order, origin, "O estorno foi feito, mas falta concluir o cancelamento. Tentaremos novamente.");
      this.publish(order.storeId, { type: "payment.refund_pending", orderId: order.id });
      return "PENDING";
    }
    if (concluded) {
      if (concluded.orderCancelled) await this.afterCancelCommitted(order, origin, sink.noticeQueued);
      this.publish(order.storeId, { type: "payment.refund_done", orderId: order.id });
      if (concluded.reconcile) {
        this.publish(order.storeId, { type: "payment.reconcile_needed", orderId: order.id });
        this.audit.log({ storeId: order.storeId, userId: origin.userId, action: "order.refund_reconcile", targetType: "Order", targetId: order.id });
      }
      this.audit.log({ storeId: order.storeId, userId: origin.userId, action: "order.refund", targetType: "Order", targetId: order.id });
    }
    return "DONE";
  }

  // Pede o estorno ao provedor com chave idempotente. Se der erro, consulta o pagamento: "refunded" no
  // provedor significa que o dinheiro JÁ voltou (queda entre o aceite e a nossa gravação) ⇒ sucesso.
  // Conta a tentativa que falhou e grava o texto curto (fixo, sem dado sensível). O UPDATE devolve o valor EXATO do contador,
  // então só UMA tentativa vê "cruzou o teto" (duas simultâneas recebem valores diferentes): o alerta sai uma vez.
  private async noteRefundFailure(paymentId: string, order: { id: string; storeId: string }, origin: CancelOrigin, message: string) {
    const rows = await this.db.$queryRaw<{ refundAttempts: number }[]>`
      UPDATE "Payment" SET "refundAttempts" = "refundAttempts" + 1, "refundLastError" = ${message}
       WHERE "id" = ${paymentId} AND "status" = 'ESTORNO_PENDENTE'
   RETURNING "refundAttempts"`;
    if (rows[0]?.refundAttempts === MAX_REFUND_AUTO_ATTEMPTS) {
      // Atenção (parecer do Deming): o alerta de auditoria NÃO é estrito (`audit.log` sem await). Se a gravação falhar, só o
      // `console.error` abaixo (e o do próprio audit) fica; o contador já passou do teto, então o alerta não é reemitido.
      console.error(`[estorno] pagamento ${paymentId} atingiu ${MAX_REFUND_AUTO_ATTEMPTS} tentativas sem concluir: precisa de atenção`);
      this.audit.log({
        storeId: order.storeId,
        userId: origin.userId,
        action: "order.refund_stuck",
        targetType: "Order",
        targetId: order.id,
        metadata: { attempts: MAX_REFUND_AUTO_ATTEMPTS },
      });
      this.publish(order.storeId, { type: "payment.refund_stuck", orderId: order.id }); // API-69: o painel mostra o selo na hora (sem valor)
    }
  }

  private async providerRefund(payment: { id: string; paymentAccountId: string | null }, storeId: string, providerPaymentId: string): Promise<boolean> {
    const paymentId = payment.id;
    try {
      const gateway = await gatewayOfPayment(payment, storeId);
      await gateway.refundPayment(providerPaymentId, `refund-${paymentId}`);
      return true;
    } catch (refundError) {
      console.error(`[estorno] provedor recusou o estorno do pagamento ${paymentId}: ${providerErrorCode(refundError)}`);
      try {
        return (await (await gatewayOfPayment(payment, storeId)).getPayment(providerPaymentId)).status === "refunded";
      } catch (lookupError) {
        console.error(`[estorno] não consegui consultar o pagamento ${paymentId} no provedor: ${providerErrorCode(lookupError)}`);
        return false;
      }
    }
  }

  // Pagamento aprovado DEPOIS de o pedido ter sido cancelado (RN-B3-04): estorno automático, sem anunciar
  // o pedido e sem reabri-lo. Devolve `true` só para quem COMEÇOU o estorno (é quem avisa o cliente).
  // Várias entregas do mesmo webhook chegam aqui juntas, todas tendo lido APROVADO: quem decide é o UPDATE condicional. Quem perde
  // a troca sai sem falar com o provedor (não é "nova tentativa": o vencedor está com o estorno em andamento). Se o vencedor cair
  // no meio, o pagamento fica ESTORNO_PENDENTE e quem retoma é o job `refund.retry` ou o "Tentar estorno" do dono.
  async refundAfterCancel(paymentId: string): Promise<boolean> {
    const payment = await this.db.payment.findUnique({ where: { id: paymentId }, select: { orderId: true, status: true, providerPaymentId: true } });
    if (!payment || payment.status !== "APROVADO") return false;
    if (!payment.providerPaymentId) throw err(409, "INVALID_TRANSITION", "Pagamento sem identificador no provedor; não é possível estornar.");
    const origin: CancelOrigin = {
      source: "WEBHOOK",
      userId: null,
      actor: "SYSTEM",
      reason: { code: "PAGAMENTO_APOS_CANCELAMENTO" },
    };
    const started = await this.runTx(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${payment.orderId} FOR UPDATE`; // ordem única de travas: pedido → pagamento
      const flipped = await tx.payment.updateMany({
        where: { id: paymentId, status: "APROVADO" },
        data: { status: "ESTORNO_PENDENTE", refundRequestedAt: this.now(), refundContext: JSON.parse(JSON.stringify(origin)) as Prisma.InputJsonValue },
      });
      if (flipped.count !== 1) return false;
      await tx.order.update({ where: { id: payment.orderId }, data: { refundLockedAt: this.now() } });
      return true;
    });
    if (started) await this.attemptRefund(paymentId);
    return started;
  }

  async retryRefund(actor: PanelActor, orderId: string) {
    const order = await this.load(actor.storeId, orderId);
    if (actor.role !== panelRoleSchema.enum.OWNER) throw err(403, "FORBIDDEN_ROLE", "Só o dono da loja pode estornar.");
    if (order.payment?.status !== "ESTORNO_PENDENTE") throw err(409, "NOT_REFUND_PENDING", "Este pedido não tem estorno pendente.");
    const refund = await this.attemptRefund(order.payment.id);
    return { order: await this.get(actor, orderId), refund };
  }

  // API-69 (RN-REF-02/04): lista e contagem de "Estornos presos", SÓ do OWNER. Preso = estorno pendente, acima do teto automático e não encerrado.
  async listStuckRefunds(actor: PanelActor) {
    if (actor.role !== panelRoleSchema.enum.OWNER) throw err(403, "FORBIDDEN_ROLE", "Peça ao dono.");
    const rows = await this.db.order.findMany({
      where: { storeId: actor.storeId, payment: { is: { status: "ESTORNO_PENDENTE", refundAttempts: { gte: MAX_REFUND_AUTO_ATTEMPTS }, refundAbandonedAt: null } } },
      select: { id: true, code: true, createdAt: true, totalCents: true, payment: { select: { amountCents: true } } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: 200,
    });
    return { count: rows.length, orders: rows.map((o) => ({ id: o.id, code: o.code, createdAt: o.createdAt.toISOString(), amountCents: o.payment?.amountCents ?? o.totalCents })) };
  }

  // API-61 (RN-ABD): "Encerrar sem estorno". Só OWNER, só com estorno preso (>= teto de tentativas automáticas). Cancela o pedido e
  // marca o pagamento como encerrado SEM virar REEMBOLSADO (o dinheiro continua como recebido). Auditoria na MESMA transação.
  // Ordem de locks: loja -> pedido -> pagamento. Sem chamada ao provedor. Idempotente (2ª chamada = 200 sem novo registro).
  async abandonRefund(actor: PanelActor, orderId: string, code: AbandonCode, note?: string) {
    if (actor.role !== panelRoleSchema.enum.OWNER) throw err(403, "FORBIDDEN_ROLE", "Só o dono da loja pode encerrar o estorno.");
    const first = await this.load(actor.storeId, orderId);
    if (!first.payment || (first.payment.status !== "ESTORNO_PENDENTE")) throw err(409, "NOT_REFUND_PENDING", "Este pedido não tem estorno pendente.");
    if (!first.payment.refundAbandonedAt && refundAutoRetryable(first.payment)) {
      throw err(409, "REFUND_STILL_POSSIBLE", "O estorno ainda pode ser concluído. Tente de novo.");
    }
    const origin: CancelOrigin = { source: "PANEL", userId: actor.userId, actor: panelRoleSchema.enum.OWNER, reason: { code: "ESTORNO_NAO_CONCLUIDO", text: note } };
    const sink = { noticeQueued: false };
    const done = await this.runTx(async (tx) => {
      await lockPrintMode(tx, actor.storeId);
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} AND "storeId" = ${actor.storeId} FOR UPDATE`;
      const payment = await tx.payment.findUnique({ where: { orderId } });
      if (!payment || payment.status !== "ESTORNO_PENDENTE") throw err(409, "NOT_REFUND_PENDING", "Este pedido não tem estorno pendente.");
      if (payment.refundAbandonedAt) return false; // já encerrado: inofensivo
      if (refundAutoRetryable(payment)) throw err(409, "REFUND_STILL_POSSIBLE", "O estorno ainda pode ser concluído. Tente de novo.");
      const closed = await tx.payment.updateMany({
        where: { id: payment.id, status: "ESTORNO_PENDENTE", refundAbandonedAt: null },
        data: { refundAbandonedAt: this.now(), refundAbandonCode: code },
      });
      if (closed.count !== 1) throw STATE_CHANGED();
      const cancelled = await this.applyCancel(tx, first, origin, { expected: "ANY_ACTIVE", sink });
      if (!cancelled) {
        const current = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true } });
        if (current.status !== "CANCELADO") throw STATE_CHANGED(); // pedido já finalizado de outro jeito: desfaz tudo
      }
      await tx.order.update({ where: { id: orderId }, data: { refundLockedAt: null } });
      await tx.auditLog.create({
        data: {
          storeId: actor.storeId,
          userId: actor.userId,
          action: "order.refund_abandoned",
          targetType: "Order",
          targetId: orderId,
          metadata: { code, amountCents: payment.amountCents },
        },
      });
      return cancelled;
    });
    if (done) await this.afterCancelCommitted(first, origin, sink.noticeQueued);
    return { order: await this.get(actor, orderId) };
  }

  // API-65 (RN-B1-08/16): "Registrar estorno feito no Mercado Pago". O dono JÁ devolveu pelo app do MP: o pagamento vira REEMBOLSADO
  // (marcado como manual) e o pedido é cancelado. O provedor NÃO é chamado. Só OWNER (+MFA na rota), motivo por código, auditoria na mesma
  // transação. Ordem de locks: loja -> pedido -> pagamento. Idempotente: repetir devolve 200 sem novo registro.
  async registerManualRefund(actor: PanelActor, orderId: string, code: ManualRefundCode) {
    if (actor.role !== panelRoleSchema.enum.OWNER) throw err(403, "FORBIDDEN_ROLE", "Só o dono da loja pode registrar o estorno.");
    const first = await this.load(actor.storeId, orderId);
    const origin: CancelOrigin = { source: "PANEL", userId: actor.userId, actor: panelRoleSchema.enum.OWNER, reason: { code: "ESTORNO_MANUAL" } };
    const sink = { noticeQueued: false };
    const done = await this.runTx(async (tx) => {
      await lockPrintMode(tx, actor.storeId);
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} AND "storeId" = ${actor.storeId} FOR UPDATE`;
      const payment = await tx.payment.findUnique({ where: { orderId } });
      if (payment?.refundManualAt) return null; // já registrado: inofensivo
      if (!payment || !["ESTORNO_PENDENTE", "APROVADO"].includes(payment.status)) {
        throw err(409, "NOT_REFUND_PENDING", "Este pedido não tem estorno a registrar.");
      }
      const flipped = await tx.payment.updateMany({
        where: { id: payment.id, status: { in: ["ESTORNO_PENDENTE", "APROVADO"] }, refundManualAt: null },
        data: { status: "REEMBOLSADO", refundManualAt: this.now(), refundManualCode: code, refundLastError: null },
      });
      if (flipped.count !== 1) throw STATE_CHANGED();
      const cancelled = await this.applyCancel(tx, first, origin, { expected: "ANY_ACTIVE", sink });
      if (!cancelled) {
        const current = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true } });
        if (current.status !== "CANCELADO") throw STATE_CHANGED(); // pedido já concluído: não mexe (conciliação é outro fluxo)
      }
      await tx.order.update({ where: { id: orderId }, data: { refundLockedAt: null } });
      await tx.auditLog.create({
        data: { storeId: actor.storeId, userId: actor.userId, action: "order.refund_manual", targetType: "Order", targetId: orderId, metadata: { code, amountCents: payment.amountCents } },
      });
      return cancelled;
    });
    if (done) await this.afterCancelCommitted(first, origin, sink.noticeQueued);
    if (done !== null) this.publish(actor.storeId, { type: "payment.refund_done", orderId });
    return { order: await this.get(actor, orderId) };
  }

  // ───────────── iFood: status que mudou LÁ (Gestor de Pedidos, entregador, conclusão automática) ─────────────
  /**
   * Comprovante do Pix pela chave fixa da loja. O 1º envio libera o pedido para a loja (sai do "aguardando pagamento", tíquete e aviso);
   * os seguintes só trocam o arquivo. O dinheiro NÃO é dado como recebido: a equipe confere no banco e marca "Pix recebido".
   */
  async attachPaymentProof(storeId: string, orderId: string, proof: { key: string; mime: string }): Promise<{ released: boolean; previousKey: string | null }> {
    const now = this.now();
    const result = await this.runTx(async (tx) => {
      const order = await tx.order.findFirst({ where: { id: orderId, storeId }, select: { id: true, status: true, awaitingPayment: true, paymentProofRequired: true, paymentProofKey: true, held: true } });
      if (!order || !order.paymentProofRequired) throw err(404, "ORDER_NOT_FOUND", "Pedido não encontrado.");
      if (order.status === "CANCELADO") throw err(409, "PAYMENT_PROOF_ORDER_CANCELED", "Este pedido foi cancelado: não precisa mais do comprovante.");
      const moved = await tx.order.updateMany({
        where: { id: order.id, storeId, status: { not: "CANCELADO" }, paymentProofKey: order.paymentProofKey },
        data: { paymentProofKey: proof.key, paymentProofMime: proof.mime, paymentProofAt: now, ...(order.awaitingPayment ? { awaitingPayment: false } : {}) },
      });
      if (moved.count !== 1) throw err(409, "PAYMENT_PROOF_CONFLICT", "O comprovante acabou de ser enviado. Atualize a página.");
      const released = order.awaitingPayment;
      // Agendado retido: fica fora da cozinha; o job schedule.release anuncia e imprime no horário.
      const queued = released && !order.held ? await enqueueOrderTicket(tx, { id: order.id, storeId }) : false;
      return { released, announce: released && !order.held, queued, previousKey: order.paymentProofKey };
    });
    if (result.announce) {
      this.publish(storeId, { type: "order.created", orderId });
      void notifyOrderStatus({ storeId, orderId, status: "PENDENTE" }).catch(() => {});
      if (result.queued) this.publish(storeId, { type: "print.available" });
    } else {
      this.publish(storeId, { type: "order.updated", orderId });
    }
    return { released: result.released, previousKey: result.previousKey };
  }

  // Só para a frente e sem voltar ao iFood (o evento veio de lá). Cancelamento usa o mesmo caminho do sistema.
  async syncFromIfood(storeId: string, orderId: string, to: OrderStatus): Promise<boolean> {
    const order = await this.load(storeId, orderId);
    if (FINAL_STATUSES.includes(order.status)) return false;
    if (to === "CANCELADO") {
      await this.cancelOrder(order, { source: "WEBHOOK", userId: null, actor: "SYSTEM", reason: { code: "CANCELADO_NO_IFOOD" } });
      return true;
    }
    if (STATUS_RANK[to] <= STATUS_RANK[order.status]) return false;
    let stockAlerts: StockAlert[] = [];
    const moved = await this.runTx(async (tx) => {
      const updated = await tx.order.updateMany({
        where: { id: order.id, storeId, status: order.status },
        data: { status: to, ...(to === "CONCLUIDO" && order.paymentMethod === "DINHEIRO" && !order.paidAt && order.totalCents > 0 ? { paidAt: this.now() } : {}) },
      });
      if (updated.count !== 1) return false;
      await tx.orderStatusHistory.create({ data: { orderId: order.id, storeId, status: to, userId: null, source: "WEBHOOK", kind: "SYSTEM" } });
      if (order.status === "PENDENTE") stockAlerts = (await deductStockForOrder(tx, { id: order.id, storeId }, this.now()))?.alerts ?? [];
      return true;
    });
    if (!moved) return false;
    this.publish(storeId, { type: "order.updated", orderId: order.id });
    for (const alert of stockAlerts) this.publish(storeId, { type: "stock.low", ...alert });
    return true;
  }

  private async load(storeId: string, orderId: string): Promise<OrderWithPayment> {
    const order = await this.db.order.findFirst({ where: { id: orderId, storeId }, include: { payment: true } });
    if (!order) throw err(404, "ORDER_NOT_FOUND", "Pedido não encontrado.");
    return order;
  }
}
