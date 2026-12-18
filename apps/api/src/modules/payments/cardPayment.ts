import { prisma } from "@meucardapio/db";
import { CARD_MAX_ATTEMPTS, errorMessages, type CardPaymentInput } from "@meucardapio/shared-types";
import { CardRequestError, mapMpStatus } from "../../lib/mercadopago";
import { oauthProvider } from "../storePayments/oauth";
import { gatewayForStore, type StoreGateway } from "../storePayments/gateway";
import { PixUnavailableError } from "../storePayments/storePayments.service";
import { paymentService } from "./payments.module";

// CARTÃO DE CRÉDITO ONLINE (Mercado Pago, Checkout Transparente + Card Payment Brick), na conta DA LOJA (OAuth), como o Pix.
//  1. O pedido nasce aguardando pagamento (como o Pix) com `Payment.kind = "CARD"` e o prazo do Pix (30 min).
//  2. O navegador mostra o formulário do Mercado Pago com a chave PÚBLICA da loja; ele devolve um token de uso único (número e CVV nunca chegam aqui).
//  3. `payOrderWithCard` cobra. Aprovado ⇒ o MESMO caminho do webhook solta o pedido para a loja. Recusado ⇒ o pedido CONTINUA aguardando e o
//     cliente tenta outro cartão (até CARD_MAX_ATTEMPTS); a recusa não grava `providerPaymentId` nem muda o status do pagamento.
// Uma tentativa por vez por pedido (`cardInFlightUntil`), uma chave de idempotência por tentativa (clique duplo/queda não cobra duas vezes) e,
// se a resposta de uma tentativa se perdeu, a próxima procura no provedor uma aprovação desse pedido ANTES de cobrar de novo.

const IN_FLIGHT_MS = 90_000;

export type CardPayResult =
  | { status: 200; body: { result: "APPROVED" | "PENDING" } }
  | { status: 402; body: { error: string; code: "CARD_REJECTED"; details: { attemptsLeft: number } } }
  | { status: 404 | 409 | 422 | 429 | 502; body: { error: string; code: string } };

/** Loja aceita cartão pelo site: conta do Mercado Pago CONECTADA, com token e com a chave pública (vem no OAuth). `null` = não aceita. */
export async function storeCardState(where: { slug: string } | { id: string }): Promise<{ publicKey: string } | null> {
  try {
    oauthProvider();
  } catch {
    return null; // MP_OAUTH_MODE=off: pagamento online desligado neste ambiente
  }
  const store = await prisma.store.findUnique({
    where,
    select: { paymentAccounts: { where: { status: "CONNECTED", accessTokenEnc: { not: null }, publicKey: { not: null } }, select: { publicKey: true }, take: 1 } },
  });
  const publicKey = store?.paymentAccounts[0]?.publicKey;
  return publicKey ? { publicKey } : null;
}

// Motivo da recusa (status_detail do provedor) em frase para o CLIENTE. Desconhecido ⇒ a frase genérica (nunca o código cru).
const REJECTION_MESSAGES: Record<string, string> = {
  cc_rejected_bad_filled_card_number: "Confira o número do cartão e tente de novo.",
  cc_rejected_bad_filled_date: "Confira a data de validade do cartão e tente de novo.",
  cc_rejected_bad_filled_other: "Confira os dados do cartão e tente de novo.",
  cc_rejected_bad_filled_security_code: "Confira o código de segurança (CVV) e tente de novo.",
  cc_rejected_blacklist: "Não foi possível pagar com este cartão. Use outro cartão ou pague com Pix.",
  cc_rejected_call_for_authorize: "O banco pediu autorização para este pagamento. Libere com o banco do cartão ou use outro cartão.",
  cc_rejected_card_disabled: "O cartão está bloqueado ou ainda não foi ativado. Fale com o banco ou use outro cartão.",
  cc_rejected_duplicated_payment: "Já existe um pagamento igual com este cartão. Use outro cartão ou pague com Pix.",
  cc_rejected_high_risk: "O pagamento foi recusado por segurança. Use outro cartão ou pague com Pix.",
  cc_rejected_insufficient_amount: "O cartão não tem limite suficiente. Use outro cartão ou pague com Pix.",
  cc_rejected_invalid_installments: "O cartão não aceita esse número de parcelas. Escolha outro.",
  cc_rejected_max_attempts: "Você chegou ao limite de tentativas com este cartão. Use outro cartão ou pague com Pix.",
};
export const CARD_REJECTED_DEFAULT = "O banco recusou o pagamento. Use outro cartão ou pague com Pix.";
export function cardRejectionMessage(statusDetail: string | null | undefined): string {
  return (statusDetail && REJECTION_MESSAGES[statusDetail]) || CARD_REJECTED_DEFAULT;
}

type FailCode = "ORDER_NOT_FOUND" | "ORDER_NOT_PAYABLE" | "CARD_TOO_MANY_ATTEMPTS" | "CARD_PAYMENT_IN_PROGRESS" | "CARD_UNAVAILABLE" | "CARD_DATA_INVALID" | "CARD_PAYMENT_FAILED";
// Texto do catálogo único (shared-types/errorMessages): a tela do cliente traduz pelo código.
const fail = (status: 404 | 409 | 422 | 429 | 502, code: FailCode): CardPayResult => ({ status, body: { error: errorMessages[code].message, code } });

/**
 * Procura no provedor uma cobrança APROVADA deste pedido (mesmo valor, BRL) que ainda não está ligada a ele: a resposta de uma tentativa anterior se
 * perdeu, mas o cartão passou. Achou ⇒ liga e aplica pelo caminho do webhook. Só LEITURA no provedor (nunca cobra).
 */
export async function recoverApprovedCardCharge(gateway: StoreGateway, payment: { id: string; orderId: string; amountCents: number; storeId: string }): Promise<boolean> {
  const found = await gateway.findByExternalReference(payment.orderId);
  const approved = found.find((p) => p.status === "approved" && p.externalReference === payment.orderId && p.amountCents === payment.amountCents && p.currency === "BRL");
  if (!approved) return false;
  await prisma.payment.updateMany({ where: { id: payment.id, providerPaymentId: null }, data: { providerPaymentId: approved.providerPaymentId, paymentAccountId: gateway.accountId } });
  await paymentService.handleNotification(approved.providerPaymentId, payment.storeId);
  return true;
}

export async function payOrderWithCard(input: { storeId: string; orderId: string; card: CardPaymentInput; now?: Date }): Promise<CardPayResult> {
  const now = input.now ?? new Date();
  const order = await prisma.order.findFirst({
    where: { id: input.orderId, storeId: input.storeId },
    select: { id: true, code: true, status: true, awaitingPayment: true, store: { select: { name: true } }, payment: true },
  });
  const payment = order?.payment;
  if (!order || !payment || payment.kind !== "CARD") return fail(404, "ORDER_NOT_FOUND");
  if (payment.status === "APROVADO") return { status: 200, body: { result: "APPROVED" } };
  if (payment.providerPaymentId && (payment.status === "PENDENTE" || payment.status === "EM_ANALISE")) return { status: 200, body: { result: "PENDING" } };
  if (order.status === "CANCELADO" || !order.awaitingPayment || payment.status !== "PENDENTE" || (payment.expiresAt && payment.expiresAt <= now)) {
    return fail(409, "ORDER_NOT_PAYABLE");
  }
  if (payment.cardAttempts >= CARD_MAX_ATTEMPTS) return fail(429, "CARD_TOO_MANY_ATTEMPTS");

  // Uma tentativa por vez: quem não pega a vez recebe 409 e a tela consulta o status (a outra tentativa termina sozinha).
  const claimed = await prisma.payment.updateMany({
    where: { id: payment.id, status: "PENDENTE", providerPaymentId: null, cardAttempts: { lt: CARD_MAX_ATTEMPTS }, OR: [{ cardInFlightUntil: null }, { cardInFlightUntil: { lt: now } }] },
    data: { cardInFlightUntil: new Date(now.getTime() + IN_FLIGHT_MS), cardAttempts: { increment: 1 } },
  });
  if (claimed.count !== 1) return fail(409, "CARD_PAYMENT_IN_PROGRESS");
  const release = (data: Record<string, unknown> = {}) => prisma.payment.update({ where: { id: payment.id }, data: { cardInFlightUntil: null, lastCheckedAt: now, ...data } });

  let gateway: StoreGateway;
  let charge;
  try {
    gateway = await gatewayForStore(input.storeId);
    // A tentativa anterior terminou sem resposta (queda): antes de cobrar de novo, confere se ela passou.
    if (payment.lastRawStatus === "card:error" && (await recoverApprovedCardCharge(gateway, { ...payment, storeId: input.storeId }))) {
      await release({ lastRawStatus: "approved" });
      return { status: 200, body: { result: "APPROVED" } };
    }
    charge = await gateway.createCardPayment({
      orderId: order.id,
      amountCents: payment.amountCents, // o servidor é a fonte do valor (nunca o que o navegador mandou)
      description: `Pedido #${order.code} - ${order.store.name}`.slice(0, 120),
      token: input.card.token,
      paymentMethodId: input.card.paymentMethodId,
      issuerId: input.card.issuerId === undefined || input.card.issuerId === null ? null : String(input.card.issuerId),
      installments: input.card.installments,
      payer: { email: input.card.payer.email, ...(input.card.payer.identification ? { identification: input.card.payer.identification } : {}) },
      idempotencyKey: `card-${payment.id}-${input.card.attemptId}`,
    });
  } catch (error) {
    if (error instanceof PixUnavailableError) {
      await release();
      return fail(409, "CARD_UNAVAILABLE");
    }
    if (error instanceof CardRequestError) {
      await release({ lastRawStatus: "card:invalid" });
      return fail(422, "CARD_DATA_INVALID");
    }
    // Resultado DESCONHECIDO (rede/5xx): a próxima tentativa procura uma aprovação antes de cobrar; o webhook também liga se tiver passado.
    await release({ lastRawStatus: "card:error" });
    return fail(502, "CARD_PAYMENT_FAILED");
  }

  const mapped = mapMpStatus(charge.status);
  if (mapped === "APROVADO" || mapped === "EM_ANALISE" || mapped === "PENDENTE") {
    const card = { cardBrand: charge.brand, cardLastFour: charge.lastFour, installments: charge.installments };
    // Condicional: o webhook pode ter chegado antes e ligado a cobrança (aí só os dados do cartão entram).
    await prisma.payment.updateMany({ where: { id: payment.id, providerPaymentId: null }, data: { providerPaymentId: charge.providerPaymentId, paymentAccountId: gateway.accountId } });
    await release({ ...card, lastRawStatus: charge.status ?? null });
    // O MESMO caminho do webhook (consulta o provedor, confere valor/referência, solta o pedido com tíquete e aviso). Falhou ⇒ o webhook e o
    // job payment.verify terminam; para o cliente fica "processando" e a tela consulta o status.
    await paymentService.handleNotification(charge.providerPaymentId, input.storeId).catch(() => undefined);
    const after = await prisma.payment.findUnique({ where: { id: payment.id }, select: { status: true } });
    return { status: 200, body: { result: after?.status === "APROVADO" ? "APPROVED" : "PENDING" } };
  }

  await release({ lastRawStatus: `rejected:${charge.statusDetail ?? "unknown"}`.slice(0, 80) });
  return {
    status: 402,
    body: { error: cardRejectionMessage(charge.statusDetail), code: "CARD_REJECTED", details: { attemptsLeft: Math.max(0, CARD_MAX_ATTEMPTS - (payment.cardAttempts + 1)) } },
  };
}
