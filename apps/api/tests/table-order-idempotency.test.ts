// P3 (auditoria de exceções, "pedido nunca sai duas vezes"): pedido pelo QR da mesa com Idempotency-Key. A resposta se perde na rede, o cliente
// reenvia (ou recarrega e envia de novo) e recebe o MESMO pedido: nunca dois na cozinha. Mesma semântica da vitrine (S-05/C2) e do balcão (RN-B2-10).
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { resetLimits } from "../src/lib/slidingLimit";
import { makeApp, registerStore, resetDb } from "./helpers";

describe("pedido pelo QR da mesa idempotente (P3)", () => {
  let app: ReturnType<typeof makeApp>;
  beforeEach(async () => {
    resetLimits();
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
  async function loja() {
    const { cookie, response } = await registerStore(app);
    const store = json(response).store as { id: string; slug: string };
    const cat = json(await app.inject({ method: "POST", url: "/api/catalog/categories", headers: { cookie: cookie! }, payload: { name: "C" } })).category.id;
    const product = async (name: string, priceCents: number) =>
      json(await app.inject({ method: "POST", url: "/api/catalog/products", headers: { cookie: cookie! }, payload: { categoryId: cat, name, priceCents } })).product.id as string;
    return { owner: cookie!, store, productId: await product("Pizza", 4000), outroId: await product("Suco", 900) };
  }
  type Loja = Awaited<ReturnType<typeof loja>>;
  const mesa = async (l: Loja, label = "12") =>
    json(await app.inject({ method: "POST", url: "/api/tables", headers: { cookie: l.owner }, payload: { label } })).table as { id: string; qrToken: string };
  const corpo = (l: Loja, extra: Record<string, unknown> = {}) => ({ customerName: "Ana", items: [{ productId: l.productId, quantity: 2 }], ...extra });
  const pedir = (l: Loja, t: { qrToken: string }, key: string | undefined, payload: Record<string, unknown>, headers: Record<string, string> = {}) =>
    app.inject({ method: "POST", url: `/stores/${l.store.slug}/tables/${t.qrToken}/orders`, headers: { ...headers, ...(key === undefined ? {} : { "idempotency-key": key }) }, payload });
  const pedidosDa = (l: Loja) => prisma.order.count({ where: { storeId: l.store.id } });
  const aparelho = "mcd_" + "A".repeat(43);

  it("mesma chave + mesmo corpo: 201 e depois 200 com o MESMO pedido e os MESMOS tokens (o do aparelho emitido pelo servidor também); 1 pedido e 1 tíquete", async () => {
    const l = await loja();
    const t = await mesa(l);
    const primeira = await pedir(l, t, "mesa-chave-0001", corpo(l));
    expect(primeira.statusCode, primeira.body).toBe(201);
    const repetida = await pedir(l, t, "mesa-chave-0001", corpo(l));
    expect(repetida.statusCode, repetida.body).toBe(200);
    const [a, b] = [json(primeira), json(repetida)];
    expect(a.deviceToken).toMatch(/^mcd_[A-Za-z0-9_-]{43}$/);
    expect([b.orderId, b.code, b.status, b.token, b.deviceToken]).toEqual([a.orderId, a.code, a.status, a.token, a.deviceToken]);
    expect(b.replay).toBe(true);
    expect(await pedidosDa(l)).toBe(1);
    expect(await prisma.printJob.count({ where: { orderId: a.orderId } })).toBe(1);
    // quem só recebeu a repetição (a 1ª resposta se perdeu) vê o pedido em "Minha mesa" com o token devolvido
    const minhas = json(await app.inject({ method: "GET", url: `/stores/${l.store.slug}/tables/${t.qrToken}/my-orders`, headers: { "x-device-token": b.deviceToken } }));
    expect(minhas.orders.map((o: { id: string }) => o.id)).toEqual([a.orderId]);
  });

  it("aparelho que mandou o próprio token: a repetição não devolve token de aparelho (a 1ª resposta também não devolvia) e o pedido segue dele", async () => {
    const l = await loja();
    const t = await mesa(l);
    const a = json(await pedir(l, t, "mesa-chave-0002", corpo(l), { "x-device-token": aparelho }));
    const b = json(await pedir(l, t, "mesa-chave-0002", corpo(l), { "x-device-token": aparelho }));
    expect(a.deviceToken).toBeUndefined();
    expect(b.deviceToken).toBeUndefined();
    expect([b.orderId, b.token]).toEqual([a.orderId, a.token]);
    const minhas = json(await app.inject({ method: "GET", url: `/stores/${l.store.slug}/tables/${t.qrToken}/my-orders`, headers: { "x-device-token": aparelho } }));
    expect(minhas.orders).toHaveLength(1);
  });

  it("mesma chave + itens diferentes (ou outra mesa): 409 IDEMPOTENCY_KEY_REUSED sem nenhum dado do pedido; nenhum pedido novo", async () => {
    const l = await loja();
    const t = await mesa(l);
    const outraMesa = await mesa(l, "13");
    expect((await pedir(l, t, "mesa-chave-0003", corpo(l))).statusCode).toBe(201);
    const outrosItens = await pedir(l, t, "mesa-chave-0003", corpo(l, { items: [{ productId: l.outroId, quantity: 1 }] }));
    expect([outrosItens.statusCode, json(outrosItens).code]).toEqual([409, "IDEMPOTENCY_KEY_REUSED"]);
    expect(Object.keys(json(outrosItens)).sort()).toEqual(["code", "error"]); // nada de orderId, número do pedido ou token
    const outraQtd = await pedir(l, t, "mesa-chave-0003", corpo(l, { items: [{ productId: l.productId, quantity: 3 }] }));
    expect(json(outraQtd).code).toBe("IDEMPOTENCY_KEY_REUSED");
    const naOutraMesa = await pedir(l, outraMesa, "mesa-chave-0003", corpo(l));
    expect([naOutraMesa.statusCode, json(naOutraMesa).code]).toEqual([409, "IDEMPOTENCY_KEY_REUSED"]);
    expect(await pedidosDa(l)).toBe(1);
  });

  it("chave da vitrine reusada no QR da mesma loja: 409 (origem diferente), nunca devolve o pedido da vitrine", async () => {
    const l = await loja();
    const t = await mesa(l);
    const vitrine = await app.inject({ method: "POST", url: `/stores/${l.store.slug}/orders`, headers: { "idempotency-key": "chave-compartilhada" }, payload: { type: "BALCAO", items: [{ productId: l.productId, quantity: 1 }], paymentMethod: "DINHEIRO" } });
    expect(vitrine.statusCode, vitrine.body).toBe(201);
    const r = await pedir(l, t, "chave-compartilhada", corpo(l));
    expect([r.statusCode, json(r).code]).toEqual([409, "IDEMPOTENCY_KEY_REUSED"]);
    expect(await pedidosDa(l)).toBe(1);
  });

  it("sem chave segue como antes (dois envios = dois pedidos); chave malformada => 400 IDEMPOTENCY_KEY_INVALID sem pedido", async () => {
    const l = await loja();
    const t = await mesa(l);
    const curta = await pedir(l, t, "curta", corpo(l));
    expect([curta.statusCode, json(curta).code]).toEqual([400, "IDEMPOTENCY_KEY_INVALID"]);
    expect(await pedidosDa(l)).toBe(0);
    const r1 = await pedir(l, t, undefined, corpo(l));
    const r2 = await pedir(l, t, undefined, corpo(l));
    expect([r1.statusCode, r2.statusCode]).toEqual([201, 201]);
    expect(json(r1).orderId).not.toBe(json(r2).orderId);
    expect(json(r1).token).not.toBe(json(r2).token);
    expect(await pedidosDa(l)).toBe(2);
  });

  it("a repetição passa mesmo com o limite por minuto (mesa, IP) já atingido pelo próprio pedido", async () => {
    const l = await loja();
    const t = await mesa(l);
    for (let i = 0; i < 6; i += 1) expect((await pedir(l, t, `mesa-limite-${i}`, corpo(l))).statusCode).toBe(201);
    expect((await pedir(l, t, "mesa-limite-nova", corpo(l))).statusCode).toBe(429);
    const repetida = await pedir(l, t, "mesa-limite-5", corpo(l));
    expect(repetida.statusCode, repetida.body).toBe(200);
    expect(json(repetida).replay).toBe(true);
    expect(await pedidosDa(l)).toBe(6);
  });

  it("a repetição passa mesmo com o teto de pedidos abertos da mesa completado pelo próprio pedido", async () => {
    const l = await loja();
    const t = await mesa(l);
    for (let i = 0; i < 9; i += 1) {
      await prisma.order.create({ data: { storeId: l.store.id, tableId: t.id, code: `P${i}`, type: "MESA", source: "QR_MESA", status: "PENDENTE", subtotalCents: 100, totalCents: 100 } });
    }
    const decimo = await pedir(l, t, "mesa-teto-0001", corpo(l));
    expect(decimo.statusCode, decimo.body).toBe(201);
    const cheio = await pedir(l, t, "mesa-teto-0002", corpo(l), { "x-device-token": aparelho });
    expect([cheio.statusCode, json(cheio).code]).toEqual([429, "TABLE_BUSY"]);
    const repetida = await pedir(l, t, "mesa-teto-0001", corpo(l));
    expect(repetida.statusCode, repetida.body).toBe(200);
    expect(json(repetida).orderId).toBe(json(decimo).orderId);
    expect(await pedidosDa(l)).toBe(10);
  });

  it("a repetição passa com a loja pausada, o QR desligado ou a loja lotada agora (não é pedido novo); pedido novo continua recusado", async () => {
    const l = await loja();
    const t = await mesa(l);
    const a = json(await pedir(l, t, "mesa-fechada-1", corpo(l)));
    await prisma.store.update({ where: { id: l.store.id }, data: { acceptingOrders: false, qrOrderingEnabled: false } });
    expect(json(await pedir(l, t, "mesa-fechada-1", corpo(l))).orderId).toBe(a.orderId);
    expect((await pedir(l, t, "mesa-fechada-2", corpo(l))).statusCode).toBe(409);
    // portão do horário (modo ocupado): o mesmo atalho da vitrine
    await prisma.store.update({ where: { id: l.store.id }, data: { acceptingOrders: true, qrOrderingEnabled: true, busyStartedAt: new Date(), busyUntil: new Date(Date.now() + 30 * 60_000) } });
    const novo = await pedir(l, t, "mesa-fechada-3", corpo(l));
    expect([novo.statusCode, json(novo).code]).toEqual([409, "STORE_BUSY"]);
    const repetida = await pedir(l, t, "mesa-fechada-1", corpo(l));
    expect(repetida.statusCode, repetida.body).toBe(200);
    expect(json(repetida).orderId).toBe(a.orderId);
    expect(await pedidosDa(l)).toBe(1);
  });

  it("duas tentativas AO MESMO TEMPO com a mesma chave: um pedido só, as duas respostas apontam para ele", async () => {
    const l = await loja();
    const t = await mesa(l);
    const [r1, r2] = await Promise.all([pedir(l, t, "mesa-corrida-1", corpo(l)), pedir(l, t, "mesa-corrida-1", corpo(l))]);
    expect([r1.statusCode, r2.statusCode].sort()).toEqual([200, 201]);
    expect(json(r1).orderId).toBe(json(r2).orderId);
    expect(await pedidosDa(l)).toBe(1);
  });

  it("pedido já CANCELADO (a equipe recusou): a repetição avisa (409 ORDER_CANCELED) em vez de devolver um pedido morto", async () => {
    const l = await loja();
    const t = await mesa(l);
    const { orderId } = json(await pedir(l, t, "mesa-cancel-1", corpo(l)));
    await prisma.order.update({ where: { id: orderId }, data: { status: "CANCELADO", canceledAt: new Date() } });
    const r = await pedir(l, t, "mesa-cancel-1", corpo(l));
    expect([r.statusCode, json(r).code]).toEqual([409, "ORDER_CANCELED"]);
    expect(await pedidosDa(l)).toBe(1);
  });
});
