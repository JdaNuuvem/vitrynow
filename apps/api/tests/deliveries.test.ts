// GESTÃO DE ENTREGAS — atribuição validada, distribuição automática, ocorrência, fechamento sem pagar duas vezes, cancelamento de
// pagamento (com o caixa), exclusão que preserva histórico e permissões do dinheiro.
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { resetLimits } from "../src/lib/slidingLimit";
import { makeApp, registerStore, resetDb } from "./helpers";

describe("entregadores e entregas", () => {
  let app: ReturnType<typeof makeApp>;
  beforeEach(async () => { resetLimits(); app = makeApp(); await app.ready(); });
  afterEach(async () => { await app.close(); await resetDb(); });
  afterAll(async () => { await prisma.$disconnect(); });
  const json = (r: { body: string }) => JSON.parse(r.body);

  async function loja() {
    const slug = `ent-${Math.random().toString(36).slice(2, 8)}`;
    const { cookie } = await registerStore(app, { slug, code: slug.slice(-4).toUpperCase() });
    const owner = cookie!;
    const call = (method: "GET" | "POST" | "PUT", url: string, payload?: unknown, as = owner) => app.inject({ method, url, headers: { cookie: as }, payload: payload as never });
    const categoryId = json(await call("POST", "/api/catalog/categories", { name: "Lanches" })).category.id;
    const productId = json(await call("POST", "/api/catalog/products", { categoryId, name: "Combo", priceCents: 1500 })).product.id;
    const email = `st-${Math.random().toString(36).slice(2, 8)}@t.com`;
    await call("POST", "/api/users", { email, password: "provisoria-12" });
    const staff = ((await app.inject({ method: "POST", url: "/auth/login", payload: { email, password: "provisoria-12" } })).headers["set-cookie"] as string).split(";")[0];
    const pedido = async (type = "DELIVERY") => {
      const r = await app.inject({ method: "POST", url: `/stores/${slug}/orders`, payload: { type, customerName: "Cliente", customerPhone: "21999990000", address: "Rua A, 10", items: [{ productId, quantity: 1 }], paymentMethod: "DINHEIRO" } });
      expect(r.statusCode, r.body).toBe(201);
      return json(r).orderId as string;
    };
    const mover = async (id: string, ...to: string[]) => { for (const s of to) expect((await call("POST", `/api/orders/${id}/transition`, { to: s })).statusCode).toBe(200); };
    const entregador = async (body: Record<string, unknown>) => { const r = await call("POST", "/api/deliverers", body); expect(r.statusCode, r.body).toBe(201); return json(r).deliverer.id as string; };
    return { call, staff, pedido, mover, entregador };
  }

  it("só atribui pedido de entrega aceito, a entregador ativo e disponível; troca fica no histórico", async () => {
    const l = await loja();
    const joao = await l.entregador({ name: "João", payMode: "POR_ENTREGA", perDeliveryCents: 700 });
    const ana = await l.entregador({ name: "Ana" });
    const pendente = await l.pedido();
    expect(json(await l.call("POST", `/api/orders/${pendente}/deliverer`, { delivererId: joao })).code).toBe("ORDER_NOT_ASSIGNABLE");
    const balcao = await l.pedido("BALCAO");
    await l.mover(balcao, "CONFIRMADO");
    expect(json(await l.call("POST", `/api/orders/${balcao}/deliverer`, { delivererId: joao })).code).toBe("ORDER_NOT_DELIVERY");
    await l.mover(pendente, "CONFIRMADO");
    await l.call("POST", `/api/deliverers/${ana}`, { available: false });
    expect(json(await l.call("POST", `/api/orders/${pendente}/deliverer`, { delivererId: ana })).code).toBe("DELIVERER_UNAVAILABLE");
    expect((await l.call("POST", `/api/orders/${pendente}/deliverer`, { delivererId: joao })).statusCode).toBe(200);
    const o = await prisma.order.findUniqueOrThrow({ where: { id: pendente } });
    expect(o.delivererFeeCents).toBe(700); // valor copiado na atribuição
    await l.call("POST", `/api/deliverers/${ana}`, { available: true });
    expect((await l.call("POST", `/api/orders/${pendente}/deliverer`, { delivererId: ana })).statusCode).toBe(200);
    const types = (await prisma.delivererEvent.findMany({ where: { orderId: pendente }, orderBy: { createdAt: "asc" } })).map((e) => `${e.type}`);
    expect(types).toEqual(["ASSIGNED", "UNASSIGNED", "ASSIGNED"]);
  });

  it("distribuição automática respeita disponibilidade e o limite por entregador", async () => {
    const l = await loja();
    await l.call("PUT", "/api/deliveries/rules", { deliveryMaxPerDeliverer: 1 });
    const joao = await l.entregador({ name: "João" });
    const ana = await l.entregador({ name: "Ana" });
    await l.entregador({ name: "Fora", available: false });
    const ids = [await l.pedido(), await l.pedido(), await l.pedido()];
    for (const id of ids) await l.mover(id, "CONFIRMADO");
    const r = json(await l.call("POST", "/api/deliveries/auto-assign", {}, l.staff));
    expect(r.assigned).toHaveLength(2);
    expect(new Set(r.assigned.map((a: { delivererId: string }) => a.delivererId))).toEqual(new Set([joao, ana]));
    expect(r.skipped).toHaveLength(1);
    expect(r.skipped[0].reason).toContain("1 entrega");
    const board = json(await l.call("GET", "/api/deliveries?state=AGUARDANDO_ENTREGADOR")).deliveries;
    expect(board.map((d: { id: string }) => d.id)).toEqual([r.skipped[0].orderId]);
  });

  it("fechamento paga cada entrega uma vez; cancelar devolve ao caixa e libera para pagar de novo", async () => {
    const l = await loja();
    const joao = await l.entregador({ name: "João", payMode: "DIARIA_MAIS_ENTREGA", perDeliveryCents: 500, dailyCents: 3000 });
    const a = await l.pedido();
    const b = await l.pedido();
    for (const id of [a, b]) {
      await l.mover(id, "CONFIRMADO");
      await l.call("POST", `/api/orders/${id}/deliverer`, { delivererId: joao });
      // A13: concluir em dinheiro exige caixa aberto; aqui o caixa precisa estar FECHADO no pagamento, então o dinheiro já conta como recebido antes.
      await prisma.order.update({ where: { id }, data: { paidAt: new Date(Date.now() - 60_000) } });
      await l.mover(id, "EM_PREPARO", "PRONTO", "SAIU_PARA_ENTREGA", "CONCLUIDO");
    }
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
    const preview = json(await l.call("GET", `/api/deliverers/${joao}/payout-preview?from=${today}&to=${today}`));
    expect(preview.deliveries).toHaveLength(2);
    expect(preview.days).toEqual([today]);
    expect(preview.totalCents).toBe(500 * 2 + 3000);
    expect((await l.call("GET", `/api/deliverers/${joao}/payout-preview?from=${today}&to=${today}`, undefined, l.staff)).statusCode).toBe(403);

    // pago com dinheiro do caixa: precisa de caixa aberto
    const body = { from: today, to: today, orderIds: [a, b], days: [today], bonusCents: 200, discountCents: 100, method: "DINHEIRO_CAIXA" };
    expect(json(await l.call("POST", `/api/deliverers/${joao}/payouts`, body)).code).toBe("CASH_CLOSED");
    await l.call("POST", "/api/cashier/open", { openingBalanceCents: 10_000 });
    const paid = await l.call("POST", `/api/deliverers/${joao}/payouts`, body);
    expect(paid.statusCode, paid.body).toBe(201);
    const payout = json(paid).payout;
    expect(payout.totalCents).toBe(1000 + 3000 + 200 - 100);
    expect(await prisma.cashMovement.count({ where: { type: "SANGRIA", amountCents: 4100 } })).toBe(1);
    // de novo: nada mais a pagar, e repetir a mesma lista é recusado
    expect(json(await l.call("GET", `/api/deliverers/${joao}/payout-preview?from=${today}&to=${today}`)).totalCents).toBe(0);
    expect(json(await l.call("POST", `/api/deliverers/${joao}/payouts`, body)).code).toBe("PAYOUT_STALE");
    // não troca entregador de entrega paga
    // cancelar: dinheiro volta ao caixa e tudo fica pendente de novo
    const cancel = await l.call("POST", `/api/deliverer-payouts/${payout.id}/cancel`);
    expect(cancel.statusCode, cancel.body).toBe(200);
    expect(await prisma.cashMovement.count({ where: { type: "SUPRIMENTO", amountCents: 4100 } })).toBe(1);
    expect(json(await l.call("GET", `/api/deliverers/${joao}/payout-preview?from=${today}&to=${today}`)).totalCents).toBe(4000);
    expect(json(await l.call("POST", `/api/deliverer-payouts/${payout.id}/cancel`)).code).toBe("PAYOUT_ALREADY_CANCELED");
  });

  it("ocorrência, cancelamento com entregador no histórico, exclusão só sem histórico, valores só do dono", async () => {
    const l = await loja();
    expect(json(await l.call("POST", "/api/deliverers", { name: "X", perDeliveryCents: 900 }, l.staff)).code).toBe("DELIVERER_PAY_OWNER_ONLY");
    const joao = await l.entregador({ name: "João", perDeliveryCents: 500 });
    const novo = await l.entregador({ name: "Novo" });
    const id = await l.pedido();
    await l.mover(id, "CONFIRMADO");
    await l.call("POST", `/api/orders/${id}/deliverer`, { delivererId: joao }, l.staff);
    expect((await l.call("POST", `/api/orders/${id}/delivery-issue`, { issue: "Cliente não atende" }, l.staff)).statusCode).toBe(201);
    expect(json(await l.call("GET", "/api/deliveries?state=COM_PROBLEMA")).deliveries).toHaveLength(1);
    expect(json(await l.call("GET", "/api/deliveries/overview")).alerts.issues).toHaveLength(1);
    expect((await l.call("POST", `/api/orders/${id}/cancel`, { reason: { code: "ITEM_EM_FALTA" } })).statusCode).toBe(200);
    expect(await prisma.delivererEvent.count({ where: { delivererId: joao, type: "ORDER_CANCELED" } })).toBe(1);
    expect((await l.call("POST", `/api/deliverers/${joao}/delete`)).statusCode).toBe(409);
    expect((await l.call("POST", `/api/deliverers/${novo}/delete`)).statusCode).toBe(200);
    const staffList = json(await l.call("GET", "/api/deliverers", undefined, l.staff)).deliverers;
    expect(staffList[0].perDeliveryCents).toBeUndefined();
    const report = json(await l.call("GET", "/api/deliveries/report"));
    expect(report.deliverers.find((r: { delivererId: string }) => r.delivererId === joao)).toMatchObject({ canceled: 1, issues: 1 });
  });
});
