// P16 (auditoria de exceções, E16): cancelar pedido pago "à mão" registra a devolução. Dinheiro recebido no caixa aberto vira
// DEVOLUCAO nesse caixa (entrou e saiu, o esperado não muda); cartão, Pix pela chave e vale ficam como "devolver ao cliente".
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { makeApp, registerStore, resetDb } from "./helpers";

describe("P16 — devolução registrada ao cancelar pedido pago", () => {
  let app: ReturnType<typeof makeApp>;
  beforeEach(async () => {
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
  const H = 3600_000;

  async function loja(opts: { caixaAbertoHaHoras?: number | null } = {}) {
    const { cookie, response } = await registerStore(app);
    const store = json(response).store as { id: string; slug: string };
    const cat = json(await app.inject({ method: "POST", url: "/api/catalog/categories", headers: { cookie: cookie! }, payload: { name: "C" } })).category.id;
    const productId = json(await app.inject({ method: "POST", url: "/api/catalog/products", headers: { cookie: cookie! }, payload: { categoryId: cat, name: "P", priceCents: 4000 } })).product.id as string;
    const user = await prisma.user.findFirstOrThrow({ where: { storeId: store.id } });
    const horas = opts.caixaAbertoHaHoras === undefined ? 2 : opts.caixaAbertoHaHoras;
    const caixa = horas === null ? null : await prisma.cashSession.create({ data: { storeId: store.id, openedByUserId: user.id, openingBalanceCents: 0, openedAt: new Date(Date.now() - horas * H) } });
    return { owner: cookie!, store, productId, caixa };
  }
  async function pedido(c: Awaited<ReturnType<typeof loja>>, paymentMethod: string, paidHoursAgo: number | null = 0.5) {
    const res = await app.inject({ method: "POST", url: `/stores/${c.store.slug}/orders`, payload: { type: "BALCAO", items: [{ productId: c.productId, quantity: 1 }], paymentMethod } });
    expect(res.statusCode, res.body).toBe(201);
    const orderId = json(res).orderId as string;
    await prisma.order.update({ where: { id: orderId }, data: { status: "CONFIRMADO", paidAt: paidHoursAgo === null ? null : new Date(Date.now() - paidHoursAgo * H) } });
    return orderId;
  }
  async function staffCookie(owner: string) {
    const email = `staff-${Math.random().toString(36).slice(2, 8)}@t.com`;
    await app.inject({ method: "POST", url: "/api/users", headers: { cookie: owner }, payload: { email, password: "provisoria1" } });
    const login = await app.inject({ method: "POST", url: "/auth/login", payload: { email, password: "provisoria1" } });
    return (login.headers["set-cookie"] as string).split(";")[0]!;
  }
  const cancelar = (cookie: string, orderId: string) =>
    app.inject({ method: "POST", url: `/api/orders/${orderId}/cancel`, headers: { cookie }, payload: { reason: { code: "ITEM_EM_FALTA" } } });
  const devolucoes = (storeId: string) => prisma.cashMovement.findMany({ where: { type: "DEVOLUCAO", cashSession: { storeId } } });
  const auditoria = (orderId: string) => prisma.auditLog.findMany({ where: { targetId: orderId, action: "order.paid_return" } });
  const detalhe = async (cookie: string, orderId: string) => json(await app.inject({ method: "GET", url: `/api/orders/${orderId}`, headers: { cookie } })).order;

  it("dinheiro recebido no caixa aberto: DEVOLUCAO nesse caixa, com quem; entrou e saiu (esperado igual); o detalhe mostra 'no caixa'", async () => {
    const c = await loja();
    const id = await pedido(c, "DINHEIRO");
    const staff = await staffCookie(c.owner);
    const r = await cancelar(staff, id);
    expect(r.statusCode, r.body).toBe(200);

    const d = await devolucoes(c.store.id);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ cashSessionId: c.caixa!.id, amountCents: 4000, reason: "DEVOLUCAO_CLIENTE", createdByRole: "STAFF" });
    expect(d[0]!.createdByUserId).toBeTruthy();
    expect((await prisma.order.findUniqueOrThrow({ where: { id } })).cashRefundMovementId).toBe(d[0]!.id);

    const [a] = await auditoria(id);
    expect(a?.metadata).toEqual({ method: "DINHEIRO", amountCents: 4000, inCash: true, reason: "ITEM_EM_FALTA" });

    const cur = json(await app.inject({ method: "GET", url: "/api/cashier/current", headers: { cookie: c.owner } }));
    expect(cur.summary).toMatchObject({ cashSalesCents: 4000, exitsCents: 4000, expectedCents: 0 });
    expect((await detalhe(c.owner, id)).cancel.paidReturn).toEqual({ method: "DINHEIRO", amountCents: 4000, inCash: true });

    // repetir o cancelamento não cria outra devolução
    expect((await cancelar(c.owner, id)).statusCode).toBe(409);
    expect(await devolucoes(c.store.id)).toHaveLength(1);
  });

  it("cartão, Pix pela chave e vale: nada na gaveta; fica 'devolver ao cliente' no pedido e na auditoria", async () => {
    const c = await loja();
    for (const method of ["CREDITO", "PIX", "VR"] as const) {
      // Pix pela chave da loja = sem cobrança online (a loja marca "Pix recebido"); a vitrine com Pix criaria a cobrança, então troca aqui.
      const id = await pedido(c, "CREDITO");
      await prisma.order.update({ where: { id }, data: { paymentMethod: method } });
      expect((await cancelar(c.owner, id)).statusCode).toBe(200);
      expect((await auditoria(id))[0]?.metadata).toEqual({ method, amountCents: 4000, inCash: false, reason: "ITEM_EM_FALTA" });
      expect((await detalhe(c.owner, id)).cancel.paidReturn).toEqual({ method, amountCents: 4000, inCash: false });
    }
    expect(await devolucoes(c.store.id)).toHaveLength(0);
  });

  it("sem pagamento recebido: nada a devolver (sem registro e sem linha no detalhe)", async () => {
    const c = await loja();
    const id = await pedido(c, "DINHEIRO", null);
    expect((await cancelar(c.owner, id)).statusCode).toBe(200);
    expect(await devolucoes(c.store.id)).toHaveLength(0);
    expect(await auditoria(id)).toHaveLength(0);
    expect((await detalhe(c.owner, id)).cancel.paidReturn).toBeNull();
  });

  it("dinheiro recebido sem caixa naquela hora (antes de o caixa atual abrir): não entra nesta gaveta; fica 'devolver ao cliente'", async () => {
    const c = await loja({ caixaAbertoHaHoras: 1 });
    const id = await pedido(c, "DINHEIRO", 3);
    expect((await cancelar(c.owner, id)).statusCode).toBe(200);
    expect(await devolucoes(c.store.id)).toHaveLength(0);
    expect((await detalhe(c.owner, id)).cancel.paidReturn).toEqual({ method: "DINHEIRO", amountCents: 4000, inCash: false });
  });

  it("pedido de MESA e pedido do iFood não entram (o recebimento da mesa e o iFood têm o próprio caminho)", async () => {
    const c = await loja();
    const id = await pedido(c, "CREDITO");
    await prisma.order.update({ where: { id }, data: { source: "IFOOD" } });
    await prisma.order.update({ where: { id }, data: { status: "CANCELADO", canceledAt: new Date() } });
    await prisma.orderStatusHistory.create({ data: { orderId: id, storeId: c.store.id, status: "CANCELADO", source: "WEBHOOK", kind: "CANCEL", reasonCode: "OUTRO" } });
    expect((await detalhe(c.owner, id)).cancel.paidReturn).toBeNull();
  });
});
