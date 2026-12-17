// MODALIDADES (docs/ANALISE-MODALIDADES.md): cada loja liga Entrega, Retirada e Mesa como quiser, na MESMA plataforma.
// Tabela: as combinações das três chaves × as entradas de pedido (vitrine, QR da mesa, painel, iFood).
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { serviceModesOf, type ServiceMode } from "@meucardapio/shared-types";
import { serviceModeOf } from "../src/lib/serviceModes";
import { resetLimits } from "../src/lib/slidingLimit";
import { orderService } from "../src/modules/orders/orders.module";
import { ensureRestrictedPlan, makeApp, registerStore, resetDb } from "./helpers";

const COMBINATIONS: ServiceMode[][] = [[], ["DELIVERY"], ["PICKUP"], ["TABLE"], ["DELIVERY", "PICKUP"], ["DELIVERY", "TABLE"], ["PICKUP", "TABLE"], ["DELIVERY", "PICKUP", "TABLE"]];
const switches = (on: readonly ServiceMode[]) => ({ deliveryEnabled: on.includes("DELIVERY"), pickupEnabled: on.includes("PICKUP"), tableEnabled: on.includes("TABLE") });

describe("regra pura das modalidades", () => {
  it("serviceModesOf devolve só as ligadas, na ordem de exibição", () => {
    for (const on of COMBINATIONS) expect(serviceModesOf(switches(on))).toEqual(on);
  });

  it("BALCAO é retirada quando o pedido vem de longe; venda no balcão e iFood não dependem de modalidade", () => {
    expect(serviceModeOf({ origin: "STOREFRONT", type: "BALCAO" })).toBe("PICKUP");
    for (const channel of ["TELEFONE", "WHATSAPP"]) expect(serviceModeOf({ origin: "MANUAL", type: "BALCAO", channel }), channel).toBe("PICKUP");
    for (const channel of ["BALCAO", "OUTRO", null, undefined]) expect(serviceModeOf({ origin: "MANUAL", type: "BALCAO", channel }), String(channel)).toBeNull();
    expect(serviceModeOf({ origin: "MANUAL", type: "DELIVERY" })).toBe("DELIVERY");
    expect(serviceModeOf({ origin: "TABLE", type: "MESA" })).toBe("TABLE");
    expect(serviceModeOf({ origin: "IFOOD", type: "DELIVERY" })).toBeNull();
  });
});

describe("modalidades por loja", { timeout: 120_000 }, () => {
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
    const store = json(response).store as { id: string; slug: string };
    const owner = { cookie: cookie! };
    const categoryId = json(await app.inject({ method: "POST", url: "/api/catalog/categories", headers: owner, payload: { name: "C" } })).category.id;
    const productId = json(await app.inject({ method: "POST", url: "/api/catalog/products", headers: owner, payload: { categoryId, name: "Pizza", priceCents: 4000 } })).product.id as string;
    const table = json(await app.inject({ method: "POST", url: "/api/tables", headers: owner, payload: { label: "1" } })).table as { id: string; qrToken: string };
    return { owner, store, productId, table, items: [{ productId, quantity: 1 }] };
  }
  type Loja = Awaited<ReturnType<typeof loja>>;
  const ligar = async (l: Loja, on: readonly ServiceMode[]) => {
    const r = await app.inject({ method: "POST", url: "/api/store/settings", headers: l.owner, payload: switches(on) });
    expect(r.statusCode, r.body).toBe(200);
    return json(r).store;
  };
  const vitrine = (l: Loja, body: Record<string, unknown>) => app.inject({ method: "POST", url: `/stores/${l.store.slug}/orders`, payload: { items: l.items, paymentMethod: "DINHEIRO", ...body } });
  const painel = (l: Loja, body: Record<string, unknown>) => app.inject({ method: "POST", url: "/api/orders", headers: l.owner, payload: { items: l.items, ...body } });
  const qr = (l: Loja, path: string, method: "GET" | "POST" = "POST", payload?: object) => app.inject({ method, url: `/stores/${l.store.slug}/tables/${l.table.qrToken}/${path}`, payload });
  const entrega = { type: "DELIVERY", address: "Rua A, 10", customerPhone: "21999990000" };
  const total = (l: Loja) => prisma.order.count({ where: { storeId: l.store.id } });
  const menuDe = async (l: Loja) => json(await app.inject({ method: "GET", url: `/stores/${l.store.slug}/menu` }));

  it("as combinações × as entradas: só passa o que está ligado; a recusa é 409 com o código da modalidade e nada é gravado", async () => {
    const l = await loja();
    const entradas: [string, ServiceMode, string, () => ReturnType<typeof painel>][] = [
      ["vitrine entrega", "DELIVERY", "DELIVERY_DISABLED", () => vitrine(l, entrega)],
      ["vitrine retirada", "PICKUP", "PICKUP_DISABLED", () => vitrine(l, { type: "BALCAO" })],
      ["QR da mesa", "TABLE", "TABLE_DISABLED", () => qr(l, "orders", "POST", { items: l.items })],
      ["painel entrega", "DELIVERY", "DELIVERY_DISABLED", () => painel(l, { ...entrega, paymentMethod: "DEBITO" })],
      ["painel retirada por telefone", "PICKUP", "PICKUP_DISABLED", () => painel(l, { type: "BALCAO", channel: "TELEFONE", paymentMethod: "DEBITO" })],
      ["painel mesa", "TABLE", "TABLE_DISABLED", () => painel(l, { type: "MESA", tableId: l.table.id })],
    ];
    for (const on of COMBINATIONS) {
      expect((await ligar(l, on)).serviceModes).toEqual(on);
      for (const [nome, mode, code, send] of entradas) {
        resetLimits();
        const antes = await total(l);
        const r = await send();
        const onde = `${nome} com [${on.join(", ")}]: ${r.body}`;
        if (on.includes(mode)) expect(r.statusCode, onde).toBe(201);
        else expect([r.statusCode, json(r).code], onde).toEqual([409, code]);
        expect(await total(l), onde).toBe(antes + (on.includes(mode) ? 1 : 0));
      }
      // venda no balcão: sempre permitida
      const balcao = await painel(l, { type: "BALCAO", channel: "BALCAO", paymentMethod: "DEBITO" });
      expect(balcao.statusCode, `balcão com [${on.join(", ")}]: ${balcao.body}`).toBe(201);
      await prisma.order.deleteMany({ where: { storeId: l.store.id } }); // não esbarra no teto de pedidos abertos da mesa
    }
  });

  it("trava na criação: rota que esquecesse de conferir é recusada, e o número do pedido não é gasto; iFood passa", async () => {
    const l = await loja();
    await ligar(l, []);
    const criar = (origin: "STOREFRONT" | "TABLE" | "MANUAL" | "IFOOD", type: "DELIVERY" | "BALCAO" | "MESA") =>
      orderService.create({ origin, storeId: l.store.id, items: [], release: false, fields: () => ({ type, status: "PENDENTE", subtotalCents: 0, totalCents: 0 }) });
    await expect(criar("STOREFRONT", "DELIVERY")).rejects.toMatchObject({ statusCode: 409, code: "DELIVERY_DISABLED" });
    await expect(criar("STOREFRONT", "BALCAO")).rejects.toMatchObject({ code: "PICKUP_DISABLED" });
    await expect(criar("TABLE", "MESA")).rejects.toMatchObject({ code: "TABLE_DISABLED" });
    expect(await total(l)).toBe(0);
    expect((await criar("IFOOD", "DELIVERY")).code).toBe("0001");
  });

  it("desligar não mexe no que está aberto: o pedido anda, a conta da mesa é paga; a mesma chave de envio devolve o pedido", async () => {
    const l = await loja();
    const headers = { "idempotency-key": "0f0e0d0c-1111-4222-8333-444455556666" };
    const enviar = () => app.inject({ method: "POST", url: `/stores/${l.store.slug}/tables/${l.table.qrToken}/orders`, headers, payload: { items: l.items } });
    const feito = await enviar();
    expect(feito.statusCode, feito.body).toBe(201);
    const { orderId } = json(feito);
    await ligar(l, ["DELIVERY"]);
    expect(json(await enviar()).orderId).toBe(orderId);
    for (const to of ["CONFIRMADO", "EM_PREPARO"]) {
      const r = await app.inject({ method: "POST", url: `/api/orders/${orderId}/transition`, headers: l.owner, payload: { to } });
      expect(r.statusCode, r.body).toBe(200);
    }
    const conta = await qr(l, "ask-bill");
    expect(json(conta)).toEqual({ notified: true });
    const recebido = await app.inject({ method: "POST", url: `/api/tables/${l.table.id}/receive`, headers: l.owner, payload: { paymentMethod: "DEBITO" } });
    expect(recebido.statusCode, recebido.body).toBeLessThan(300);
    // conta fechada: a mesa desligada não chama mais ninguém
    resetLimits();
    const depois = await qr(l, "call-waiter");
    expect([depois.statusCode, json(depois).code]).toEqual([409, "TABLE_DISABLED"]);
  });

  it("cardápio público e painel recebem a lista pronta; mesa desligada: QR abre o cardápio sem pedir e a reserva online some", async () => {
    const l = await loja();
    await prisma.store.update({ where: { id: l.store.id }, data: { reservationsOnline: true } });
    await prisma.subscription.update({ where: { storeId: l.store.id }, data: { status: "ACTIVE", currentPeriodEnd: new Date(Date.now() + 86_400_000), plan: { connect: { code: "PRO" } } } });
    expect((await menuDe(l)).store).toMatchObject({ serviceModes: ["DELIVERY", "PICKUP", "TABLE"], reservations: true });
    expect(json(await qr(l, "menu", "GET")).qr.orderingEnabled).toBe(true);
    await ligar(l, ["PICKUP"]);
    expect((await menuDe(l)).store).toMatchObject({ serviceModes: ["PICKUP"], reservations: false });
    const mesa = await qr(l, "menu", "GET");
    expect([mesa.statusCode, json(mesa).qr.orderingEnabled]).toEqual([200, false]);
    const painelMesas = json(await app.inject({ method: "GET", url: "/api/tables", headers: l.owner }));
    expect(painelMesas.settings).toMatchObject({ tableEnabled: false, qrOrderingEnabled: true }); // a chave do QR fica guardada
    expect(painelMesas.tables).toHaveLength(1); // as mesas também
  });

  it("só garçom: Mesa ligada com o QR desligado recusa o QR e aceita o painel", async () => {
    const l = await loja();
    await ligar(l, ["TABLE"]);
    await prisma.store.update({ where: { id: l.store.id }, data: { qrOrderingEnabled: false } });
    const cliente = await qr(l, "orders", "POST", { items: l.items });
    expect([cliente.statusCode, json(cliente).code]).toEqual([409, "QR_ORDERING_DISABLED"]);
    expect((await painel(l, { type: "MESA", tableId: l.table.id })).statusCode).toBe(201);
  });

  it("plano sem `table_qr`: o QR responde como desligado, sem citar plano; o garçom continua lançando", async () => {
    const l = await loja();
    const code = await ensureRestrictedPlan();
    await prisma.plan.update({ where: { code }, data: { features: [] } });
    await prisma.subscription.update({ where: { storeId: l.store.id }, data: { status: "ACTIVE", currentPeriodEnd: new Date(Date.now() + 86_400_000), plan: { connect: { code } } } });
    expect(json(await qr(l, "menu", "GET")).qr.orderingEnabled).toBe(false);
    const r = await qr(l, "orders", "POST", { items: l.items });
    expect([r.statusCode, json(r).code]).toEqual([409, "QR_ORDERING_DISABLED"]);
    expect(r.body).not.toMatch(/plano/i);
    expect((await painel(l, { type: "MESA", tableId: l.table.id })).statusCode).toBe(201);
    await prisma.plan.update({ where: { code }, data: { features: ["table_qr"] } });
  });

  it("diagnóstico: loja só de mesa é válida; sem mesa ativa (ou com a Mesa desligada) não há como atender", async () => {
    const l = await loja();
    const ids = async () => (json(await app.inject({ method: "GET", url: "/api/setup-check", headers: l.owner })).issues as { id: string }[]).map((i) => i.id);
    await ligar(l, ["TABLE"]);
    expect(await ids()).not.toContain("NO_ORDER_TYPE");
    await prisma.table.update({ where: { id: l.table.id }, data: { active: false } });
    expect(await ids()).toContain("NO_ORDER_TYPE");
    await prisma.table.update({ where: { id: l.table.id }, data: { active: true } });
    await ligar(l, []);
    await prisma.store.update({ where: { id: l.store.id }, data: { qrOrderingEnabled: false } });
    const semMesa = await ids();
    expect(semMesa).toContain("NO_ORDER_TYPE");
    expect(semMesa).not.toContain("QR_ORDERING_OFF"); // QR desligado não é aviso de quem não atende mesa
  });

  it("isolamento: desligar numa loja não afeta a outra", async () => {
    const [a, b] = [await loja(), await loja()];
    await ligar(a, ["TABLE"]);
    expect((await vitrine(a, entrega)).statusCode).toBe(409);
    expect((await vitrine(b, entrega)).statusCode).toBe(201);
  });
});
