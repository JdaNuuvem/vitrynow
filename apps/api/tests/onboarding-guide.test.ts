// ONB-GUIA: guia de uso em trilhas. Estoque é OPCIONAL: trilha própria e nenhuma sugestão de "ingredientes antes do produto".
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { ONBOARDING_GUIDE } from "@meucardapio/shared-types";
import { makeApp, registerStore, resetDb } from "./helpers";

const json = (r: { body: string }) => JSON.parse(r.body);
type GuideStep = { id: string; status: string; automatic: boolean; optional: boolean; available: boolean };
type Guide = { id: string; steps: GuideStep[]; progress: { done: number; total: number } }[];

describe("guia de uso (trilhas) e ordem do cardápio", () => {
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

  const setup = async (slug: string, plan?: "RESTRITO" | "PRO") => {
    const r = await registerStore(app, { slug, code: slug.toUpperCase().slice(0, 8), plan });
    const storeId = json(r.response).store.id as string;
    return { cookie: r.cookie!, storeId };
  };
  const get = async (cookie: string) => json(await app.inject({ method: "GET", url: "/api/onboarding", headers: { cookie } }));
  const stepOf = (guide: Guide, id: string) => guide.flatMap((t) => t.steps).find((s) => s.id === id)!;

  it("devolve as trilhas na ordem do guia, sem mudar o checklist de 8 passos", async () => {
    const { cookie } = await setup("guia-ordem");
    const body = await get(cookie);
    expect(body.progress.total).toBe(8);
    expect(body.steps).toHaveLength(8);
    expect((body.guide as Guide).map((t) => t.id)).toEqual(ONBOARDING_GUIDE.map((t) => t.id));
    const menu = (body.guide as Guide).find((t) => t.id === "MENU")!;
    expect(menu.steps.map((s) => s.id)).toEqual(["FIRST_PRODUCT", "OPTIONS"]);
    const stock = (body.guide as Guide).find((t) => t.id === "STOCK")!;
    expect(stock.steps.map((s) => [s.id, s.optional])).toEqual([["INGREDIENTS", true], ["RECIPES", true]]);
  });

  it("loja nova: nada sugere cadastrar ingredientes antes do primeiro produto (estoque é opcional)", async () => {
    const { cookie } = await setup("guia-novo");
    expect((await get(cookie)).catalogOrder).toEqual({ ingredients: 0, products: 0, productsWithoutRecipe: 0 });
  });

  it("quem não usa estoque pode pular os passos dele", async () => {
    const { cookie } = await setup("guia-pula");
    const skip = await app.inject({ method: "POST", url: "/api/onboarding/steps/INGREDIENTS", headers: { cookie }, payload: { status: "SKIPPED" } });
    expect(skip.statusCode).toBe(200);
    expect(stepOf((await get(cookie)).guide, "INGREDIENTS").status).toBe("SKIPPED");
  });

  it("produto criado antes do estoque: conta os produtos sem ficha técnica e a ficha só conclui quando todos têm", async () => {
    const { cookie, storeId } = await setup("guia-ficha");
    const burger = await prisma.product.create({ data: { storeId, name: "X-Burger", priceCents: 2500 } });
    await prisma.product.create({ data: { storeId, name: "Refri", priceCents: 600 } });
    let body = await get(cookie);
    expect(body.catalogOrder.productsWithoutRecipe).toBe(0); // sem ingrediente = não usa estoque = nenhum aviso
    expect(stepOf(body.guide, "FIRST_PRODUCT").status).toBe("DONE");
    expect(stepOf(body.guide, "RECIPES").status).toBe("PENDING");

    const pao = await prisma.ingredient.create({ data: { storeId, name: "Pão", unit: "UN" } });
    await prisma.recipeItem.create({ data: { storeId, productId: burger.id, ingredientId: pao.id, quantity: 1 } });
    body = await get(cookie);
    expect(stepOf(body.guide, "INGREDIENTS").status).toBe("DONE");
    expect(body.catalogOrder).toMatchObject({ ingredients: 1, products: 2, productsWithoutRecipe: 1 });
    expect(stepOf(body.guide, "RECIPES").status).toBe("PENDING");
  });

  it("recurso fora do plano vem indisponível e não conta no progresso da trilha", async () => {
    const basico = await setup("guia-basico", "RESTRITO");
    const pro = await setup("guia-pro");
    const grow = (body: { guide: Guide }) => body.guide.find((t) => t.id === "GROW")!;
    const b = grow(await get(basico.cookie));
    const p = grow(await get(pro.cookie));
    expect(b.steps.find((s) => s.id === "REELS")!.available).toBe(false);
    expect(p.steps.find((s) => s.id === "REELS")!.available).toBe(true);
    expect(b.progress.total).toBeLessThan(p.progress.total);
  });

  it("passo automático do guia não pode ser marcado à mão; passo manual pode; id desconhecido é 404", async () => {
    const { cookie } = await setup("guia-marca");
    const post = (id: string, status: string) => app.inject({ method: "POST", url: `/api/onboarding/steps/${id}`, headers: { cookie }, payload: { status } });
    expect((await post("INGREDIENTS", "DONE")).statusCode).toBe(400);
    expect((await post("DOMAIN", "DONE")).statusCode).toBe(200);
    expect(stepOf((await get(cookie)).guide, "DOMAIN").status).toBe("DONE");
    expect((await post("NAO_EXISTE", "DONE")).statusCode).toBe(404);
  });
});
