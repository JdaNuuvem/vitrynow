// S-05/C2 — pedido da vitrine com Idempotency-Key: a resposta se perde na rede, o cliente reenvia e recebe o MESMO pedido (nunca dois na cozinha).
// C11 — o cabeçalho do captcha passa no preflight do CORS.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@meucardapio/db";
import { FakePixGateway } from "../src/modules/storePayments/gateway";
import { MAX_PENDING_PER_PHONE } from "../src/routes/storefront";
import { connectPixAccount, makeApp, registerStore, resetDb } from "./helpers";

describe("pedido da vitrine idempotente (S-05/C2)", () => {
  let app: ReturnType<typeof makeApp>;
  beforeEach(async () => {
    vi.clearAllMocks();
    FakePixGateway.reset();
    app = makeApp();
    await app.ready();
  });
  afterEach(async () => {
    await app.close();
    await resetDb();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  const json = (r: { body: string }) => JSON.parse(r.body);
  let seq = 0;
  async function loja(opts: { pix?: boolean } = {}) {
    seq += 1;
    const { cookie, response } = await registerStore(app, { slug: `idem-${seq}-${Date.now() % 100000}`, code: `I${seq}`, pix: false });
    const { id: storeId, slug } = json(response).store as { id: string; slug: string };
    const category = json(await app.inject({ method: "POST", url: "/api/catalog/categories", headers: { cookie: cookie! }, payload: { name: "X" } })).category.id;
    const productId = json(await app.inject({ method: "POST", url: "/api/catalog/products", headers: { cookie: cookie! }, payload: { categoryId: category, name: "P", priceCents: 2000 } })).product.id as string;
    if (opts.pix) await connectPixAccount(storeId, `vendedor-idem-${seq}`);
    return { cookie: cookie!, storeId, slug, productId };
  }
  type Loja = Awaited<ReturnType<typeof loja>>;
  const corpo = (l: Loja, extra: Record<string, unknown> = {}) => ({ type: "BALCAO", items: [{ productId: l.productId, quantity: 1 }], paymentMethod: "DINHEIRO", ...extra });
  const enviar = (l: Loja, key: string | undefined, payload: Record<string, unknown>) =>
    app.inject({ method: "POST", url: `/stores/${l.slug}/orders`, headers: key === undefined ? {} : { "idempotency-key": key }, payload });
  const pedidosDa = (l: Loja) => prisma.order.count({ where: { storeId: l.storeId } });

  it("mesma chave + mesmo corpo: 201 e depois 200 com o MESMO pedido e o MESMO token (que acompanha o pedido); 1 pedido só", async () => {
    const l = await loja();
    const primeira = await enviar(l, "chave-0001", corpo(l));
    expect(primeira.statusCode).toBe(201);
    const repetida = await enviar(l, "chave-0001", corpo(l));
    expect(repetida.statusCode).toBe(200);
    const [a, b] = [json(primeira), json(repetida)];
    expect([b.orderId, b.code, b.token, b.totalCents]).toEqual([a.orderId, a.code, a.token, a.totalCents]);
    expect(b.replay).toBe(true);
    expect(await pedidosDa(l)).toBe(1);
    const tracking = await app.inject({ method: "GET", url: `/stores/${l.slug}/orders/${a.orderId}/tracking`, headers: { "x-order-token": b.token } });
    expect(tracking.statusCode).toBe(200);
  });

  it("mesma chave + corpo DIFERENTE: 409 sem nenhum dado do pedido (rota pública)", async () => {
    const l = await loja();
    await enviar(l, "chave-0002", corpo(l));
    const outra = await enviar(l, "chave-0002", corpo(l, { notes: "sem cebola" }));
    expect(outra.statusCode).toBe(409);
    expect(json(outra).code).toBe("IDEMPOTENCY_KEY_REUSED");
    expect(Object.keys(json(outra)).sort()).toEqual(["code", "error"]); // nada de orderId, número do pedido ou token
    expect(await pedidosDa(l)).toBe(1);
  });

  it("chave malformada ⇒ 400; sem chave, segue como antes (dois envios = dois pedidos)", async () => {
    const l = await loja();
    expect(json(await enviar(l, "curta", corpo(l))).code).toBe("IDEMPOTENCY_KEY_INVALID");
    await enviar(l, undefined, corpo(l));
    await enviar(l, undefined, corpo(l));
    expect(await pedidosDa(l)).toBe(2);
  });

  it("a repetição passa mesmo com a loja fechada agora e com o teto de pendentes do telefone atingido (não é pedido novo)", async () => {
    const l = await loja();
    const telefone = { customerPhone: "11999990000", customerName: "Cliente" };
    for (let i = 0; i < MAX_PENDING_PER_PHONE; i += 1) expect((await enviar(l, `chave-tel-${i}`, corpo(l, telefone))).statusCode).toBe(201);
    expect((await enviar(l, "chave-tel-nova", corpo(l, telefone))).statusCode).toBe(429);
    await prisma.store.update({ where: { id: l.storeId }, data: { acceptingOrders: false } });
    expect((await enviar(l, "chave-tel-2", corpo(l, telefone))).statusCode).toBe(200);
    expect(await pedidosDa(l)).toBe(MAX_PENDING_PER_PHONE);
  });

  it("duas tentativas AO MESMO TEMPO com a mesma chave: um pedido só, as duas respostas apontam para ele", async () => {
    const l = await loja();
    const [r1, r2] = await Promise.all([enviar(l, "chave-corrida", corpo(l)), enviar(l, "chave-corrida", corpo(l))]);
    expect([r1.statusCode, r2.statusCode].sort()).toEqual([200, 201]);
    expect(json(r1).orderId).toBe(json(r2).orderId);
    expect(await pedidosDa(l)).toBe(1);
  });

  it("PIX: a repetição devolve o MESMO copia e cola; o provedor cobra uma vez só", async () => {
    const l = await loja({ pix: true });
    const primeira = await enviar(l, "chave-pix-1", corpo(l, { paymentMethod: "PIX" }));
    expect(primeira.statusCode).toBe(201);
    const repetida = await enviar(l, "chave-pix-1", corpo(l, { paymentMethod: "PIX" }));
    expect(repetida.statusCode).toBe(200);
    expect(json(repetida).payment.pixQrCode).toBe(json(primeira).payment.pixQrCode);
    expect(await prisma.payment.count({ where: { storeId: l.storeId } })).toBe(1);
  });

  it("pedido já CANCELADO: a repetição avisa (409 ORDER_CANCELED) em vez de devolver um pedido morto", async () => {
    const l = await loja();
    const { orderId } = json(await enviar(l, "chave-cancel", corpo(l)));
    await prisma.order.update({ where: { id: orderId }, data: { status: "CANCELADO", canceledAt: new Date() } });
    const r = await enviar(l, "chave-cancel", corpo(l));
    expect([r.statusCode, json(r).code]).toEqual([409, "ORDER_CANCELED"]);
  });

  it("C11: o preflight do CORS aceita o cabeçalho do captcha e o da idempotência", async () => {
    const r = await app.inject({
      method: "OPTIONS",
      url: "/stores/loja/orders",
      headers: { origin: "http://localhost:3000", "access-control-request-method": "POST", "access-control-request-headers": "x-captcha-token,idempotency-key,content-type" },
    });
    expect(r.statusCode).toBeLessThan(300);
    const allowed = String(r.headers["access-control-allow-headers"]).toLowerCase();
    expect(allowed).toContain("x-captcha-token");
    expect(allowed).toContain("idempotency-key");
  });
});
