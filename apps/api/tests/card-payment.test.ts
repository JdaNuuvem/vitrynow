// CARTÃO DE CRÉDITO ONLINE (Mercado Pago, conta DA LOJA): pedido nasce aguardando pagamento -> o navegador manda o token do cartão ->
// aprovado solta o pedido pelo caminho do webhook; recusado mantém o pedido aguardando e deixa tentar outro cartão (até 5 vezes).
// O provedor é o gateway FAKE (o token decide: fake-card-approved / fake-card-rejected:<detalhe> / fake-card-invalid / fake-card-in-process).
import { createHmac, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { CARD_MAX_ATTEMPTS } from "@meucardapio/shared-types";
import { paymentExpireJob } from "../src/jobs/paymentExpire";
import { FakePixGateway, setGatewayMaker } from "../src/modules/storePayments/gateway";
import { makeApp, registerStore, resetDb } from "./helpers";

const silent = { info: () => {}, warn: () => {}, error: () => {} };

describe("cartão de crédito online (Mercado Pago da loja)", { timeout: 60_000 }, () => {
  let app: ReturnType<typeof makeApp>;
  beforeEach(async () => {
    FakePixGateway.reset();
    setGatewayMaker();
    app = makeApp();
    await app.ready();
  }, 60_000);
  afterEach(async () => {
    setGatewayMaker();
    await app.close();
    await resetDb();
  }, 60_000);
  afterAll(async () => {
    await prisma.$disconnect();
  });

  const json = (r: { body: string }) => JSON.parse(r.body);

  async function loja({ card = true } = {}) {
    const { cookie, response } = await registerStore(app);
    const store = json(response).store as { id: string; slug: string };
    // A chave pública chega no OAuth; a conta fake de registerStore nasce sem ela (como contas ligadas antes do cartão).
    if (card) await prisma.paymentAccount.updateMany({ where: { storeId: store.id }, data: { publicKey: "TEST-public-key-loja" } });
    const cat = json(await app.inject({ method: "POST", url: "/api/catalog/categories", headers: { cookie: cookie! }, payload: { name: "X" } })).category.id;
    const productId = json(await app.inject({ method: "POST", url: "/api/catalog/products", headers: { cookie: cookie! }, payload: { categoryId: cat, name: "P", priceCents: 2590 } })).product.id as string;
    return { cookie: cookie!, store, productId };
  }
  type Ctx = Awaited<ReturnType<typeof loja>>;

  const order = (ctx: Ctx, extra: Record<string, unknown> = { paymentMethod: "CREDITO", payOnline: true }) =>
    app.inject({ method: "POST", url: `/stores/${ctx.store.slug}/orders`, payload: { type: "BALCAO", customerName: "Ana", items: [{ productId: ctx.productId, quantity: 1 }], ...extra } });

  async function cardOrder(ctx: Ctx) {
    const res = await order(ctx);
    expect(res.statusCode).toBe(201);
    return json(res) as { orderId: string; token: string; totalCents: number; payment: { kind: string; publicKey: string; amountCents: number; expiresAt: string } };
  }

  const pay = (ctx: Ctx, created: { orderId: string; token: string }, token = "fake-card-approved", extra: Record<string, unknown> = {}) =>
    app.inject({
      method: "POST",
      url: `/stores/${ctx.store.slug}/orders/${created.orderId}/card-payment`,
      headers: { "x-order-token": created.token },
      payload: { attemptId: randomUUID(), token, paymentMethodId: "visa", issuerId: "25", installments: 1, payer: { email: "ana@example.com", identification: { type: "CPF", number: "12345678909" } }, ...extra },
    });

  const status = (ctx: Ctx, created: { orderId: string; token: string }) =>
    app.inject({ method: "GET", url: `/stores/${ctx.store.slug}/orders/${created.orderId}/payment-status`, headers: { "x-order-token": created.token } });

  it("o cardápio só oferece cartão quando a conta da loja tem a chave pública", async () => {
    const ctx = await loja({ card: false });
    const menu = async () => json(await app.inject({ method: "GET", url: `/stores/${ctx.store.slug}/menu` })).store.payment;
    expect(await menu()).toMatchObject({ pixAvailable: true, cardAvailable: false });
    const closed = await order(ctx);
    expect(closed.statusCode).toBe(409);
    expect(json(closed).code).toBe("CARD_UNAVAILABLE");
    expect(await prisma.order.count()).toBe(0);

    await prisma.paymentAccount.updateMany({ where: { storeId: ctx.store.id }, data: { publicKey: "TEST-public-key-loja" } });
    expect(await menu()).toMatchObject({ cardAvailable: true });
  });

  it("payOnline só vale para cartão de crédito", async () => {
    const ctx = await loja();
    const res = await order(ctx, { paymentMethod: "PIX", payOnline: true });
    expect(res.statusCode).toBe(400);
  });

  it("aprovado: o pedido sai de 'aguardando pagamento' com bandeira e final do cartão; o valor é o do servidor", async () => {
    const ctx = await loja();
    const created = await cardOrder(ctx);
    expect(created.payment).toMatchObject({ kind: "CARD", publicKey: "TEST-public-key-loja", amountCents: created.totalCents });
    const before = await prisma.order.findUniqueOrThrow({ where: { id: created.orderId }, include: { payment: true } });
    expect(before.awaitingPayment).toBe(true);
    expect(before.payment).toMatchObject({ kind: "CARD", status: "PENDENTE", providerPaymentId: null });

    // sem o token do pedido: igual a pedido inexistente
    const stranger = await app.inject({ method: "POST", url: `/stores/${ctx.store.slug}/orders/${created.orderId}/card-payment`, payload: { attemptId: randomUUID(), token: "fake-card-approved", paymentMethodId: "visa", installments: 1, payer: { email: "a@b.co" } } });
    expect(stranger.statusCode).toBe(404);

    const res = await pay(ctx, created, "fake-card-approved", { amountCents: 1 }); // valor do navegador é ignorado
    expect(res.statusCode).toBe(200);
    expect(json(res)).toEqual({ result: "APPROVED" });

    const after = await prisma.order.findUniqueOrThrow({ where: { id: created.orderId }, include: { payment: true } });
    expect(after.awaitingPayment).toBe(false);
    expect(after.paymentMethod).toBe("CREDITO");
    expect(after.payment).toMatchObject({ status: "APROVADO", cardBrand: "visa", cardLastFour: "4242", installments: 1, cardAttempts: 1, cardInFlightUntil: null });
    expect(FakePixGateway.peek(after.payment!.providerPaymentId!)).toMatchObject({ amountCents: created.totalCents });
    expect(json(await status(ctx, created))).toMatchObject({ paymentKind: "CARD", paymentStatus: "APROVADO", terminal: true });

    // tentar de novo depois de aprovado não cobra outra vez
    expect(json(await pay(ctx, created))).toEqual({ result: "APPROVED" });
    expect((await prisma.payment.findUniqueOrThrow({ where: { orderId: created.orderId } })).cardAttempts).toBe(1);
  });

  it("recusado: frase para o cliente, o pedido continua aguardando e outro cartão aprova", async () => {
    const ctx = await loja();
    const created = await cardOrder(ctx);
    const rejected = await pay(ctx, created, "fake-card-rejected:cc_rejected_insufficient_amount");
    expect(rejected.statusCode).toBe(402);
    expect(json(rejected)).toEqual({ code: "CARD_REJECTED", error: "O cartão não tem limite suficiente. Use outro cartão ou pague com Pix.", details: { attemptsLeft: CARD_MAX_ATTEMPTS - 1 } });
    const unknownDetail = await pay(ctx, created, "fake-card-rejected:cc_rejected_algo_novo");
    expect(json(unknownDetail).error).toBe("O banco recusou o pagamento. Use outro cartão ou pague com Pix.");

    const row = await prisma.payment.findUniqueOrThrow({ where: { orderId: created.orderId } });
    expect(row).toMatchObject({ status: "PENDENTE", providerPaymentId: null, cardAttempts: 2 });
    expect(json(await status(ctx, created))).toMatchObject({ paymentStatus: "PENDENTE", terminal: false });

    expect(json(await pay(ctx, created))).toEqual({ result: "APPROVED" });
  });

  it(`no máximo ${CARD_MAX_ATTEMPTS} tentativas por pedido`, async () => {
    const ctx = await loja();
    const created = await cardOrder(ctx);
    for (let i = 0; i < CARD_MAX_ATTEMPTS; i += 1) expect((await pay(ctx, created, "fake-card-rejected")).statusCode).toBe(402);
    const blocked = await pay(ctx, created);
    expect(blocked.statusCode).toBe(429);
    expect(json(blocked).code).toBe("CARD_TOO_MANY_ATTEMPTS");
  });

  it("dados inválidos: 400 no formato e 422 quando o provedor recusa o token", async () => {
    const ctx = await loja();
    const created = await cardOrder(ctx);
    const malformed = await pay(ctx, created, "x");
    expect(malformed.statusCode).toBe(400);
    const invalid = await pay(ctx, created, "fake-card-invalid");
    expect(invalid.statusCode).toBe(422);
    expect(json(invalid).code).toBe("CARD_DATA_INVALID");
    expect((await prisma.payment.findUniqueOrThrow({ where: { orderId: created.orderId } })).cardInFlightUntil).toBeNull();
  });

  it("em análise: responde PENDING e o pedido segue aguardando até o provedor decidir", async () => {
    const ctx = await loja();
    const created = await cardOrder(ctx);
    const res = await pay(ctx, created, "fake-card-in-process");
    expect(json(res)).toEqual({ result: "PENDING" });
    const row = await prisma.payment.findUniqueOrThrow({ where: { orderId: created.orderId } });
    expect(row.providerPaymentId).toBeTruthy();
    expect((await prisma.order.findUniqueOrThrow({ where: { id: created.orderId } })).awaitingPayment).toBe(true);
    // outra tentativa não cobra de novo enquanto a primeira está em análise
    expect(json(await pay(ctx, created))).toEqual({ result: "PENDING" });
    expect((await prisma.payment.findUniqueOrThrow({ where: { orderId: created.orderId } })).cardAttempts).toBe(1);
  });

  // O cartão passou, mas a resposta se perdeu (queda de rede): a próxima tentativa acha a aprovação ANTES de cobrar de novo.
  function loseNextCardResponse() {
    let lose = true;
    setGatewayMaker(({ owner }) => {
      const fake = new FakePixGateway(owner);
      return Object.assign(Object.create(fake) as FakePixGateway, {
        createCardPayment: async (input: Parameters<FakePixGateway["createCardPayment"]>[0]) => {
          const charge = await fake.createCardPayment(input);
          if (lose) {
            lose = false;
            throw new Error("socket hang up");
          }
          return charge;
        },
      });
    });
  }

  it("resposta perdida: 502, e a tentativa seguinte liga a cobrança aprovada sem cobrar duas vezes", async () => {
    const ctx = await loja();
    const created = await cardOrder(ctx);
    loseNextCardResponse();
    const lost = await pay(ctx, created);
    expect(lost.statusCode).toBe(502);
    expect(json(lost).code).toBe("CARD_PAYMENT_FAILED");

    expect(json(await pay(ctx, created, "fake-card-rejected"))).toEqual({ result: "APPROVED" }); // nem chega a cobrar o novo cartão
    const row = await prisma.payment.findUniqueOrThrow({ where: { orderId: created.orderId } });
    expect(row.status).toBe("APROVADO");
    expect(row.cardAttempts).toBe(2);
  });

  it("resposta perdida e o cliente foi embora: o job de expiração acha a aprovação em vez de cancelar", async () => {
    const ctx = await loja();
    const created = await cardOrder(ctx);
    loseNextCardResponse();
    expect((await pay(ctx, created)).statusCode).toBe(502);

    await paymentExpireJob.runOnce({ now: new Date(Date.now() + 31 * 60_000), db: prisma, log: silent, limit: 100 });
    const after = await prisma.order.findUniqueOrThrow({ where: { id: created.orderId }, include: { payment: true } });
    expect(after.status).not.toBe("CANCELADO");
    expect(after.payment?.status).toBe("APROVADO");
  });

  it("sem nenhuma tentativa, o pedido de cartão vence como o Pix", async () => {
    const ctx = await loja();
    const created = await cardOrder(ctx);
    await paymentExpireJob.runOnce({ now: new Date(Date.now() + 31 * 60_000), db: prisma, log: silent, limit: 100 });
    expect((await prisma.order.findUniqueOrThrow({ where: { id: created.orderId } })).status).toBe("CANCELADO");
    const late = await pay(ctx, created);
    expect(late.statusCode).toBe(409);
    expect(json(late).code).toBe("ORDER_NOT_PAYABLE");
  });

  it("webhook: o id assinado é o da URL (data.id); corpo com outro id é recusado", async () => {
    const ts = String(Date.now());
    const requestId = "req-card";
    const v1 = createHmac("sha256", "test-webhook-secret").update(`id:mp-1;request-id:${requestId};ts:${ts};`).digest("hex");
    const res = await app.inject({
      method: "POST",
      url: "/api/payments/webhook?data.id=mp-1&type=payment",
      headers: { "x-signature": `ts=${ts},v1=${v1}`, "x-request-id": requestId },
      payload: { type: "payment", data: { id: "mp-2" } },
    });
    expect(res.statusCode).toBe(401);
  });
});
