// ONB-AVISOS: "Por que não aparece?" — cada verificação liga com o dado certo e desliga quando a causa some.
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { SETUP_CHECKS } from "@meucardapio/shared-types";
import { makeApp, registerStore, resetDb } from "./helpers";

const json = (r: { body: string }) => JSON.parse(r.body);
type Result = { issues: { id: string; count: number }[]; hiddenProducts: { id: string; name: string; reasons: string[] }[]; visibleProducts: number };

describe("por que não aparece? (setup-check)", () => {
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

  const setup = async (slug: string, extra: { plan?: "BASICO" | "PRO"; unverified?: boolean } = {}) => {
    const r = await registerStore(app, { slug, code: slug.toUpperCase().slice(0, 8), ...extra });
    return { cookie: r.cookie!, storeId: json(r.response).store.id as string };
  };
  const check = async (cookie: string): Promise<Result> => json(await app.inject({ method: "GET", url: "/api/setup-check", headers: { cookie } }));
  const ids = (r: Result) => r.issues.map((i) => i.id);
  const countOf = (r: Result, id: string) => r.issues.find((i) => i.id === id)?.count;

  it("toda verificação devolvida tem texto na fonte única", async () => {
    const { cookie } = await setup("chk-textos");
    for (const id of ids(await check(cookie))) expect(SETUP_CHECKS).toHaveProperty(id);
  });

  it("loja nova: falta categoria (e não acusa 'sem produtos' antes de existir categoria)", async () => {
    const { cookie } = await setup("chk-nova");
    const r = await check(cookie);
    expect(ids(r)).toContain("NO_CATEGORY");
    expect(ids(r)).not.toContain("NO_VISIBLE_PRODUCTS");
  });

  it("categoria sem produto à venda ⇒ cardápio vazio; produto pausado aparece na lista com o motivo", async () => {
    const { cookie, storeId } = await setup("chk-pausa");
    const cat = await prisma.category.create({ data: { storeId, name: "Lanches" } });
    const p = await prisma.product.create({ data: { storeId, name: "X-Tudo", priceCents: 3000, categoryId: cat.id, active: false } });
    let r = await check(cookie);
    expect(ids(r)).toEqual(expect.arrayContaining(["NO_VISIBLE_PRODUCTS", "PRODUCTS_PAUSED"]));
    expect(r.hiddenProducts).toEqual([expect.objectContaining({ id: p.id, name: "X-Tudo", reasons: ["PAUSED"] })]);
    await prisma.product.update({ where: { id: p.id }, data: { active: true } });
    r = await check(cookie);
    expect(ids(r)).not.toContain("NO_VISIBLE_PRODUCTS");
    expect(r.visibleProducts).toBe(1);
  });

  it("escolha obrigatória com todas as opções desligadas trava o produto; grupo solto é avisado", async () => {
    const { cookie, storeId } = await setup("chk-opcoes");
    const cat = await prisma.category.create({ data: { storeId, name: "Pizzas" } });
    const pizza = await prisma.product.create({ data: { storeId, name: "Pizza", priceCents: 5000, categoryId: cat.id } });
    const tamanho = await prisma.optionGroup.create({ data: { storeId, name: "Tamanho", minSelect: 1, maxSelect: 1 } });
    await prisma.option.create({ data: { storeId, groupId: tamanho.id, name: "Grande", priceCents: 0, active: false } });
    await prisma.productOptionGroup.create({ data: { storeId, productId: pizza.id, groupId: tamanho.id } });
    await prisma.optionGroup.create({ data: { storeId, name: "Borda" } }); // criado e nunca ligado
    const r = await check(cookie);
    expect(countOf(r, "REQUIRED_GROUP_EMPTY")).toBe(1);
    expect(countOf(r, "OPTION_GROUP_UNLINKED")).toBe(1);
    expect(r.hiddenProducts.find((h) => h.id === pizza.id)?.reasons).toEqual(["REQUIRED_OPTIONS_OFF"]);
  });

  it("estoque: receita e preço de compra só são cobrados de quem usa ingredientes", async () => {
    const { cookie, storeId } = await setup("chk-estoque");
    const cat = await prisma.category.create({ data: { storeId, name: "Lanches" } });
    await prisma.product.create({ data: { storeId, name: "X-Salada", priceCents: 2000, categoryId: cat.id } });
    expect(ids(await check(cookie))).not.toContain("PRODUCTS_WITHOUT_RECIPE");
    await prisma.ingredient.create({ data: { storeId, name: "Pão", unit: "UN" } });
    const r = await check(cookie);
    expect(countOf(r, "PRODUCTS_WITHOUT_RECIPE")).toBe(1);
    expect(countOf(r, "INGREDIENTS_WITHOUT_COST")).toBe(1);
  });

  it("entrega: todos os bairros desligados bloqueia; com bairros ligados avisa que só entrega neles", async () => {
    const { cookie, storeId } = await setup("chk-bairro");
    const zone = await prisma.deliveryZone.create({ data: { storeId, name: "Centro", nameKey: "centro", feeCents: 500, active: false } });
    expect(ids(await check(cookie))).toContain("DELIVERY_ZONES_ALL_OFF");
    await prisma.deliveryZone.update({ where: { id: zone.id }, data: { active: true } });
    const r = await check(cookie);
    expect(ids(r)).not.toContain("DELIVERY_ZONES_ALL_OFF");
    expect(countOf(r, "DELIVERY_ONLY_LISTED")).toBe(1);
  });

  it("loja indisponível e QR desligado com mesas; sem entrega nem retirada ainda é válida (só de salão)", async () => {
    const { cookie, storeId } = await setup("chk-loja");
    await prisma.store.update({ where: { id: storeId }, data: { acceptingOrders: false, deliveryEnabled: false, pickupEnabled: false, qrOrderingEnabled: false } });
    await prisma.table.create({ data: { storeId, label: "Mesa 1", qrToken: `qr-${storeId}` } });
    const r = ids(await check(cookie));
    expect(r).toEqual(expect.arrayContaining(["NOT_ACCEPTING_ORDERS", "QR_ORDERING_OFF"]));
    expect(r).not.toContain("NO_ORDER_TYPE"); // a mesa ativa atende; as outras combinações ficam em service-modes.test.ts
  });

  it("sem login ⇒ 401; cada loja vê só o seu diagnóstico", async () => {
    expect((await app.inject({ method: "GET", url: "/api/setup-check" })).statusCode).toBe(401);
    const a = await setup("loja-a-chk");
    const b = await setup("loja-b-chk");
    await prisma.category.create({ data: { storeId: a.storeId, name: "Bebidas" } });
    expect(ids(await check(a.cookie))).not.toContain("NO_CATEGORY");
    expect(ids(await check(b.cookie))).toContain("NO_CATEGORY");
  });

  it("preço R$ 0 é avisado, menos em produto com grupo de preço-base (pizza P/M/G)", async () => {
    const { cookie, storeId } = await setup("chk-preco");
    const cat = await prisma.category.create({ data: { storeId, name: "Pizzas" } });
    await prisma.product.create({ data: { storeId, name: "Esquecido", priceCents: 0, categoryId: cat.id } });
    const pizza = await prisma.product.create({ data: { storeId, name: "Pizza", priceCents: 0, categoryId: cat.id } });
    const tamanho = await prisma.optionGroup.create({ data: { storeId, name: "Tamanho", minSelect: 1, maxSelect: 1, priceMode: "BASE" } });
    await prisma.option.create({ data: { storeId, groupId: tamanho.id, name: "G", priceCents: 6000 } });
    await prisma.productOptionGroup.create({ data: { storeId, productId: pizza.id, groupId: tamanho.id } });
    expect(countOf(await check(cookie), "PRODUCTS_FREE")).toBe(1);
  });

  it("D3: loja nova na fila SEM impressora não é avisada; impressora cadastrada que nunca conectou é; ao conectar, some", async () => {
    const { cookie, storeId } = await setup("chk-fila");
    expect((await prisma.store.findUniqueOrThrow({ where: { id: storeId } })).printMode).toBe("QUEUE");
    expect(ids(await check(cookie))).not.toContain("PRINT_QUEUE_NO_PRINTER");
    const t = await prisma.deviceToken.create({ data: { storeId, tokenHash: "chk-fila-hash", tokenPreview: "abcd" } });
    expect(ids(await check(cookie))).toContain("PRINT_QUEUE_NO_PRINTER");
    await prisma.deviceToken.update({ where: { id: t.id }, data: { lastSeenAt: new Date() } });
    expect(ids(await check(cookie))).not.toContain("PRINT_QUEUE_NO_PRINTER");
    // chave revogada não conta como impressora cadastrada
    await prisma.deviceToken.update({ where: { id: t.id }, data: { lastSeenAt: null, revokedAt: new Date() } });
    expect(ids(await check(cookie))).not.toContain("PRINT_QUEUE_NO_PRINTER");
    // no modo antigo (LEGACY) nunca avisa
    await prisma.deviceToken.update({ where: { id: t.id }, data: { revokedAt: null } });
    await prisma.store.update({ where: { id: storeId }, data: { printMode: "LEGACY" } });
    expect(ids(await check(cookie))).not.toContain("PRINT_QUEUE_NO_PRINTER");
  });

  it("estoque negativo é avisado", async () => {
    const { cookie, storeId } = await setup("chk-negativo");
    await prisma.ingredient.create({ data: { storeId, name: "Pão", unit: "UN", stockQty: -3 } });
    expect(countOf(await check(cookie), "STOCK_NEGATIVE")).toBe(1);
  });

  it("e-mail não confirmado e plano vencido (só consulta) viram aviso", async () => {
    const { cookie, storeId } = await setup("chk-plano", { plan: "BASICO", unverified: true });
    expect(ids(await check(cookie))).toContain("EMAIL_NOT_VERIFIED");
    expect(ids(await check(cookie))).not.toContain("PLAN_READ_ONLY");
    await prisma.subscription.updateMany({ where: { storeId }, data: { trialEndsAt: new Date(Date.now() - 24 * 3600 * 1000) } });
    expect(ids(await check(cookie))).toContain("PLAN_READ_ONLY");
  });

  it("pedido agendado (PRO) sem tempo de preparo é avisado; com o tempo, some", async () => {
    const { cookie, storeId } = await setup("chk-agenda");
    await prisma.store.update({ where: { id: storeId }, data: { prepMinutesDelivery: null, prepMinutesPickup: null } });
    expect(ids(await check(cookie))).toContain("SCHEDULED_NO_PREP_TIME");
    await prisma.store.update({ where: { id: storeId }, data: { prepMinutesDelivery: 30 } });
    expect(ids(await check(cookie))).not.toContain("SCHEDULED_NO_PREP_TIME");
  });
});
