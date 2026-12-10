import { prisma, type PrismaClient } from "@meucardapio/db";
import type { OrderStatus } from "@meucardapio/db";
import { getSubscriptionView, hasFeature } from "../../lib/subscription";
import { storeMenuUrl } from "../../lib/storeMenuUrl";
import { isDoNotContact } from "../privacy/doNotContact";
import { computeStoreStatus, parseStoredSchedule } from "../storeHours/storeHours.domain";
import { evolutionConfig, whatsappNumber } from "./evolution";
import { enqueueWhatsApp, isRobotEcho } from "./outbox";
import { customerMessageFor, messageActorFor, moneyLineFor } from "../../lib/cancelMessages";
import { canceledMessage, orderStatusMessage, welcomeClosedMessage, welcomeMessage } from "./whatsappMessages";

// API-41: os gatilhos do robô de WhatsApp da loja. Nada aqui envia direto: tudo vai para a FILA (outbox.ts), que
// envia em ordem e tenta de novo. Nunca lança: o WhatsApp é conveniência do cliente e não atrasa nem derruba o pedido.

/** O cardápio vai uma vez por conversa: o mesmo cliente só recebe de novo depois deste intervalo. */
export const WELCOME_EVERY_MS = 12 * 60 * 60_000;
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
  return to !== null && store.whatsappBotTestNumbers.includes(to);
}

/** Aviso de status do pedido (CONFIRMADO, EM_PREPARO, SAIU_PARA_ENTREGA, CONCLUIDO): entra na fila uma vez por status. */
export async function notifyOrderStatus(input: { storeId: string; orderId: string; status: OrderStatus }): Promise<void> {
  try {
    const db = prisma;
    const [order, store] = await Promise.all([
      db.order.findFirst({ where: { id: input.orderId, storeId: input.storeId }, include: { items: true, deliverer: true } }),
      db.store.findUnique({ where: { id: input.storeId } }),
    ]);
    if (!order || !store || !store.whatsapp || order.anonymizedAt || !order.customerPhone) return;
    const to = whatsappNumber(order.customerPhone);
    if (!to) return;
    const text = orderStatusMessage(input.status, {
      storeName: store.name,
      orderCode: order.code,
      customerName: order.customerName,
      delivererName: order.deliverer?.name ?? null,
      dishes: (order.items ?? []).map((item) => ({ productName: item.productName, quantity: item.quantity })),
      orderType: order.type,
    });
    if (!text) return;
    if (!(await canNotify(db, input.storeId, order.customerPhone))) return;
    await enqueueWhatsApp(db, { storeId: input.storeId, to, kind: "ORDER_STATUS", orderId: order.id, dedupeKey: `order:${order.id}:${input.status}`, text });
  } catch (error) {
    console.warn(`[whatsapp] aviso do pedido ${input.orderId} (${input.status}) não entrou na fila:`, error instanceof Error ? error.message : String(error));
  }
}

/**
 * Pedido CANCELADO: avisa o cliente com a frase do motivo (a mesma da loja) e a linha do dinheiro quando houve pagamento.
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
    if (!order || !store || !store.whatsapp || order.anonymizedAt || !order.customerPhone) return;
    if (order.awaitingPayment) return; // PIX nunca pago: o pedido não chegou a ser anunciado (a tela da loja já mostra a expiração)
    const to = whatsappNumber(order.customerPhone);
    if (!to) return;
    if (!(await canNotify(db, input.storeId, order.customerPhone))) return;
    const reason = customerMessageFor(input.reasonCode, messageActorFor(input.source));
    const text = canceledMessage({ storeName: store.name, orderCode: order.code, customerName: order.customerName }, reason, moneyLineFor(order.payment, input.reasonCode));
    await enqueueWhatsApp(db, { storeId: input.storeId, to, kind: "ORDER_STATUS", orderId: order.id, dedupeKey: `order:${order.id}:CANCELADO`, text });
  } catch (error) {
    console.warn(`[whatsapp] aviso de cancelamento do pedido ${input.orderId} não entrou na fila:`, error instanceof Error ? error.message : String(error));
  }
}

/**
 * Mensagem do CLIENTE chegou: responde com o cardápio se (1) não mandou nos últimos WELCOME_EVERY_MS e (2) ninguém da
 * loja respondeu à mão nos últimos HUMAN_QUIET_MS. As duas checagens e a marcação são UM comando no banco (sem corrida
 * entre duas mensagens seguidas). Loja fechada ⇒ a mensagem diz quando abre. Retorna se enfileirou.
 */
export async function handleCustomerMessage(storeId: string, to: string, now: Date = new Date()): Promise<boolean> {
  try {
    const db = prisma;
    const store = await db.store.findUnique({ where: { id: storeId } });
    if (!store || !store.whatsapp) return false;
    if (!(await canNotify(db, storeId, to))) return false;
    const welcomeCutoff = new Date(now.getTime() - WELCOME_EVERY_MS);
    const humanCutoff = new Date(now.getTime() - HUMAN_QUIET_MS);
    const claimed = await db.$queryRaw<{ phone: string }[]>`
      INSERT INTO "WhatsAppContact" ("storeId", "phone", "lastWelcomeAt", "updatedAt") VALUES (${storeId}, ${to}, ${now}, ${now})
      ON CONFLICT ("storeId", "phone") DO UPDATE SET "lastWelcomeAt" = ${now}, "updatedAt" = ${now}
       WHERE ("WhatsAppContact"."lastWelcomeAt" IS NULL OR "WhatsAppContact"."lastWelcomeAt" < ${welcomeCutoff})
         AND ("WhatsAppContact"."lastHumanAt" IS NULL OR "WhatsAppContact"."lastHumanAt" < ${humanCutoff})
      RETURNING "phone"`;
    if (claimed.length === 0) return false;
    const status = computeStoreStatus({
      schedule: parseStoredSchedule(store.schedule),
      timezone: store.timezone,
      now,
      acceptingOrders: store.acceptingOrders,
      pausedUntil: store.pausedUntil,
      closedUntil: store.closedUntil,
      busyUntil: store.busyUntil,
    });
    const menuUrl = storeMenuUrl({ slug: store.slug });
    const text = status.status === "ABERTO" ? welcomeMessage(store.name, menuUrl) : welcomeClosedMessage(store.name, menuUrl, status.message);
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
    await db.whatsAppContact.upsert({
      where: { storeId_phone: { storeId, phone: to } },
      create: { storeId, phone: to, lastHumanAt: now },
      update: { lastHumanAt: now },
    });
    return true;
  } catch (error) {
    console.warn(`[whatsapp] resposta da equipe da loja ${storeId} não foi registrada:`, error instanceof Error ? error.message : String(error));
    return false;
  }
}
