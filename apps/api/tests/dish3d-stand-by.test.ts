// PRATO 3D EM STAND-BY (decisão do dono, 18/12/2026): chave DISH3D_ENABLED (shared-types). Desligada, o recurso some sem apagar nada:
// rotas do 3D 503, cardápio sem o modelo (mesmo publicado), planos/entitlements sem `dish_3d`, guia sem o passo e sem venda de créditos.
// A chave é forçada aqui (desligada e ligada), para o teste valer qualquer que seja o valor da constante.
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { DISH3D_ENABLED, ONBOARDING_GUIDE_STEP_IDS } from "@meucardapio/shared-types";
import { creditPackages } from "../src/lib/creditPurchase";
import { FakeDish3dProvider, getDish3dProvider, setDish3dProvider } from "../src/lib/dish3dProvider";
import { dish3dEnabled, setDish3dEnabledForTests } from "../src/lib/dish3dSwitch";
import { planFeatures } from "../src/lib/entitlements";
import { makeApp, registerStore, resetDb } from "./helpers";

describe("prato 3D em stand-by — chave", () => {
  afterEach(() => {
    setDish3dEnabledForTests(undefined);
    setDish3dProvider(undefined);
  });

  it("sem forçar, vale a constante DISH3D_ENABLED; o guia só tem o passo com ela ligada", () => {
    expect(dish3dEnabled()).toBe(DISH3D_ENABLED);
    expect(ONBOARDING_GUIDE_STEP_IDS.includes("DISH_3D")).toBe(DISH3D_ENABLED);
  });

  it("desligada: sem provedor (nem o de teste), sem `dish_3d` no plano e sem pacote de créditos à venda", () => {
    setDish3dProvider(new FakeDish3dProvider());
    const env = { CREDIT_PACKAGES: "300:9,90", ABACATEPAY_API_KEY: "k" } as NodeJS.ProcessEnv;
    setDish3dEnabledForTests(false);
    expect(getDish3dProvider()).toBeNull();
    expect(planFeatures({ features: ["floor_3d", "dish_3d"] })).toEqual(["floor_3d"]);
    expect(creditPackages(env)).toEqual([]);
    setDish3dEnabledForTests(true);
    expect(getDish3dProvider()).not.toBeNull();
    expect(planFeatures({ features: ["floor_3d", "dish_3d"] })).toEqual(["floor_3d", "dish_3d"]);
    expect(creditPackages(env)).toEqual([{ credits: 300, priceCents: 990 }]);
  });
});

describe("prato 3D em stand-by — rotas", () => {
  let app: ReturnType<typeof makeApp>;
  beforeEach(async () => {
    setDish3dEnabledForTests(false);
    app = makeApp();
    await app.ready();
  });
  afterEach(async () => {
    setDish3dEnabledForTests(undefined);
    await app.close();
    await resetDb();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("painel: o 3D e a compra de créditos respondem 503 DISH3D_UNAVAILABLE; os planos à venda não listam o 3D", async () => {
    const { cookie } = await registerStore(app);
    for (const [method, url] of [["GET", "/api/dish3d"], ["POST", "/api/store/credits/purchase"], ["GET", "/api/products/x/3d"]] as const) {
      const res = await app.inject({ method, url, headers: { cookie: cookie! }, payload: method === "POST" ? { credits: 300 } : undefined });
      expect(res.statusCode, `${method} ${url}`).toBe(503);
      expect(JSON.parse(res.body).code).toBe("DISH3D_UNAVAILABLE");
    }
    const plans = JSON.parse((await app.inject({ method: "GET", url: "/api/plans", headers: { cookie: cookie! } })).body).plans as { code: string; features: string[] }[];
    expect(plans.some((plan) => plan.features.includes("dish_3d"))).toBe(false);
    expect(plans.find((plan) => plan.code === "PRO")?.features).toContain("floor_3d");
    // Nada foi apagado: o plano gravado continua com o recurso (religar = trocar a chave).
    expect((await prisma.plan.findUniqueOrThrow({ where: { code: "PRO" } })).features).toContain("dish_3d");
  });

  it("cardápio: modelo PUBLICADO não sai na vitrine enquanto o 3D está em stand-by (e volta ao religar)", async () => {
    const { response } = await registerStore(app);
    const storeId = (JSON.parse(response.body) as { store: { id: string } }).store.id;
    const slug = (await prisma.store.findUniqueOrThrow({ where: { id: storeId } })).slug;
    const category = await prisma.category.create({ data: { storeId, name: "Pratos" } });
    await prisma.product.create({
      data: { storeId, categoryId: category.id, name: "Ramen", priceCents: 4500, model3dUrl: "https://exemplo.invalid/m.glb", model3dPublished: true, model3dWidthMm: 180 },
    });
    const ramen = async () => {
      const menu = JSON.parse((await app.inject({ method: "GET", url: `/stores/${slug}/menu` })).body) as { categories: { products: { name: string; model3dUrl: string | null; model3dWidthMm: number | null }[] }[] };
      return menu.categories.flatMap((c) => c.products).find((p) => p.name === "Ramen")!;
    };
    expect(await ramen()).toMatchObject({ model3dUrl: null, model3dWidthMm: null });
    setDish3dEnabledForTests(true);
    expect(await ramen()).toMatchObject({ model3dUrl: "https://exemplo.invalid/m.glb", model3dWidthMm: 180 });
  });
});
