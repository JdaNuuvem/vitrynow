// 10% DO GARÇOM: a taxa de serviço é de quem atende a mesa quando a conta fecha; o dono vê o total de cada um e corrige.
// BUG-060: o garçom não pausa, fecha nem reabre a loja.
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { resetLimits } from "../src/lib/slidingLimit";
import { login, makeApp, registerStore, resetDb } from "./helpers";

describe("garçom: taxa de serviço e pausa da loja", () => {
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
    const owner = cookie!;
    const store = json(response).store as { id: string };
    const post = async (url: string, payload: unknown) => json(await app.inject({ method: "POST", url, headers: { cookie: owner }, payload: payload as object }));
    const cat = (await post("/api/catalog/categories", { name: "C" })).category.id;
    const productId = (await post("/api/catalog/products", { categoryId: cat, name: "Prato", priceCents: 10000 })).product.id as string;
    const person = async (displayName: string, staffFunction: string) => {
      const email = `${displayName.toLowerCase()}-${Math.random().toString(36).slice(2, 8)}@t.com`;
      const id = (await post("/api/users", { email, password: "senha-forte-123", displayName, staffFunction })).user.id as string;
      return { id, cookie: (await login(app, email, "senha-forte-123")).cookie! };
    };
    const mesa = async (label: string) => (await post("/api/tables", { label })).table.id as string;
    return { owner, store, productId, ana: await person("Ana", "GARCOM"), beto: await person("Beto", "GARCOM"), m1: await mesa("1"), m2: await mesa("2"), person };
  }
  type Loja = Awaited<ReturnType<typeof loja>>;
  const pedir = async (l: Loja, tableId: string, cookie: string) => {
    const r = await app.inject({ method: "POST", url: "/api/orders", headers: { cookie }, payload: { type: "MESA", tableId, items: [{ productId: l.productId, quantity: 1 }] } });
    expect(r.statusCode, r.body).toBe(201);
  };
  const receber = async (tableId: string, cookie: string, includeServiceFee = true) => {
    const r = await app.inject({ method: "POST", url: `/api/tables/${tableId}/receive`, headers: { cookie }, payload: { paymentMethod: "PIX", includeServiceFee } });
    expect(r.statusCode, r.body).toBe(201);
    return json(r).receipt as { id: string; waiter: { id: string; name: string } | null };
  };
  const atende = (tableId: string, cookie: string, userId: string | null) => app.inject({ method: "POST", url: `/api/tables/${tableId}/waiter`, headers: { cookie }, payload: { userId } });
  const taxas = (cookie: string) => app.inject({ method: "GET", url: "/api/reports/waiter-fees", headers: { cookie } });
  const corrigir = (id: string, cookie: string, userId: string | null) => app.inject({ method: "PATCH", url: `/api/receipts/${id}/waiter`, headers: { cookie }, payload: { userId } });

  it("quem lança o pedido na mesa sem garçom passa a atendê-la, e a taxa da conta é dele", async () => {
    const l = await loja();
    await pedir(l, l.m1, l.ana.cookie);
    expect((await prisma.table.findUniqueOrThrow({ where: { id: l.m1 } })).waiterUserId).toBe(l.ana.id);
    await pedir(l, l.m1, l.beto.cookie); // ajudou a mesa da Ana: a mesa continua dela
    expect((await prisma.table.findUniqueOrThrow({ where: { id: l.m1 } })).waiterUserId).toBe(l.ana.id);
    expect((await receber(l.m1, l.beto.cookie)).waiter).toEqual({ id: l.ana.id, name: "Ana" });

    await pedir(l, l.m2, l.owner); // dono não vira garçom
    expect((await receber(l.m2, l.owner)).waiter).toBeNull();

    const body = json(await taxas(l.owner));
    expect(body.totalCents).toBe(3000);
    expect(body.waiters).toEqual([{ id: l.ana.id, name: "Ana", inTeam: true, feeCents: 2000, accounts: 1 }]);
    expect(body.unassigned).toEqual({ feeCents: 1000, accounts: 1 });
    expect(body.accounts).toHaveLength(2);
    expect(body.accounts[1]).toMatchObject({ tableLabel: "Mesa 1", subtotalCents: 20000, feeCents: 2000, waiter: { name: "Ana" } });
  });

  it("conta sem a taxa e conta estornada não entram", async () => {
    const l = await loja();
    await pedir(l, l.m1, l.ana.cookie);
    await receber(l.m1, l.ana.cookie, false);
    await pedir(l, l.m1, l.ana.cookie);
    const { id } = await receber(l.m1, l.ana.cookie);
    expect(json(await taxas(l.owner)).totalCents).toBe(1000);
    await prisma.receipt.update({ where: { id }, data: { reversedAt: new Date() } });
    expect(json(await taxas(l.owner))).toMatchObject({ totalCents: 0, waiters: [], accounts: [] });
    expect((await corrigir(id, l.owner, l.beto.id)).statusCode).toBe(409);
  });

  it("mesas juntas: vale o garçom da principal; sem ele, o da outra mesa", async () => {
    const l = await loja();
    await atende(l.m2, l.beto.cookie, l.beto.id);
    expect((await app.inject({ method: "POST", url: `/api/tables/${l.m1}/join`, headers: { cookie: l.owner }, payload: { tableIds: [l.m2] } })).statusCode).toBe(200);
    await pedir(l, l.m1, l.owner);
    expect((await receber(l.m1, l.owner)).waiter).toMatchObject({ name: "Beto" });
  });

  it("só o dono vê e corrige; a correção fica na auditoria; pessoa de outra loja é recusada", async () => {
    const l = await loja();
    await pedir(l, l.m1, l.ana.cookie);
    const { id } = await receber(l.m1, l.ana.cookie);
    expect((await taxas(l.ana.cookie)).statusCode).toBe(403);
    expect((await corrigir(id, l.ana.cookie, l.ana.id)).statusCode).toBe(403);
    expect((await corrigir(id, l.owner, l.beto.id)).statusCode).toBe(200);
    expect(json(await taxas(l.owner)).waiters).toMatchObject([{ name: "Beto", feeCents: 1000 }]);
    expect((await prisma.auditLog.findFirstOrThrow({ where: { action: "receipt.waiter", targetId: id } })).metadata).toEqual({ waiterUserId: l.beto.id, previousWaiterUserId: l.ana.id });
    expect((await corrigir(id, l.owner, null)).statusCode).toBe(200);
    const other = await loja();
    expect((await corrigir(id, l.owner, other.ana.id)).statusCode).toBe(404);
    expect((await corrigir(id, other.owner, other.ana.id)).statusCode).toBe(404);
  });

  it("quem saiu da equipe continua no histórico com o nome gravado", async () => {
    const l = await loja();
    await pedir(l, l.m1, l.ana.cookie);
    await receber(l.m1, l.ana.cookie);
    await prisma.user.delete({ where: { id: l.ana.id } });
    expect(json(await taxas(l.owner)).waiters).toEqual([{ id: l.ana.id, name: "Ana", inTeam: false, feeCents: 1000, accounts: 1 }]);
  });

  it("com conta aberta, um garçom não toma a mesa do outro; sem conta, pode; o dono sempre troca", async () => {
    const l = await loja();
    await atende(l.m1, l.ana.cookie, l.ana.id);
    expect((await atende(l.m1, l.beto.cookie, l.beto.id)).statusCode).toBe(200);
    expect((await atende(l.m1, l.ana.cookie, l.ana.id)).statusCode).toBe(200);
    await pedir(l, l.m1, l.ana.cookie);
    const refused = await atende(l.m1, l.beto.cookie, l.beto.id);
    expect([refused.statusCode, json(refused).code]).toEqual([409, "TABLE_HAS_WAITER"]);
    expect((await atende(l.m1, l.owner, l.beto.id)).statusCode).toBe(200);
  });

  it("BUG-060: garçom não pausa, não para os pedidos e não reabre; cozinha, gerente e dono seguem podendo", async () => {
    const l = await loja();
    const status = (cookie: string, payload: object) => app.inject({ method: "POST", url: "/api/store/status", headers: { cookie }, payload });
    const pedidos = (cookie: string, acceptingOrders: boolean) => app.inject({ method: "POST", url: "/api/store/availability", headers: { cookie }, payload: { acceptingOrders } });
    for (const r of [await status(l.ana.cookie, { action: "PAUSE", minutes: 15 }), await status(l.ana.cookie, { action: "CLOSE_TODAY" }), await status(l.ana.cookie, { action: "RESUME" }), await pedidos(l.ana.cookie, false)]) {
      expect([r.statusCode, json(r).code]).toEqual([403, "STORE_PAUSE_FORBIDDEN"]);
    }
    expect(await prisma.store.findUniqueOrThrow({ where: { id: l.store.id } })).toMatchObject({ acceptingOrders: true, pausedUntil: null });
    for (const cookie of [l.owner, (await l.person("Caio", "COZINHA")).cookie, (await l.person("Gil", "GERENTE")).cookie]) {
      expect((await status(cookie, { action: "PAUSE", minutes: 15 })).statusCode).toBe(200);
    }
  });
});
