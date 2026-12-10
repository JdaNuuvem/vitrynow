import { prisma, type PrismaClient } from "@meucardapio/db";
import type { OrderStatus } from "@meucardapio/db";
import { getSubscriptionView, hasFeature } from "../../lib/subscription";
import { storeMenuUrl } from "../../lib/storeMenuUrl";
import { isDoNotContact } from "../privacy/doNotContact";
import { evolutionConfig, sendEvolutionText, whatsappInstanceOf, whatsappNumber } from "./evolution";
import { orderStatusMessage, welcomeMessage } from "./whatsappMessages";

// API-41: os dois gatilhos do robô de WhatsApp da loja. Tudo aqui é FIRE-AND-FORGET e nunca lança:
// o WhatsApp é conveniência do cliente, então nenhuma falha dele atrasa nem derruba o fluxo do pedido.

const WELCOME_COOLDOWN_MS = 30 * 60 * 1000; // primeira mensagem por cliente/loja: só de novo daqui a 30 min
const welcomeSlots = new Map<string, number>(); // `${storeId}:${numero}` -> timestamp do último envio

export function __resetWelcomeSlotsForTests() {
  welcomeSlots.clear();
}

async function canNotify(db: PrismaClient, storeId: string, rawPhone: string): Promise<boolean> {
  if (!evolutionConfig()) return false; // modo fake: a mensagem só vai para o log em sendEvolutionText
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

/** Mensagem de status do pedido (CONFIRMADO, EM_PREPARO, SAIU_PARA_ENTREGA, CONCLUIDO). Chamado fire-and-forget no avanço do pedido. */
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
    if (!(await canNotify(db, input.storeId, order.customerPhone))) return;
    const text = orderStatusMessage(input.status, {
      storeName: store.name,
      orderCode: order.code,
      customerName: order.customerName,
      delivererName: order.deliverer?.name ?? null,
      dishes: (order.items ?? []).map((item) => ({ productName: item.productName, quantity: item.quantity })),
    });
    if (!text) return;
    await sendEvolutionText({ instance: whatsappInstanceOf(store.slug), to, text });
  } catch (error) {
    console.warn(`[whatsapp] notificação do pedido ${input.orderId} (${input.status}) não saiu:`, error instanceof Error ? error.message : String(error));
  }
}

/** Marca a primeira mensagem do cliente nesta janela (síncrono: dedupe mesmo com eventos simultâneos). */
function takeWelcomeSlot(key: string): boolean {
  const now = Date.now();
  for (const [slotKey, sentAt] of welcomeSlots) if (now - sentAt > WELCOME_COOLDOWN_MS) welcomeSlots.delete(slotKey); // sem crescimento sem fim
  const last = welcomeSlots.get(key);
  if (last !== undefined && now - last < WELCOME_COOLDOWN_MS) return false;
  welcomeSlots.set(key, now);
  return true;
}

/** Primeira mensagem do cliente: responde com o cardápio uma vez por cliente/loja na janela. Retorna se disparou. */
export function queueWelcome(storeId: string, to: string): boolean {
  if (!takeWelcomeSlot(`${storeId}:${to}`)) return false;
  void deliverWelcome(storeId, to);
  return true;
}

async function deliverWelcome(storeId: string, to: string): Promise<void> {
  try {
    const db = prisma;
    if (!evolutionConfig()) return; // fake mode: nada a entregar (o log já sai no sendEvolutionText, quando configurado)
    const store = await db.store.findUnique({ where: { id: storeId } });
    if (!store || !store.whatsapp) return;
    if (!(await canNotify(db, storeId, to))) return;
    const text = welcomeMessage(store.name, storeMenuUrl({ slug: store.slug }));
    await sendEvolutionText({ instance: whatsappInstanceOf(store.slug), to, text });
  } catch (error) {
    console.warn(`[whatsapp] primeira mensagem da loja ${storeId} não respondeu:`, error instanceof Error ? error.message : String(error));
  }
}
