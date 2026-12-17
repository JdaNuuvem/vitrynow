// SALÃO 3D (HUD): tempo médio de preparo e de atendimento do dia, a partir do histórico real de status dos pedidos de mesa.
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { summarizeServiceTimes } from "../src/lib/serviceTime";
import { resetLimits } from "../src/lib/slidingLimit";
import { makeApp, registerStore, resetDb } from "./helpers";

const at = (min: number) => new Date(Date.parse("2026-12-16T15:00:00.000Z") + min * 60_000);
const mark = (status: string, min: number) => ({ status, createdAt: at(min) });

describe("tempo médio — regra pura", () => {
  it("preparo = aceito → pronto; atendimento = feito → entregue; só o que terminou desde o início do dia", () => {
    const since = at(0);
    const orders = [
      // feito às 0, aceito às 2, pronto às 12, entregue às 15: preparo 10 min, atendimento 15 min
      { createdAt: at(0), history: [mark("CONFIRMADO", 2), mark("PRONTO", 12), mark("CONCLUIDO", 15)] },
      // feito às 5, aceito às 5, pronto às 25, ainda não entregue: preparo 20 min, sem atendimento
      { createdAt: at(5), history: [mark("CONFIRMADO", 5), mark("PRONTO", 25)] },
      // terminou ONTEM (antes do início do dia): fica de fora
      { createdAt: at(-120), history: [mark("CONFIRMADO", -118), mark("PRONTO", -100), mark("CONCLUIDO", -90)] },
      // só aceito: nada a medir
      { createdAt: at(30), history: [mark("CONFIRMADO", 31)] },
    ];
    expect(summarizeServiceTimes(orders, since)).toEqual({ prepAvgSeconds: 15 * 60, prepCount: 2, serveAvgSeconds: 15 * 60, serveCount: 1 });
  });

  it("pronto desfeito e refeito: vale o 1º pronto depois do aceite; sem pedidos = médias nulas", () => {
    const orders = [{ createdAt: at(0), history: [mark("CONFIRMADO", 1), mark("PRONTO", 9), mark("CONFIRMADO", 10), mark("PRONTO", 20)] }];
    expect(summarizeServiceTimes(orders, at(0))).toMatchObject({ prepAvgSeconds: 8 * 60, prepCount: 1 });
    expect(summarizeServiceTimes([], at(0))).toEqual({ prepAvgSeconds: null, prepCount: 0, serveAvgSeconds: null, serveCount: 0 });
  });
});

describe("GET /api/tables/service-time", () => {
  let app: ReturnType<typeof makeApp>;
  beforeEach(async () => {
    resetLimits();
    app = makeApp();
    await app.ready();
  });
  // limpa DEPOIS (como os outros arquivos): o próximo arquivo parte do banco vazio
  afterEach(async () => {
    await app.close();
    await resetDb();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("conta os pedidos de mesa servidos hoje; cancelado e outra loja não entram; sem sessão = 401", async () => {
    const loja = async () => {
      const { cookie, response } = await registerStore(app);
      const store = JSON.parse(response.body).store as { slug: string };
      const cat = JSON.parse((await app.inject({ method: "POST", url: "/api/catalog/categories", headers: { cookie: cookie! }, payload: { name: "C" } })).body).category.id;
      const product = JSON.parse((await app.inject({ method: "POST", url: "/api/catalog/products", headers: { cookie: cookie! }, payload: { categoryId: cat, name: "Prato", priceCents: 3000 } })).body).product.id as string;
      const mesa = JSON.parse((await app.inject({ method: "POST", url: "/api/tables", headers: { cookie: cookie! }, payload: { label: "1" } })).body).table as { qrToken: string };
      const pedido = async (steps: string[]) => {
        resetLimits();
        const r = await app.inject({ method: "POST", url: `/stores/${store.slug}/tables/${mesa.qrToken}/orders`, payload: { items: [{ productId: product, quantity: 1 }] } });
        expect(r.statusCode, r.body).toBe(201);
        const id = JSON.parse(r.body).orderId as string;
        for (const to of steps) expect((await app.inject({ method: "POST", url: `/api/orders/${id}/transition`, headers: { cookie: cookie! }, payload: { to } })).statusCode).toBe(200);
        return id;
      };
      return { owner: cookie!, pedido };
    };
    const a = await loja();
    const b = await loja();
    await a.pedido(["CONFIRMADO", "EM_PREPARO", "PRONTO", "CONCLUIDO"]);
    await a.pedido(["CONFIRMADO", "EM_PREPARO", "PRONTO"]);
    // ficou pronto e depois foi cancelado (o cancelamento tem rota própria; aqui só importa que não entra na média)
    const cancelado = await a.pedido(["CONFIRMADO", "EM_PREPARO", "PRONTO"]);
    await prisma.order.update({ where: { id: cancelado }, data: { status: "CANCELADO" } });
    await b.pedido(["CONFIRMADO", "EM_PREPARO", "PRONTO", "CONCLUIDO"]);

    expect((await app.inject({ method: "GET", url: "/api/tables/service-time" })).statusCode).toBe(401);
    const r = await app.inject({ method: "GET", url: "/api/tables/service-time", headers: { cookie: a.owner } });
    expect(r.statusCode).toBe(200);
    const body = JSON.parse(r.body);
    expect(body).toMatchObject({ prepCount: 2, serveCount: 1 });
    expect(body.prepAvgSeconds).toBeGreaterThanOrEqual(0);
    expect(Date.parse(body.since)).toBeLessThanOrEqual(Date.now());
  });
});
