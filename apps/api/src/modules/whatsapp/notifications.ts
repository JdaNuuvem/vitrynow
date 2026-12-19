import { prisma, type PrismaClient, type WhatsAppTemplateKind } from "@meucardapio/db";
import type { OrderStatus } from "@meucardapio/db";
import { customerMessageFor, messageActorFor, moneyLineFor } from "../../lib/cancelMessages";
import { orderTrackingUrl } from "../../lib/orderLink";
import { getSubscriptionView, hasFeature } from "../../lib/subscription";
import { storeMenuUrl } from "../../lib/storeMenuUrl";
import { isDoNotContact } from "../privacy/doNotContact";
import { computeStoreStatus, parseStoredSchedule, reopeningText } from "../storeHours/storeHours.domain";
import { evolutionConfig, whatsappNumber } from "./evolution";
import { enqueueWhatsApp, isRobotEcho } from "./outbox";
import { renderForStore } from "./whatsappSettings";
import { firstName } from "./whatsappTemplates";

// API-41: os gatilhos do robô de WhatsApp da loja. Nada aqui envia direto: tudo vai para a FILA (outbox.ts), que
// envia em ordem e tenta de novo. O TEXTO vem da Personalização da loja (whatsappSettings/whatsappTemplates).
// Nunca lança: o WhatsApp é conveniência do cliente e não atrasa nem derruba o pedido.

/** Depois que alguém da loja responde à mão, o robô fica quieto com esse cliente por este tempo. */
export const HUMAN_QUIET_MS = 2 * 60 * 60_000;

async function canNotify(db: PrismaClient, storeId: string, rawPhone: string): Promise<boolean> {
  if (!evolutionConfig()) return false; // sem Evolution não há para onde enviar
  if (!(await allowedByTestMode(db, storeId, rawPhone))) return false;
  const view = await getSubscriptionView(storeId);
  if (!hasFeature(view, "whatsapp_auto")) return false;
  return !(await isDoNotContact(db, storeId, rawPhone)); // RGPD/RN-PV: opt-out por telefone (lança 503 sem sal — o caller trata)
}

/** Modo teste (padrão): só os números da lista da loja recebem mensagem do robô — nunca um contato real por engano. */
export async function allowedByTestMode(db: PrismaClient, storeId: string, rawPhone: string): Promise<boolean> {
  const store = await db.store.findUnique({ where: { id: storeId }, select: { whatsappBotTestMode: true, whatsappBotTestNumbers: true } });
  if (!store) return false;
  if (!store.whatsappBotTestMode) return true;
  const to = whatsappNumber(rawPhone);
  return to !== null && store.whatsappBotTestNumbers.some((n) => whatsappNumber(n) === to);
}

/**
 * O robô só acompanha pedido de ENTREGA ou RETIRADA feito pelo próprio cliente no cardápio online (ou no reels, que usa o mesmo
 * checkout). Fora disso não manda nada: mesa (o cliente está no salão), pedido lançado pela equipe no painel (quem lançou já falou
 * com o cliente) e iFood (A5: quem avisa é o próprio iFood, e o telefone vem mascarado). Decisão de produto de 16/12/2026.
 */
export function robotCovers(order: { source: string; type: string }): boolean {
  return order.source === "CLIENTE" && (order.type === "DELIVERY" || order.type === "BALCAO");
}

/** Qual mensagem cada status do pedido dispara. PRONTO só para retirada no balcão (entrega recebe "saiu"; mesa, o garçom leva). */
export function templateForStatus(status: OrderStatus, orderType: "DELIVERY" | "BALCAO" | "MESA"): WhatsAppTemplateKind | null {
  switch (status) {
    case "PENDENTE":
      return "RECEIVED";
    case "CONFIRMADO":
      return "CONFIRMED";
    case "EM_PREPARO":
      return "PREPARING";
    case "SAIU_PARA_ENTREGA":
      return "OUT_FOR_DELIVERY";
    case "PRONTO":
      return orderType === "BALCAO" ? "READY_FOR_PICKUP" : null;
    case "CONCLUIDO":
      return "COMPLETED";
    default:
      return null; // CANCELADO tem gatilho próprio (precisa do motivo): notifyOrderCanceled
  }
}

type OrderForMessage = { id: string; storeId: string; code: string; customerName: string | null; publicTokenEnc: string | null };
function orderValues(store: { name: string; slug: string }, order: OrderForMessage) {
  return {
    nome: firstName(order.customerName),
    loja: store.name,
    pedido: order.code.startsWith("#") ? order.code : `#${order.code}`,
    link_cardapio: storeMenuUrl({ slug: store.slug }),
    link_pedido: orderTrackingUrl({ storeId: order.storeId, slug: store.slug, orderId: order.id, publicTokenEnc: order.publicTokenEnc }),
  };
}

/** Aviso de status do pedido: entra na fila uma vez por status, com o texto da Personalização (ou nada, se desligado). */
export async function notifyOrderStatus(input: { storeId: string; orderId: string; status: OrderStatus }): Promise<void> {
  try {
    const db = prisma;
    const [order, store] = await Promise.all([
      db.order.findFirst({ where: { id: input.orderId, storeId: input.storeId } }),
      db.store.findUnique({ where: { id: input.storeId } }),
    ]);
    if (!order || !store || order.anonymizedAt || !order.customerPhone) return;
    if (!robotCovers(order)) return;
    const kind = templateForStatus(input.status, order.type);
    if (!kind) return;
    const to = whatsappNumber(order.customerPhone);
    if (!to) return;
    if (!(await canNotify(db, input.storeId, order.customerPhone))) return;
    const text = await renderForStore(db, input.storeId, kind, orderValues(store, order));
    if (!text) return;
    await enqueueWhatsApp(db, { storeId: input.storeId, to, kind: "ORDER_STATUS", orderId: order.id, dedupeKey: `order:${order.id}:${input.status}`, text });
  } catch (error) {
    console.warn(`[whatsapp] aviso do pedido ${input.orderId} (${input.status}) não entrou na fila:`, error instanceof Error ? error.message : String(error));
  }
}

/**
 * Pedido CANCELADO: {motivo} é a frase FIXA do motivo (a mesma da loja) + a linha do dinheiro quando houve pagamento.
 * Avisos ainda na fila desse pedido ("em preparo" esperando nova tentativa) deixam de sair: não fazem mais sentido.
 */
export async function notifyOrderCanceled(input: { storeId: string; orderId: string; reasonCode: string | null; source: "PANEL" | "CUSTOMER" | "SYSTEM" | "WEBHOOK" }): Promise<void> {
  try {
    const db = prisma;
    await db.whatsAppOutbox.updateMany({
      where: { storeId: input.storeId, orderId: input.orderId, status: "PENDING", kind: "ORDER_STATUS", NOT: { dedupeKey: `order:${input.orderId}:CANCELADO` } },
      data: { status: "SKIPPED", lastError: "Pedido cancelado: o aviso anterior não faz mais sentido." },
    });
    if (input.source === "CUSTOMER") return; // quem cancelou foi o próprio cliente, na loja: ele já sabe
    const [order, store] = await Promise.all([
      db.order.findFirst({ where: { id: input.orderId, storeId: input.storeId }, include: { payment: true } }),
      db.store.findUnique({ where: { id: input.storeId } }),
    ]);
    if (!order || !store || order.anonymizedAt || !order.customerPhone) return;
    if (!robotCovers(order)) return;
    if (order.awaitingPayment) return; // PIX nunca pago: o pedido não chegou a ser anunciado (a tela da loja já mostra a expiração)
    const to = whatsappNumber(order.customerPhone);
    if (!to) return;
    if (!(await canNotify(db, input.storeId, order.customerPhone))) return;
    const reason = customerMessageFor(input.reasonCode, messageActorFor(input.source)).trim();
    const money = moneyLineFor(order.payment, input.reasonCode);
    const motivo = money ? `${reason} ${money.trim().replace(/\.?$/, ".")}` : reason;
    const text = await renderForStore(db, input.storeId, "CANCELED", { ...orderValues(store, order), motivo });
    if (!text) return;
    await enqueueWhatsApp(db, { storeId: input.storeId, to, kind: "ORDER_STATUS", orderId: order.id, dedupeKey: `order:${order.id}:CANCELADO`, text });
  } catch (error) {
    console.warn(`[whatsapp] aviso de cancelamento do pedido ${input.orderId} não entrou na fila:`, error instanceof Error ? error.message : String(error));
  }
}

/**
 * A27: pagamento aprovado DEPOIS de o pedido ser cancelado (Pix expirado que o cliente pagou no último instante) vira estorno automático.
 * O cliente viu "expirado" e pagou: avisa que o pedido não segue e que o valor volta. Diferente de `notifyOrderCanceled`, vale também para
 * o pedido que nunca foi anunciado (awaitingPayment), porque agora houve dinheiro. Uma vez por pedido (dedupe).
 */
export async function notifyLateRefund(input: { storeId: string; orderId: string }): Promise<void> {
  try {
    const db = prisma;
    const [order, store] = await Promise.all([
      db.order.findFirst({ where: { id: input.orderId, storeId: input.storeId }, include: { payment: true } }),
      db.store.findUnique({ where: { id: input.storeId } }),
    ]);
    if (!order || !store || order.anonymizedAt || !order.customerPhone || !order.payment) return;
    const to = whatsappNumber(order.customerPhone);
    if (!to) return;
    if (!(await canNotify(db, input.storeId, order.customerPhone))) return;
    const reasonCode = "PAGAMENTO_APOS_CANCELAMENTO";
    const reason = customerMessageFor(reasonCode, "SYSTEM").trim();
    const money = moneyLineFor(order.payment, reasonCode);
    const motivo = money ? `${reason} ${money.trim().replace(/\.?$/, ".")}` : reason;
    const text = await renderForStore(db, input.storeId, "CANCELED", { ...orderValues(store, order), motivo });
    if (!text) return;
    await enqueueWhatsApp(db, { storeId: input.storeId, to, kind: "ORDER_STATUS", orderId: order.id, dedupeKey: `order:${order.id}:ESTORNO_TARDIO`, text });
  } catch (error) {
    console.warn(`[whatsapp] aviso de estorno tardio do pedido ${input.orderId} não entrou na fila:`, error instanceof Error ? error.message : String(error));
  }
}

/**
 * Mensagem do CLIENTE chegou. Saudação (loja aberta) ou Ausência (fechada) só quando o cliente volta a escrever depois de
 * ficar em silêncio pelo intervalo da loja (whatsappGreetingIntervalMinutes), ninguém da equipe respondeu à mão nas
 * últimas HUMAN_QUIET_MS e o robô não avisou um pedido dele nesse mesmo intervalo: quem responde "obrigado" ao "saiu para
 * entrega" está no meio de um pedido, não chegando para pedir. Leitura e marcação da conversa travadas na linha (FOR UPDATE): mensagens simultâneas do mesmo
 * cliente geram uma resposta só. Retorna se enfileirou.
 */
export async function handleCustomerMessage(storeId: string, to: string, now: Date = new Date()): Promise<boolean> {
  try {
    const db = prisma;
    const store = await db.store.findUnique({ where: { id: storeId } });
    if (!store) return false;
    if (!(await canNotify(db, storeId, to))) return false;
    const intervalMs = store.whatsappGreetingIntervalMinutes * 60_000;
    const greet = await db.$transaction(async (tx) => {
      await tx.$executeRaw`INSERT INTO "WhatsAppContact" ("storeId", "phone", "updatedAt") VALUES (${storeId}, ${to}, ${now}) ON CONFLICT ("storeId", "phone") DO NOTHING`;
      const [contact] = await tx.$queryRaw<{ lastCustomerAt: Date | null; lastHumanAt: Date | null }[]>`
        SELECT "lastCustomerAt", "lastHumanAt" FROM "WhatsAppContact" WHERE "storeId" = ${storeId} AND "phone" = ${to} LIMIT 1 FOR UPDATE`;
      const silentLongEnough = !contact?.lastCustomerAt || now.getTime() - contact.lastCustomerAt.getTime() >= intervalMs;
      const teamQuiet = !contact?.lastHumanAt || now.getTime() - contact.lastHumanAt.getTime() >= HUMAN_QUIET_MS;
      const orderTalk = await tx.whatsAppOutbox.findFirst({
        where: { storeId, to, kind: "ORDER_STATUS", OR: [{ status: "SENT", sentAt: { gt: new Date(now.getTime() - intervalMs) } }, { status: "PENDING" }] },
        select: { id: true },
      });
      const answer = silentLongEnough && teamQuiet && !orderTalk;
      await tx.whatsAppContact.update({
        where: { storeId_phone: { storeId, phone: to } },
        data: { lastCustomerAt: now, ...(answer ? { lastWelcomeAt: now } : {}) },
      });
      return answer;
    });
    if (!greet) return false;
    const status = computeStoreStatus({
      schedule: parseStoredSchedule(store.schedule),
      timezone: store.timezone,
      now,
      acceptingOrders: store.acceptingOrders,
      pausedUntil: store.pausedUntil,
      closedUntil: store.closedUntil,
      busyUntil: store.busyUntil,
    });
    const open = status.status === "ABERTO";
    const text = await renderForStore(db, storeId, open ? "GREETING" : "ABSENCE", {
      loja: store.name,
      link_cardapio: storeMenuUrl({ slug: store.slug }),
      quando_abre: open ? "" : reopeningText(status, now, store.timezone),
    });
    if (!text) return false;
    return enqueueWhatsApp(db, { storeId, to, kind: "WELCOME", dedupeKey: `welcome:${storeId}:${to}:${now.getTime()}`, text });
  } catch (error) {
    console.warn(`[whatsapp] resposta ao cliente da loja ${storeId} não entrou na fila:`, error instanceof Error ? error.message : String(error));
    return false;
  }
}

/** Mensagem que SAIU do número da loja (fromMe): se não foi o robô, é a equipe atendendo — o robô fica quieto. */
export async function handleStoreMessage(storeId: string, to: string, providerMessageId: string | null, now: Date = new Date()): Promise<boolean> {
  try {
    const db = prisma;
    if (await isRobotEcho(db, storeId, to, providerMessageId, now)) return false;
    // Mensagens atrasadas podem chegar fora de ordem: a hora só anda para a frente.
    await db.whatsAppContact.createMany({ data: [{ storeId, phone: to }], skipDuplicates: true });
    await db.whatsAppContact.updateMany({ where: { storeId, phone: to, OR: [{ lastHumanAt: null }, { lastHumanAt: { lt: now } }] }, data: { lastHumanAt: now } });
    return true;
  } catch (error) {
    console.warn(`[whatsapp] resposta da equipe da loja ${storeId} não foi registrada:`, error instanceof Error ? error.message : String(error));
    return false;
  }
}
