import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { makeApp, registerStore, resetDb } from "./helpers";

// Tela de grupos: vincular o grupo a vários produtos de uma vez. Cada produto passa pelas MESMAS regras do vínculo feito
// no produto (setProductGroups); um recusado não impede os outros.

describe("produtos de um grupo de opções", () => {
  let app: ReturnType<typeof makeApp>;
  let cookie: string;
  let categoryId: string;

  beforeEach(async () => {
    app = makeApp();
    await app.ready();
    const registered = await registerStore(app, { slug: "loja-gp", code: "GP1" });
    cookie = registered.cookie!;
    categoryId = JSON.parse((await post("/api/catalog/categories", { name: "Pizzas" })).body).category.id;
  });
  afterEach(async () => {
    await app.close();
    await resetDb();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  const json = (r: { body: string }) => JSON.parse(r.body);
  function post(url: string, payload?: unknown, as?: string) {
    return app.inject({ method: "POST", url, headers: { cookie: as ?? cookie }, payload: payload as never });
  }
  const get = (url: string, as?: string) => app.inject({ method: "GET", url, headers: { cookie: as ?? cookie } });
  const group = async (input: unknown) => json(await post("/api/catalog/option-groups", input)).group.id as string;
  const product = async (name: string, extra: Record<string, unknown> = {}) =>
    json(await post("/api/catalog/products", { categoryId, name, priceCents: 5000, ...extra })).product.id as string;
  const borda = { name: "Borda", minSelect: 0, maxSelect: 1, maxPerOption: 1, priceMode: "SUM", options: [{ name: "Catupiry", priceCents: 800 }] };
  const tamanho = (name: string) => ({ name, minSelect: 1, maxSelect: 1, maxPerOption: 1, priceMode: "BASE", options: [{ name: "P", priceCents: 3000 }] });

  it("marca e desmarca produtos, mantendo os outros grupos do produto e pondo este no fim", async () => {
    const bordaId = await group(borda);
    const outro = await group({ ...borda, name: "Bebida" });
    const a = await product("Calabresa");
    const b = await product("Mussarela");
    await post(`/api/catalog/products/${a}/option-groups`, { groupIds: [outro] });

    const set = await post(`/api/catalog/option-groups/${bordaId}/products`, { productIds: [a, b] });
    expect(set.statusCode).toBe(200);
    expect(json(set).failures).toEqual([]);
    expect(new Set(json(await get(`/api/catalog/option-groups/${bordaId}/products`)).productIds)).toEqual(new Set([a, b]));
    expect(json(await get(`/api/catalog/products/${a}/option-groups`)).groups.map((g: { id: string }) => g.id)).toEqual([outro, bordaId]);

    await post(`/api/catalog/option-groups/${bordaId}/products`, { productIds: [b] });
    expect(json(await get(`/api/catalog/option-groups/${bordaId}/products`)).productIds).toEqual([b]);
    expect(json(await get(`/api/catalog/products/${a}/option-groups`)).groups.map((g: { id: string }) => g.id)).toEqual([outro]);
  });

  it("produto recusado pelas regras volta em failures e não impede os outros", async () => {
    const t1 = await group(tamanho("Tamanho"));
    const t2 = await group(tamanho("Massa"));
    const ok = await product("Calabresa");
    const clash = await product("Mussarela");
    await post(`/api/catalog/products/${clash}/option-groups`, { groupIds: [t1] }); // já tem um preço-base

    const set = json(await post(`/api/catalog/option-groups/${t2}/products`, { productIds: [ok, clash] }));
    expect(set.productIds).toEqual([ok]);
    expect(set.failures).toHaveLength(1);
    expect(set.failures[0].productId).toBe(clash);
  });

  it("grupo ou produto de outra loja não vaza", async () => {
    const bordaId = await group(borda);
    const other = await registerStore(app, { slug: "loja-gp2", code: "GP2" });
    expect((await get(`/api/catalog/option-groups/${bordaId}/products`, other.cookie!)).statusCode).toBe(404);
    const mine = await product("Calabresa");
    const set = json(await post(`/api/catalog/option-groups/${bordaId}/products`, { productIds: [mine, "produto-de-ninguem"] }));
    expect(set.productIds).toEqual([mine]);
    expect(set.failures.map((f: { productId: string }) => f.productId)).toEqual(["produto-de-ninguem"]);
  });
});
