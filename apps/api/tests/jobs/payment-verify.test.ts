// S-01/S-02/S-03 — o PIX não depende só do aviso (webhook): efeitos interrompidos são reaplicados, o PIX aguardando é conferido no provedor,
// a expiração pergunta antes de cancelar e a cobrança aberta de pedido cancelado é conferida (paga ⇒ estorno; aberta ⇒ cancela de novo).
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@meucardapio/db";
import { makeApp, orderStore, registerStore, resetDb } from "../helpers";
import { paymentVerifyJob, VERIFY_EVERY_MS } from "../../src/jobs/paymentVerify";
import { paymentExpireJob } from "../../src/jobs/paymentExpire";
import { registeredJobs } from "../../src/jobs/registry";
import { JOB_LOCK_KEYS } from "../../src/jobs/lockKeys";
import { paymentService } from "../../src/modules/payments/payments.module";

vi.mock("../../src/lib/mercadopago", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../src/lib/mercadopago")>();
  return { ...original, createPixPayment: vi.fn(), getPayment: vi.fn(), cancelPayment: vi.fn(), refundPayment: vi.fn() };
});
import * as mp from "../../src/lib/mercadopago";

const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const min = (n: number) => new Date(Date.now() - n * 60_000);
const later = (ms: number) => new Date(Date.now() + ms);

describe("payment.verify + reentrega do webhook", () => {
  let app: ReturnType<typeof makeApp>;
  beforeEach(async () => {
    vi.clearAllMocks();
    vi.mocked(mp.cancelPayment).mockResolvedValue(undefined as never);
    vi.mocked(mp.refundPayment).mockResolvedValue(undefined as never);
    app = makeApp();
    await app.ready();
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
    await resetDb();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });
  const json = (r: { body: string }) => JSON.parse(r.body);

  async function loja() {
    const { cookie, response } = await registerStore(app);
    const store = json(response).store as { id: string; slug: string };
    const cat = json(await app.inject({ method: "POST", url: "/api/catalog/categories", headers: { cookie: cookie! }, payload: { name: "C" } })).category.id;
    const productId = json(await app.inject({ method: "POST", url: "/api/catalog/products", headers: { cookie: cookie! }, payload: { categoryId: cat, name: "P", priceCents: 1000 } })).product.id as string;
    return { owner: cookie!, store, productId };
  }
  type Loja = Awaited<ReturnType<typeof loja>>;
  async function pedidoPix(l: Loja, idadeMin: number) {
    const res = await app.inject({ method: "POST", url: `/stores/${l.store.slug}/orders`, payload: { type: "BALCAO", items: [{ productId: l.productId, quantity: 1 }], paymentMethod: "DINHEIRO" } });
    const orderId = json(res).orderId as string;
    await prisma.order.update({ where: { id: orderId }, data: { paymentMethod: "PIX", awaitingPayment: true } });
    const payment = await prisma.payment.create({ data: { orderId, storeId: await orderStore(orderId), providerPaymentId: `mp-${orderId}`, amountCents: 1000, createdAt: min(idadeMin) } });
    return { orderId, paymentId: payment.id, providerPaymentId: `mp-${orderId}` };
  }
  // O provedor responde este status para a cobrança (valor, moeda e referência batem).
  const provedorDiz = (status: string) =>
    vi.mocked(mp.getPayment).mockImplementation(async (id: string) => ({ providerPaymentId: id, status, externalReference: id.replace(/^mp-/, ""), amountCents: 1000, currency: "BRL" }) as never);
  const pedido = (id: string) => prisma.order.findUniqueOrThrow({ where: { id }, include: { payment: true } });
  const tiquetes = (orderId: string) => prisma.printJob.count({ where: { orderId, kind: "ORDER_KITCHEN" } });
  // Foto do meio da queda: o pagamento foi gravado como APROVADO e a transação do pedido caiu (segue "aguardando", sem tíquete).
  const efeitosInterrompidos = (paymentId: string) => prisma.payment.update({ where: { id: paymentId }, data: { status: "APROVADO", updatedAt: min(5) } });
  // O relógio do job é o real: `lastCheckedAt` é gravado com a hora real pelo mesmo caminho do webhook.
  const verificar = (now = new Date()) => paymentVerifyJob.runOnce({ now, db: prisma, log, limit: 30 });

  it("registrado no runner com lock próprio", () => {
    expect(registeredJobs.map((j) => j.name)).toContain("payment.verify");
    expect(paymentVerifyJob.lockKey).toBe(JOB_LOCK_KEYS["payment.verify"]);
  });

  it("S-01 REENTREGA: o webhook repete 'approved' depois da queda ⇒ o pedido vai para a cozinha UMA vez; a 3ª entrega não faz nada", async () => {
    const l = await loja();
    const p = await pedidoPix(l, 5);
    await efeitosInterrompidos(p.paymentId);
    provedorDiz("approved");

    expect(await paymentService.handleNotification(p.providerPaymentId)).toEqual({ applied: "APROVADO", announced: true });
    const depois = await pedido(p.orderId);
    expect(depois.awaitingPayment).toBe(false);
    expect(depois.paidAt).not.toBeNull();
    expect(await tiquetes(p.orderId)).toBe(1);

    expect(await paymentService.handleNotification(p.providerPaymentId)).toBe("NOOP");
    expect(await tiquetes(p.orderId)).toBe(1);
  });

  it("S-01 'Conferir pagamento' com o pagamento já APROVADO também conserta o pedido preso", async () => {
    const l = await loja();
    const p = await pedidoPix(l, 5);
    await efeitosInterrompidos(p.paymentId);
    const r = await app.inject({ method: "POST", url: `/api/orders/${p.orderId}/payment/check`, headers: { cookie: l.owner } });
    expect(json(r)).toEqual({ result: "PAID" });
    expect((await pedido(p.orderId)).awaitingPayment).toBe(false);
    expect(await tiquetes(p.orderId)).toBe(1);
    expect(vi.mocked(mp.getPayment)).not.toHaveBeenCalled();
  });

  it("A) efeitos presos: o job reaplica sem consultar o provedor; respeita a folga de 1 min", async () => {
    const l = await loja();
    const p = await pedidoPix(l, 5);
    await prisma.payment.update({ where: { id: p.paymentId }, data: { status: "APROVADO" } }); // acabou de mudar: dentro da folga
    await verificar();
    expect((await pedido(p.orderId)).awaitingPayment).toBe(true);

    await verificar(later(VERIFY_EVERY_MS));
    expect((await pedido(p.orderId)).awaitingPayment).toBe(false);
    expect(await tiquetes(p.orderId)).toBe(1);
    expect(vi.mocked(mp.getPayment)).not.toHaveBeenCalled();
  });

  it("A) pago e o pedido já estava CANCELADO sem estorno: o job estorna (nunca fica com o dinheiro)", async () => {
    const l = await loja();
    const p = await pedidoPix(l, 5);
    await prisma.order.update({ where: { id: p.orderId }, data: { status: "CANCELADO", canceledAt: new Date(), awaitingPayment: false } });
    await efeitosInterrompidos(p.paymentId);
    await verificar();
    expect(vi.mocked(mp.refundPayment)).toHaveBeenCalledTimes(1);
    expect((await pedido(p.orderId)).payment?.status).toBe("REEMBOLSADO");
  });

  it("B) sem webhook nenhum: o job pergunta ao provedor e o PIX pago vai para a cozinha", async () => {
    const l = await loja();
    const p = await pedidoPix(l, 5);
    provedorDiz("approved");
    await verificar();
    const depois = await pedido(p.orderId);
    expect(depois.payment?.status).toBe("APROVADO");
    expect(depois.awaitingPayment).toBe(false);
    expect(await tiquetes(p.orderId)).toBe(1);
  });

  it("B) ainda pendente: nada muda e a mesma cobrança não é consultada de novo antes de 2 min", async () => {
    const l = await loja();
    const p = await pedidoPix(l, 5);
    provedorDiz("pending");
    await verificar();
    await verificar(later(30_000));
    expect(vi.mocked(mp.getPayment)).toHaveBeenCalledTimes(1);
    expect((await pedido(p.orderId)).awaitingPayment).toBe(true);
    await verificar(later(VERIFY_EVERY_MS + 1_000));
    expect(vi.mocked(mp.getPayment)).toHaveBeenCalledTimes(2);
    // PIX recém-criado (dentro da folga) não é consultado.
    const novo = await pedidoPix(l, 0);
    await verificar(new Date());
    expect(vi.mocked(mp.getPayment)).not.toHaveBeenCalledWith(novo.providerPaymentId);
  });

  it("B) provedor fora do ar: registra, não derruba o tick e não martela (espera 2 min)", async () => {
    const l = await loja();
    const p = await pedidoPix(l, 5);
    vi.mocked(mp.getPayment).mockRejectedValue(new Error("fora do ar"));
    await expect(verificar()).resolves.toEqual({ processed: 0 });
    await verificar(later(30_000));
    expect(vi.mocked(mp.getPayment)).toHaveBeenCalledTimes(1);
    expect(log.error).toHaveBeenCalled();
    expect((await pedido(p.orderId)).status).not.toBe("CANCELADO");
  });

  it("C) pedido cancelado com a cobrança ainda aberta (o cancelamento no provedor falhou): cancela de novo", async () => {
    const l = await loja();
    const p = await pedidoPix(l, 10);
    await prisma.order.update({ where: { id: p.orderId }, data: { status: "CANCELADO", canceledAt: new Date(), awaitingPayment: false } });
    await prisma.payment.update({ where: { id: p.paymentId }, data: { lastRawStatus: "cancel_failed" } });
    provedorDiz("pending");
    await verificar();
    expect(vi.mocked(mp.cancelPayment)).toHaveBeenCalledWith(p.providerPaymentId);
    expect((await pedido(p.orderId)).payment?.status).toBe("CANCELADO");
  });

  it("C) pedido cancelado e o cliente PAGOU mesmo assim: vira estorno, o pedido não volta", async () => {
    const l = await loja();
    const p = await pedidoPix(l, 10);
    await prisma.order.update({ where: { id: p.orderId }, data: { status: "CANCELADO", canceledAt: new Date(), awaitingPayment: false } });
    provedorDiz("approved");
    await verificar();
    const depois = await pedido(p.orderId);
    expect(depois.status).toBe("CANCELADO");
    expect(vi.mocked(mp.refundPayment)).toHaveBeenCalledTimes(1);
    expect(depois.payment?.status).toBe("REEMBOLSADO");
    expect(vi.mocked(mp.cancelPayment)).not.toHaveBeenCalled();
  });

  it("S-02 expiração: pergunta ao provedor ANTES de cancelar; pago no último minuto ⇒ o pedido vai para a cozinha, não é cancelado", async () => {
    const l = await loja();
    const p = await pedidoPix(l, 40);
    provedorDiz("approved");
    await paymentExpireJob.runOnce({ now: new Date(), db: prisma, log, limit: 100 });
    const depois = await pedido(p.orderId);
    expect(depois.status).not.toBe("CANCELADO");
    expect(depois.awaitingPayment).toBe(false);
    expect(vi.mocked(mp.cancelPayment)).not.toHaveBeenCalled();
    expect(vi.mocked(mp.refundPayment)).not.toHaveBeenCalled();
  });

  it("S-02 expiração com o provedor confirmando 'pending': cancela como sempre", async () => {
    const l = await loja();
    const p = await pedidoPix(l, 40);
    provedorDiz("pending");
    await paymentExpireJob.runOnce({ now: new Date(), db: prisma, log, limit: 100 });
    expect((await pedido(p.orderId)).status).toBe("CANCELADO");
    expect(vi.mocked(mp.cancelPayment)).toHaveBeenCalledTimes(1);
  });
});
