// Auditoria de exceções, fase 2 — P12 (decisão D4 do dono: "o estoque zerado zera o produto sozinho"), 15/12/2026.
// Insumo CONTROLADO (já comprado ou contado) que zera esgota os produtos da ficha em todos os canais; volta sozinho com a compra.
// Vitrine e QR recusam; balcão, Salão e "acrescentar" pedem confirmação do funcionário; pedido ainda não aceito ganha o aviso.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@meucardapio/db";
import { resetLimits } from "../src/lib/slidingLimit";
import { makeApp, registerStore, resetDb } from "./helpers";

describe("P12 — esgotado pelo estoque", { timeout: 90_000 }, () => {
  let app: ReturnType<typeof makeApp>;
  beforeEach(async () => {
    resetLimits();
    app = makeApp();
    await app.ready();
  });
  afterEach(async () => {
    await app.close();
    await resetDb();
    delete process.env.WEB_INTERNAL_URL;
    delete process.env.REVALIDATE_SECRET;
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });
  const json = (r: { body: string }) => JSON.parse(r.body);

  async function loja() {
    const { cookie, response } = await registerStore(app);
    const store = json(response).store as { id: string; slug: string };
    const owner = cookie!;
    const call = (method: "GET" | "POST" | "PUT" | "PATCH", url: string, payload?: unknown) => app.inject({ method, url, headers: { cookie: owner }, payload: payload as never });
    const cat = json(await call("POST", "/api/catalog/categories", { name: "X" })).category.id;
    const produto = async (name: string, priceCents: number) => json(await call("POST", "/api/catalog/products", { categoryId: cat, name, priceCents })).product.id as string;
    const pizza = await produto("Pizza", 1000);
    const coca = await produto("Coca", 500);
    const insumo = async (name: string) => json(await call("POST", "/api/stock/ingredients", { name, unit: "G" })).ingredient.id as string;
    const carne = await insumo("Carne");
    expect((await call("PUT", `/api/stock/products/${pizza}/recipe`, { items: [{ ingredientId: carne, quantity: 100 }] })).statusCode).toBe(200);
    return { owner, store, call, pizza, coca, carne, insumo };
  }
  type Loja = Awaited<ReturnType<typeof loja>>;

  const comprar = (l: Loja, id: string, quantity: number) => l.call("POST", `/api/stock/ingredients/${id}/purchase`, { quantity, totalCostCents: quantity });
  const contar = (l: Loja, id: string, countedQty: number) => l.call("POST", `/api/stock/ingredients/${id}/count`, { countedQty });
  const cardapio = async (l: Loja) => {
    resetLimits();
    const menu = json(await app.inject({ method: "GET", url: `/stores/${l.store.slug}/menu` }));
    return Object.fromEntries(menu.categories.flatMap((c: { products: { name: string; soldOut: boolean }[] }) => c.products.map((p) => [p.name, p.soldOut])));
  };
  const vitrine = (l: Loja, productId: string, quantity = 1) => {
    resetLimits();
    return app.inject({ method: "POST", url: `/stores/${l.store.slug}/orders`, payload: { type: "BALCAO", items: [{ productId, quantity }] } });
  };
  const balcao = (l: Loja, productId: string, extra: Record<string, unknown> = {}) =>
    l.call("POST", "/api/orders", { type: "BALCAO", items: [{ productId, quantity: 1 }], paymentMethod: "DEBITO", ...extra });
  const catalogo = async (l: Loja) =>
    Object.fromEntries(json(await l.call("GET", "/api/catalog/categories")).categories.flatMap((c: { products: { name: string; stockOut: unknown }[] }) => c.products.map((p) => [p.name, p.stockOut])));

  it("insumo comprado que zera esgota o produto em todos os canais; a compra seguinte traz de volta sozinha", async () => {
    const l = await loja();
    await comprar(l, l.carne, 200); // 2 pizzas
    expect(await cardapio(l)).toEqual({ Pizza: false, Coca: false });
    expect((await balcao(l, l.pizza)).statusCode).toBe(201); // nasce aceito: baixa 100 g
    expect((await balcao(l, l.pizza)).statusCode).toBe(201); // zera
    expect((await prisma.ingredient.findUniqueOrThrow({ where: { id: l.carne } })).stockQty).toBe(0);

    expect(await cardapio(l)).toEqual({ Pizza: true, Coca: false });
    expect(await catalogo(l)).toEqual({ Pizza: { ingredients: ["Carne"] }, Coca: null });
    const site = await vitrine(l, l.pizza);
    expect([site.statusCode, json(site).code, json(site).details]).toEqual([400, "ITEM_UNAVAILABLE", { items: [{ id: l.pizza, name: "Pizza" }] }]);
    expect((await vitrine(l, l.coca)).statusCode).toBe(201);

    // balcão e Salão (mesma rota): pede confirmação; confirmado, lança e a auditoria guarda que foi confirmado
    const semConfirmar = await balcao(l, l.pizza);
    expect([semConfirmar.statusCode, json(semConfirmar).code, json(semConfirmar).details]).toEqual([409, "ITEM_SOLD_OUT", { items: [{ id: l.pizza, name: "Pizza" }] }]);
    const confirmado = await balcao(l, l.pizza, { confirmSoldOut: true });
    expect(confirmado.statusCode, confirmado.body).toBe(201);
    // a auditoria é gravada sem bloquear a resposta: espera ela aparecer
    await vi.waitFor(async () => {
      const audit = await prisma.auditLog.findFirst({ where: { action: "order.manual_create", targetId: json(confirmado).orderId } });
      expect(audit?.metadata).toMatchObject({ soldOutConfirmed: [l.pizza] });
    }, { timeout: 10_000, interval: 100 });

    // a compra traz de volta (saldo -100 + 300 = 200)
    await comprar(l, l.carne, 300);
    expect(await cardapio(l)).toEqual({ Pizza: false, Coca: false });
    expect(await catalogo(l)).toEqual({ Pizza: null, Coca: null });
    expect((await vitrine(l, l.pizza)).statusCode).toBe(201);
  });

  it("insumo nunca comprado nem contado (só para o custo) não esgota nada; a primeira contagem passa a controlar", async () => {
    const l = await loja();
    expect((await balcao(l, l.pizza)).statusCode).toBe(201);
    expect((await prisma.ingredient.findUniqueOrThrow({ where: { id: l.carne } })).stockQty).toBe(-100);
    expect(await cardapio(l)).toEqual({ Pizza: false, Coca: false });

    expect((await contar(l, l.carne, 0)).statusCode).toBe(201); // a loja contou: zero
    expect(await cardapio(l)).toEqual({ Pizza: true, Coca: false });
    // contar o mesmo saldo (sem diferença) também passa a controlar
    const queijo = await l.insumo("Queijo");
    expect((await l.call("PUT", `/api/stock/products/${l.coca}/recipe`, { items: [{ ingredientId: queijo, quantity: 10 }] })).statusCode).toBe(200);
    expect(await cardapio(l)).toEqual({ Pizza: true, Coca: false });
    expect(json(await contar(l, queijo, 0)).diff).toBe(0);
    expect(await cardapio(l)).toEqual({ Pizza: true, Coca: true });
  });

  it("insumo desativado não esgota; esgotado manual e pelo estoque são independentes", async () => {
    const l = await loja();
    await contar(l, l.carne, 0);
    expect(await cardapio(l)).toEqual({ Pizza: true, Coca: false });
    // "Disponível" no manual não vence o estoque
    expect((await l.call("POST", `/api/catalog/products/${l.pizza}/sold-out`, { soldOut: false })).statusCode).toBe(200);
    expect(await cardapio(l)).toEqual({ Pizza: true, Coca: false });
    // desativar o insumo tira o esgotado pelo estoque
    expect((await l.call("PATCH", `/api/stock/ingredients/${l.carne}`, { active: false })).statusCode).toBe(200);
    expect(await cardapio(l)).toEqual({ Pizza: false, Coca: false });
    expect((await l.call("PATCH", `/api/stock/ingredients/${l.carne}`, { active: true })).statusCode).toBe(200);
    // esgotado manual continua depois da compra
    expect((await l.call("POST", `/api/catalog/products/${l.pizza}/sold-out`, { soldOut: true, duration: "MANUAL" })).statusCode).toBe(200);
    await comprar(l, l.carne, 1000);
    expect(await cardapio(l)).toEqual({ Pizza: true, Coca: false });
    expect(await catalogo(l)).toEqual({ Pizza: null, Coca: null });
  });

  it("pedido ainda não aceito com produto que esgotou ganha o aviso (quadro e detalhe); aceito, não; acrescentar pede confirmação", async () => {
    const l = await loja();
    await comprar(l, l.carne, 1000);
    const pendente = json(await vitrine(l, l.pizza)).orderId as string;
    const aceito = json(await vitrine(l, l.pizza)).orderId as string;
    expect((await l.call("POST", `/api/orders/${aceito}/transition`, { to: "CONFIRMADO" })).statusCode).toBe(200);
    const quadro = async () => Object.fromEntries(json(await l.call("GET", "/api/orders")).orders.map((o: { id: string; soldOutItems?: string[] }) => [o.id, o.soldOutItems]));
    expect(await quadro()).toEqual({ [pendente]: [], [aceito]: [] });

    await contar(l, l.carne, 0); // acabou
    expect(await quadro()).toEqual({ [pendente]: ["Pizza"], [aceito]: [] });
    expect(json(await l.call("GET", `/api/orders/${pendente}`)).order.soldOutItems).toEqual(["Pizza"]);

    const add = await l.call("POST", `/api/orders/${aceito}/items`, { items: [{ productId: l.pizza, quantity: 1 }] });
    expect([add.statusCode, json(add).code]).toEqual([409, "ITEM_SOLD_OUT"]);
    const addOk = await l.call("POST", `/api/orders/${aceito}/items`, { items: [{ productId: l.pizza, quantity: 1 }], confirmSoldOut: true });
    expect(addOk.statusCode, addOk.body).toBe(200);
    expect((await prisma.auditLog.findFirstOrThrow({ where: { action: "order.item_add", targetId: aceito } })).metadata).toMatchObject({ soldOutConfirmed: [l.pizza] });
  });

  it("cruzar o zero num insumo controlado pede a revalidação da vitrine (na mesma transação); mexer acima do zero, não", async () => {
    const l = await loja();
    process.env.WEB_INTERNAL_URL = "http://web:3000";
    process.env.REVALIDATE_SECRET = "segredo-de-teste";
    await comprar(l, l.carne, 300); // de 0 (não controlado) para 300: nada muda no cardápio
    await prisma.menuRevalidation.deleteMany({});
    expect((await balcao(l, l.pizza)).statusCode).toBe(201); // 300 → 200
    expect(await prisma.menuRevalidation.count()).toBe(0);
    await contar(l, l.carne, 0); // 200 → 0: esgota
    expect(await prisma.menuRevalidation.count({ where: { slug: l.store.slug } })).toBe(1);
    await prisma.menuRevalidation.deleteMany({});
    await comprar(l, l.carne, 50); // 0 → 50: volta
    expect(await prisma.menuRevalidation.count({ where: { slug: l.store.slug } })).toBe(1);
  });
});
