// ESTOQUE — compra de vários itens, cancelar compra (saldo e custo médio voltam), visão geral com pendências reais.
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { removeFromAverage, weightedAverage } from "../src/lib/stock";
import { resetLimits } from "../src/lib/slidingLimit";
import { makeApp, registerStore, resetDb } from "./helpers";

describe("estoque — custo ao cancelar compra (pura)", () => {
  it("retirar a compra devolve o custo médio de antes", () => {
    const after = weightedAverage(10_000, 4000, 10_000, 5000);
    expect(removeFromAverage(20_000, after, -10_000, 5000)).toBe(4000);
    expect(removeFromAverage(500, 4000, -500, 5000)).toBe(4000); // sem saldo depois: mantém
  });
});

describe("estoque — compras e visão geral", () => {
  let app: ReturnType<typeof makeApp>;
  beforeEach(async () => { resetLimits(); app = makeApp(); await app.ready(); });
  afterEach(async () => { await app.close(); await resetDb(); });
  afterAll(async () => { await prisma.$disconnect(); });
  const json = (r: { body: string }) => JSON.parse(r.body);

  async function loja() {
    const { cookie } = await registerStore(app);
    const call = (method: "GET" | "POST" | "PUT" | "PATCH", url: string, payload?: unknown, as = cookie!) => app.inject({ method, url, headers: { cookie: as }, payload: payload as never });
    const insumo = async (name: string, unit: "G" | "UN") => json(await call("POST", "/api/stock/ingredients", { name, unit })).ingredient.id as string;
    const email = `st-${Math.random().toString(36).slice(2, 8)}@t.com`;
    await call("POST", "/api/users", { email, password: "provisoria-12" });
    const staff = ((await app.inject({ method: "POST", url: "/auth/login", payload: { email, password: "provisoria-12" } })).headers["set-cookie"] as string).split(";")[0];
    return { call, insumo, staff };
  }
  const ing = (id: string) => prisma.ingredient.findUniqueOrThrow({ where: { id } });

  it("compra de vários itens numa transação; cancelar uma linha cancela a compra toda e volta saldo e custo", async () => {
    const l = await loja();
    const carne = await l.insumo("Carne", "G");
    const pao = await l.insumo("Pão", "UN");
    await l.call("POST", `/api/stock/ingredients/${carne}/purchase`, { quantity: 10_000, totalCostCents: 40_000 });
    const r = await l.call("POST", "/api/stock/purchases", { note: "Atacadão NF 123", items: [{ ingredientId: carne, quantity: 10_000, totalCostCents: 50_000 }, { ingredientId: pao, quantity: 50, totalCostCents: 5_000 }] });
    expect(r.statusCode, r.body).toBe(201);
    const body = json(r);
    expect(body.items).toBe(2);
    expect(body.totalCents).toBe(55_000);
    const change = body.priceChanges.find((c: { ingredientId: string }) => c.ingredientId === carne);
    expect(change.increasePercent).toBe(25); // 4,00 -> 5,00 por 100 g
    expect((await ing(carne)).stockQty).toBe(20_000);
    expect((await ing(carne)).unitCostMillicents).toBe(4500);

    const overview = json(await l.call("GET", "/api/stock/overview"));
    expect(overview.priceIncreases.map((p: { id: string }) => p.id)).toEqual([carne]);

    const undo = await l.call("POST", `/api/stock/movements/${body.movementIds[0]}/undo`);
    expect(undo.statusCode, undo.body).toBe(201);
    expect(json(undo).undone).toBe(2);
    expect((await ing(carne)).stockQty).toBe(10_000);
    expect((await ing(carne)).unitCostMillicents).toBe(4000);
    expect((await ing(pao)).stockQty).toBe(0);
    // não cancela duas vezes; o aumento some porque a compra cancelada não conta
    expect((await l.call("POST", `/api/stock/movements/${body.movementIds[1]}/undo`)).statusCode).toBe(409);
    expect(json(await l.call("GET", "/api/stock/overview")).priceIncreases).toEqual([]);
  });

  it("recusa ingrediente repetido, de outra loja ou desativado, sem gravar nada", async () => {
    const l = await loja();
    const carne = await l.insumo("Carne", "G");
    expect((await l.call("POST", "/api/stock/purchases", { items: [{ ingredientId: carne, quantity: 1, totalCostCents: 1 }, { ingredientId: carne, quantity: 1, totalCostCents: 1 }] })).statusCode).toBe(400);
    expect((await l.call("POST", "/api/stock/purchases", { items: [{ ingredientId: carne, quantity: 1, totalCostCents: 1 }, { ingredientId: "nao-existe", quantity: 1, totalCostCents: 1 }] })).statusCode).toBe(404);
    const sal = await l.insumo("Sal", "G");
    await l.call("PATCH", `/api/stock/ingredients/${sal}`, { active: false });
    const r = await l.call("POST", "/api/stock/purchases", { items: [{ ingredientId: carne, quantity: 1, totalCostCents: 1 }, { ingredientId: sal, quantity: 1, totalCostCents: 1 }] });
    expect(r.statusCode).toBe(409);
    expect(await prisma.stockMovement.count()).toBe(0);
  });

  it("equipe compra mas não vê custo; não cancela compra de outra pessoa", async () => {
    const l = await loja();
    const carne = await l.insumo("Carne", "G");
    const own = await l.call("POST", "/api/stock/purchases", { items: [{ ingredientId: carne, quantity: 1000, totalCostCents: 4000 }] }, l.staff);
    expect(own.statusCode, own.body).toBe(201);
    expect(json(own).priceChanges).toBeUndefined();
    const byOwner = json(await l.call("POST", "/api/stock/purchases", { items: [{ ingredientId: carne, quantity: 1000, totalCostCents: 4000 }] }));
    expect((await l.call("POST", `/api/stock/movements/${byOwner.movementIds[0]}/undo`, undefined, l.staff)).statusCode).toBe(403);
    expect((await l.call("POST", `/api/stock/movements/${json(own).movementIds[0]}/undo`, undefined, l.staff)).statusCode).toBe(201);
    const ov = json(await l.call("GET", "/api/stock/overview", undefined, l.staff));
    expect(ov.last30Days.purchasesCents).toBeUndefined();
  });

  it("visão geral aponta prato sem receita e ingrediente sem preço", async () => {
    const l = await loja();
    const categoryId = json(await l.call("POST", "/api/catalog/categories", { name: "Lanches" })).category.id;
    const burger = json(await l.call("POST", "/api/catalog/products", { categoryId, name: "X-Burger", priceCents: 3000 })).product.id;
    const sal = await l.insumo("Sal", "G");
    const ov = json(await l.call("GET", "/api/stock/overview"));
    expect(ov.productsWithoutRecipe).toEqual([{ id: burger, name: "X-Burger" }]);
    expect(ov.ingredientsWithoutCost).toEqual([{ id: sal, name: "Sal" }]);
    expect(ov.ingredientsUnused).toEqual([{ id: sal, name: "Sal" }]);
    await l.call("PUT", `/api/stock/products/${burger}/recipe`, { items: [{ ingredientId: sal, quantity: 2 }] });
    const after = json(await l.call("GET", "/api/stock/overview"));
    expect(after.productsWithoutRecipe).toEqual([]);
    expect(after.ingredientsUnused).toEqual([]);
  });
});
