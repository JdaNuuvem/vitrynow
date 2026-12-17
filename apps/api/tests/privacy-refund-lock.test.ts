// LGPD × estorno: `Order.refundLockedAt` é "estorno EM CURSO". Concluído o estorno, a trava sai, e o titular pode ser anonimizado;
// enquanto o dinheiro não voltou, continua bloqueando. Tudo pelo caminho real (cardápio → webhook → cancelar no painel → anonimizar).
import { createHmac } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@meucardapio/db";
import { makeApp, registerStore, resetDb, useMockedProvider } from "./helpers";

vi.mock("../src/lib/mercadopago", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/mercadopago")>();
  return { ...original, createPixPayment: vi.fn(), getPayment: vi.fn(), cancelPayment: vi.fn(), refundPayment: vi.fn() };
});
import * as mp from "../src/lib/mercadopago";
const createPix = vi.mocked(mp.createPixPayment);
const getPayment = vi.mocked(mp.getPayment);
const refundPayment = vi.mocked(mp.refundPayment);

const PHONE = "11987654321";

describe("privacidade × trava do estorno (refundLockedAt)", { timeout: 60_000 }, () => {
  let app: ReturnType<typeof makeApp>;
  beforeEach(async () => {
    process.env.PRIVACY_HASH_SALT = "sal-de-teste-0123456789";
    process.env.PRIVACY_ACTIONS_ENABLED = "true";
    useMockedProvider(mp);
    vi.resetAllMocks();
    refundPayment.mockResolvedValue(undefined);
    app = makeApp();
    await app.ready();
  });
  afterEach(async () => {
    delete process.env.PRIVACY_ACTIONS_ENABLED;
    delete process.env.PRIVACY_HASH_SALT;
    await app.close();
    await resetDb();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  const json = (r: { body: string }) => JSON.parse(r.body);
  let seq = 0;

  async function setup() {
    const { cookie, response } = await registerStore(app);
    const { id: storeId, slug } = json(response).store;
    const headers = { cookie: cookie! };
    const categoryId = json(await app.inject({ method: "POST", url: "/api/catalog/categories", headers, payload: { name: "X" } })).category.id;
    const productId = json(await app.inject({ method: "POST", url: "/api/catalog/products", headers, payload: { categoryId, name: "P", priceCents: 1000 } })).product.id;
    return { headers, storeId: storeId as string, slug: slug as string, productId: productId as string };
  }
  type Ctx = Awaited<ReturnType<typeof setup>>;

  async function pixOrder(ctx: Ctx) {
    const providerPaymentId = `mp-lock-${Date.now()}-${seq++}`;
    createPix.mockResolvedValueOnce({ providerPaymentId, status: "pending", pixQrCode: "0002", pixQrCodeBase64: "AA", expiresAt: new Date(Date.now() + 1_800_000) });
    const res = await app.inject({
      method: "POST",
      url: `/stores/${ctx.slug}/orders`,
      payload: { type: "BALCAO", items: [{ productId: ctx.productId, quantity: 1 }], paymentMethod: "PIX", customerName: "Maria Silva", customerPhone: PHONE },
    });
    expect(res.statusCode, res.body).toBe(201);
    return { orderId: json(res).orderId as string, providerPaymentId };
  }

  async function aprovar(p: { orderId: string; providerPaymentId: string }) {
    getPayment.mockResolvedValue({ providerPaymentId: p.providerPaymentId, status: "approved", externalReference: p.orderId, amountCents: 1000, currency: "BRL" } as never);
    const ts = String(Date.now());
    const requestId = `req-lock-${seq++}`;
    const v1 = createHmac("sha256", "test-webhook-secret").update(`id:${p.providerPaymentId.toLowerCase()};request-id:${requestId};ts:${ts};`).digest("hex");
    const res = await app.inject({
      method: "POST",
      url: "/api/payments/webhook",
      headers: { "x-signature": `ts=${ts},v1=${v1}`, "x-request-id": requestId },
      payload: { type: "payment", data: { id: p.providerPaymentId } },
    });
    expect(res.statusCode, res.body).toBe(200);
  }

  const cancelar = (ctx: Ctx, id: string) => app.inject({ method: "POST", url: `/api/orders/${id}/cancel`, headers: ctx.headers, payload: { reason: { code: "ITEM_EM_FALTA" } } });
  const preview = async (ctx: Ctx) => json(await app.inject({ method: "POST", url: "/api/privacy/anonymize/preview", headers: ctx.headers, payload: { phone: PHONE } }));
  const anonimizar = (ctx: Ctx) =>
    app.inject({ method: "POST", url: "/api/privacy/anonymize", headers: ctx.headers, payload: { phone: PHONE, reason: "HOLDER_REQUEST", expectedOrders: 1, currentPassword: "senha12345" } });
  const pedido = (id: string) => prisma.order.findUniqueOrThrow({ where: { id }, include: { payment: true } });
  const estado = async (id: string) => {
    const o = await pedido(id);
    return `${o.status}/${o.payment?.status}`;
  };

  async function anonimizado(ctx: Ctx, id: string) {
    expect(await preview(ctx)).toMatchObject({ orders: 1, blocked: false, blockers: [] });
    const res = await anonimizar(ctx);
    expect(res.statusCode, res.body).toBe(200);
    expect(await pedido(id)).toMatchObject({ customerName: null, customerPhone: null });
  }

  it("Pix aprovado, cancelado com estorno concluído: a trava sai junto e o titular é anonimizado", async () => {
    const ctx = await setup();
    const pix = await pixOrder(ctx);
    await aprovar(pix);
    expect((await cancelar(ctx, pix.orderId)).statusCode).toBe(200);
    expect(await estado(pix.orderId)).toBe("CANCELADO/REEMBOLSADO");
    expect((await pedido(pix.orderId)).refundLockedAt).toBeNull();
    await anonimizado(ctx, pix.orderId);
  });

  it("enquanto o provedor não devolveu, a trava fica e BLOQUEIA; a nova tentativa que dá certo libera", async () => {
    const ctx = await setup();
    const pix = await pixOrder(ctx);
    await aprovar(pix);
    refundPayment.mockRejectedValueOnce(new Error("timeout")); // e a consulta seguinte ainda diz "approved"
    expect((await cancelar(ctx, pix.orderId)).statusCode).toBe(202);
    expect(await estado(pix.orderId)).toBe("PENDENTE/ESTORNO_PENDENTE");
    expect((await pedido(pix.orderId)).refundLockedAt).not.toBeNull();
    expect(await preview(ctx)).toMatchObject({ blocked: true, blockers: [{ reason: "REFUND_PENDING" }] });
    expect((await anonimizar(ctx)).statusCode).toBe(409);
    expect((await pedido(pix.orderId)).customerPhone).not.toBeNull();

    expect((await app.inject({ method: "POST", url: `/api/orders/${pix.orderId}/refund/retry`, headers: ctx.headers })).statusCode).toBe(200);
    expect(await estado(pix.orderId)).toBe("CANCELADO/REEMBOLSADO");
    expect((await pedido(pix.orderId)).refundLockedAt).toBeNull();
    await anonimizado(ctx, pix.orderId);
  });

  it("Pix pago DEPOIS de o pedido ser cancelado (estorno automático): a trava também sai", async () => {
    const ctx = await setup();
    const pix = await pixOrder(ctx);
    expect((await cancelar(ctx, pix.orderId)).statusCode).toBe(200);
    await aprovar(pix);
    expect(refundPayment).toHaveBeenCalledTimes(1);
    expect(await estado(pix.orderId)).toBe("CANCELADO/REEMBOLSADO");
    expect((await pedido(pix.orderId)).refundLockedAt).toBeNull();
    await anonimizado(ctx, pix.orderId);
  });

  it("CONCILIAÇÃO (dinheiro voltou, pedido ficou Concluído): a trava FICA e impede reabrir o pedido, mas não prende o titular", async () => {
    const ctx = await setup();
    const pix = await pixOrder(ctx);
    await aprovar(pix);
    // Durante a chamada ao provedor, algo fora do fluxo conclui o pedido. Mesa sem `paidAt` é o caso em que o desfazer da entrega valeria.
    refundPayment.mockImplementationOnce(async () => {
      const data = { orderId: pix.orderId, storeId: ctx.storeId, kind: "ADVANCE" as const };
      await prisma.orderStatusHistory.create({ data: { ...data, status: "PRONTO" } });
      await prisma.orderStatusHistory.create({ data: { ...data, status: "CONCLUIDO" } });
      await prisma.order.update({ where: { id: pix.orderId }, data: { status: "CONCLUIDO", type: "MESA", paidAt: null } });
    });
    expect((await cancelar(ctx, pix.orderId)).statusCode).toBe(200);
    expect(await estado(pix.orderId)).toBe("CONCLUIDO/REEMBOLSADO");
    const o = await pedido(pix.orderId);
    expect(o.payment?.reconcileNote).toContain("CONCLUIDO");
    expect(o.refundLockedAt).not.toBeNull();

    const desfazer = await app.inject({ method: "POST", url: `/api/orders/${pix.orderId}/undo`, headers: ctx.headers, payload: { reason: { code: "TOQUE_ERRADO" } } });
    expect(desfazer.statusCode, desfazer.body).toBe(409);
    expect(json(desfazer).code).toBe("ORDER_STATE_CHANGED"); // barrado pela TRAVA, não por outra regra
    expect(await estado(pix.orderId)).toBe("CONCLUIDO/REEMBOLSADO"); // nunca ativo com o dinheiro devolvido

    await anonimizado(ctx, pix.orderId);
  });

  it("estorno ENCERRADO pelo dono (\"Encerrar sem estorno\"): bloqueia até encerrar; depois não está mais em curso e o titular é anonimizado", async () => {
    const ctx = await setup();
    const pix = await pixOrder(ctx);
    await aprovar(pix);
    refundPayment.mockRejectedValue(new Error("recusado"));
    expect((await cancelar(ctx, pix.orderId)).statusCode).toBe(202);
    await prisma.payment.update({ where: { orderId: pix.orderId }, data: { refundAttempts: 99 } }); // passou do teto automático: "estorno preso"
    expect(await preview(ctx)).toMatchObject({ blocked: true, blockers: [{ reason: "REFUND_PENDING" }] });

    const encerrar = await app.inject({ method: "POST", url: `/api/orders/${pix.orderId}/refund/abandon`, headers: ctx.headers, payload: { code: "ACERTADO_COM_CLIENTE" } });
    expect(encerrar.statusCode, encerrar.body).toBe(200);
    expect(await estado(pix.orderId)).toBe("CANCELADO/ESTORNO_PENDENTE"); // encerrar não finge que o dinheiro voltou
    await anonimizado(ctx, pix.orderId);
    expect((await pedido(pix.orderId)).payment).toMatchObject({ status: "ESTORNO_PENDENTE", refundAbandonCode: "ACERTADO_COM_CLIENTE" }); // o registro financeiro fica
  });

  it("pedido estornado ANTES da correção (trava que sobrou no banco) não prende o titular", async () => {
    const ctx = await setup();
    const pix = await pixOrder(ctx);
    await aprovar(pix);
    expect((await cancelar(ctx, pix.orderId)).statusCode).toBe(200);
    await prisma.order.update({ where: { id: pix.orderId }, data: { refundLockedAt: new Date(Date.now() - 30 * 24 * 3_600_000) } });
    await anonimizado(ctx, pix.orderId);
  });
});
