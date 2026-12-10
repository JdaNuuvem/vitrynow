import type { OrderStatus } from "@meucardapio/db";

// API-41: mensagens do robô de WhatsApp da loja. Convenção de lib/cancelMessages.ts: texto FIXO por
// evento, escrito aqui no servidor — a loja não edita o texto e nada livre chega ao cliente. Funções puras
// (a única fonte dos textos do robô). Sem emoji, em pt-BR.

export type NotificationContext = {
  storeName: string;
  orderCode: string;
  customerName?: string | null;
  delivererName?: string | null;
  dishes?: { productName: string; quantity: number }[];
  /** Tipo do pedido: decide se "pronto" vira aviso (só RETIRADA no balcão; entrega já recebe "saiu para entrega"). */
  orderType?: "DELIVERY" | "BALCAO" | "MESA";
};

function greeting(customerName?: string | null): string {
  const first = (customerName ?? "").trim().split(/\s+/)[0];
  return first ? `Olá, ${first}!` : "Olá!";
}

export function welcomeMessage(storeName: string, menuUrl: string): string {
  return [
    `Olá! Aqui é da ${storeName}.`,
    "",
    "Este é o nosso cardápio online:",
    menuUrl,
    "",
    "É só escolher o que você quer e fazer o pedido por lá.",
  ].join("\n");
}

/** Loja fechada: avisa quando abre (texto pronto do horário da loja) e já deixa o cardápio para o cliente olhar. */
export function welcomeClosedMessage(storeName: string, menuUrl: string, statusText: string): string {
  const when = statusText.trim().replace(/\.$/, "");
  return [
    `Olá! Aqui é da ${storeName}.`,
    "",
    `No momento não estamos recebendo pedidos. ${when}.`,
    "",
    "Você já pode olhar o cardápio:",
    menuUrl,
  ].join("\n");
}

export function receivedMessage(ctx: NotificationContext): string {
  return `${greeting(ctx.customerName)} Recebemos seu pedido ${ctx.orderCode} na ${ctx.storeName}. Avisamos por aqui assim que a loja aceitar.`;
}

export function readyForPickupMessage(ctx: NotificationContext): string {
  return `${greeting(ctx.customerName)} Seu pedido ${ctx.orderCode} está pronto para retirada na ${ctx.storeName}.`;
}

/** Cancelado: a frase do motivo é a MESMA que o cliente vê na loja (lib/cancelMessages, texto fixo do servidor). */
export function canceledMessage(ctx: NotificationContext, reasonText: string, moneyLine: string | null): string {
  const reason = reasonText.trim().replace(/\.$/, "");
  const money = moneyLine ? ` ${moneyLine.trim().replace(/\.?$/, ".")}` : "";
  return `${greeting(ctx.customerName)} Seu pedido ${ctx.orderCode} na ${ctx.storeName} foi cancelado. ${reason}.${money}`;
}

export function acceptedMessage(ctx: NotificationContext): string {
  return `${greeting(ctx.customerName)} Seu pedido ${ctx.orderCode} foi aceito pela ${ctx.storeName}. Assim que começar o preparo, avisamos você por aqui.`;
}

export function preparingMessage(ctx: NotificationContext): string {
  return `${greeting(ctx.customerName)} O preparo do seu pedido ${ctx.orderCode} começou na ${ctx.storeName}.`;
}

export function outForDeliveryMessage(ctx: NotificationContext): string {
  const who = ctx.delivererName ? ` com ${ctx.delivererName.trim().split(/\s+/)[0]}` : "";
  return `${greeting(ctx.customerName)} Seu pedido ${ctx.orderCode} saiu para entrega${who}. Até já!`;
}

// Itens no formato do tíquete ("2x X-Burger"), sem repetir linha idêntica; lista longa é cortada.
function dishesList(dishes: { productName: string; quantity: number }[]): string {
  const lines = dishes.map((d) => (d.productName ? (d.quantity > 1 ? `${d.quantity}x ${d.productName}` : d.productName) : "")).filter(Boolean);
  const unique = [...new Set(lines)];
  if (unique.length === 0) return "";
  if (unique.length > 8) return [...unique.slice(0, 8), "e mais itens"].join(", ");
  return unique.join(", ");
}

export function completedMessage(ctx: NotificationContext): string {
  const dishes = dishesList(ctx.dishes ?? []);
  const dishesPart = dishes ? ` Você pediu: ${dishes}.` : "";
  return `${greeting(ctx.customerName)} Seu pedido ${ctx.orderCode}.${dishesPart} Como foi sua experiência? Sua avaliação ajuda a ${ctx.storeName} a melhorar.`;
}

// O robô avisa estes status. CANCELADO tem função própria (precisa do motivo): canceledMessage.
// PRONTO só para retirada (BALCAO); MESA não recebe aviso de "pronto" (o garçom leva) e entrega recebe "saiu para entrega".
export function orderStatusMessage(status: OrderStatus, ctx: NotificationContext): string | null {
  switch (status) {
    case "PENDENTE":
      return receivedMessage(ctx);
    case "PRONTO":
      return ctx.orderType === "BALCAO" ? readyForPickupMessage(ctx) : null;
    case "CONFIRMADO":
      return acceptedMessage(ctx);
    case "EM_PREPARO":
      return preparingMessage(ctx);
    case "SAIU_PARA_ENTREGA":
      return outForDeliveryMessage(ctx);
    case "CONCLUIDO":
      return completedMessage(ctx);
    default:
      return null;
  }
}
