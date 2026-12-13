// SAÚDE DA PLATAFORMA (/api/platform/health): só ADMIN da plataforma, sem dado pessoal, e o mapa do pedido só cita rotas e jobs que existem.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@meucardapio/db";
import { createPlatformAdmin, makeApp, platformLogin, registerStore, resetDb } from "./helpers";
import { ORDER_FLOW_EDGES, ORDER_FLOW_NODES } from "../src/lib/health/orderFlow";
import { clearBusinessCache } from "../src/lib/health/platformHealth";
import { NOT_FOUND_ROUTE_KEY } from "../src/lib/health/routeMetrics";

vi.mock("../src/lib/email", () => ({
  sendPasswordResetEmail: vi.fn(),
  sendMfaCodeEmail: vi.fn(),
  sendLoginAlertEmail: vi.fn(),
  sendPaymentReconnectEmail: vi.fn(),
  sendCreditChangeEmail: vi.fn(async () => {}),
}));
vi.setConfig({ testTimeout: 40_000 });

describe("saúde da plataforma", () => {
  let app: ReturnType<typeof makeApp>;
  beforeEach(async () => {
    clearBusinessCache();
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
  async function staff(role: "ADMIN" | "SUPPORT") {
    const created = await createPlatformAdmin(role);
    return (await platformLogin(app, created.email, created.password)).cookie!;
  }
  const health = (cookie?: string, window = "1h") =>
    app.inject({ method: "GET", url: `/api/platform/health?window=${window}`, headers: cookie ? { cookie } : {} });

  it("sem sessão da plataforma = 401; SUPPORT = 403; cookie de LOJA não abre", async () => {
    expect((await health()).statusCode).toBe(401);
    expect((await health(await staff("SUPPORT"))).statusCode).toBe(403);
    const { cookie } = await registerStore(app);
    expect((await health(cookie!)).statusCode).toBe(401);
  });

  it("ADMIN recebe o retrato completo: tráfego, caminho do pedido, servidor e alertas", async () => {
    const cookie = await staff("ADMIN");
    const r = await health(cookie, "15m");
    expect(r.statusCode, r.body).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    const body = json(r);
    expect(body.window).toBe("15m");
    expect(["ok", "warn", "fail", "idle"]).toContain(body.overall);
    expect(body.flow.stages.length).toBeGreaterThanOrEqual(8);
    expect(body.server.database.ok).toBe(true);
    expect(body.server.process.memory.heapLimitMb).toBeGreaterThan(0);
    expect(Array.isArray(body.server.jobs.list)).toBe(true);
    // janela inválida cai no padrão
    expect(json(await health(cookie, "7d")).window).toBe("1h");
  });

  it("conta pelo MODELO da rota: 404 de rota inexistente separado, URL real (slug, id) nunca aparece", async () => {
    const cookie = await staff("ADMIN");
    const before = json(await health(cookie, "15m")).metrics;
    const countOf = (m: { routes: { route: string; count: number }[] }, route: string) => m.routes.find((x) => x.route === route)?.count ?? 0;
    await app.inject({ method: "GET", url: "/stores/loja-secreta-xyz/menu" });
    await app.inject({ method: "GET", url: "/rota/que/nao/existe?token=segredo123" });
    await app.inject({ method: "OPTIONS", url: "/api/orders", headers: { origin: "http://localhost:3000", "access-control-request-method": "POST" } });
    await app.inject({ method: "GET", url: "/health" });
    const r = await health(cookie, "15m");
    const after = json(r).metrics;
    expect(countOf(after, "GET /stores/:slug/menu") - countOf(before, "GET /stores/:slug/menu")).toBe(1);
    expect(countOf(after, NOT_FOUND_ROUTE_KEY) - countOf(before, NOT_FOUND_ROUTE_KEY)).toBe(1);
    expect(after.routes.some((x: { route: string }) => x.route.startsWith("OPTIONS ") || x.route === "GET /health")).toBe(false);
    expect(r.body).not.toContain("loja-secreta-xyz");
    expect(r.body).not.toContain("segredo123");
  });

  it("sem dado pessoal: nome, telefone e endereço do cliente não saem na resposta", async () => {
    const { cookie: owner, response } = await registerStore(app);
    const slug = json(response).store.slug as string;
    const cat = json(await app.inject({ method: "POST", url: "/api/catalog/categories", headers: { cookie: owner! }, payload: { name: "C" } })).category.id;
    const productId = json(await app.inject({ method: "POST", url: "/api/catalog/products", headers: { cookie: owner! }, payload: { categoryId: cat, name: "P", priceCents: 4000 } })).product.id;
    const created = await app.inject({
      method: "POST",
      url: `/stores/${slug}/orders`,
      payload: { type: "DELIVERY", paymentMethod: "DINHEIRO", items: [{ productId, quantity: 1 }], customerName: "Fulana Privadíssima", customerPhone: "21988887777", address: "Rua Escondida 42" },
    });
    expect(created.statusCode, created.body).toBe(201);
    const r = await health(await staff("ADMIN"), "15m");
    const body = json(r);
    for (const pii of ["Fulana", "21988887777", "Escondida", json(created).orderId]) expect(r.body).not.toContain(pii);
    const node = body.flow.stages.flatMap((s: { nodes: unknown[] }) => s.nodes).find((n: { id: string }) => n.id === "createStorefront");
    expect(node.business).toEqual({ key: "created_storefront", value: 1 });
    expect(node.count).toBeGreaterThanOrEqual(1);
    expect(node.level).toBe("ok");
  });

  it("o mapa do pedido só cita rotas registradas e jobs que existem; arestas ligam passos que existem", async () => {
    const missing = ORDER_FLOW_NODES.flatMap((node) => node.routes).filter((route) => {
      const [method, url] = route.split(" ");
      return !app.hasRoute({ method: method as "GET", url });
    });
    expect(missing).toEqual([]);
    const jobs = new Set(app.jobs.names());
    expect(ORDER_FLOW_NODES.flatMap((node) => node.jobs ?? []).filter((name) => !jobs.has(name))).toEqual([]);
    const ids = new Set(ORDER_FLOW_NODES.map((node) => node.id));
    expect(ids.size).toBe(ORDER_FLOW_NODES.length);
    expect(ORDER_FLOW_EDGES.filter((edge) => !ids.has(edge.from) || !ids.has(edge.to))).toEqual([]);
    // e a resposta confirma: nenhuma rota do mapa marcada como inexistente
    const body = json(await health(await staff("ADMIN")));
    expect(body.alerts.find((a: { id: string }) => a.id === "flow-drift")).toBeUndefined();
  });
});
