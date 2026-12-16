// iFood (app centralizado): vínculo da loja, polling → gravar → ACK, pedido criado a partir do PLACED, status do painel
// indo para o iFood pela fila, eventos de lá mudando o status aqui, cancelamento pedido ao iFood. iFood simulado (fetch falso).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { IfoodClient, setIfoodClientForTests, type IfoodEventPayload } from "../src/modules/ifood/ifood.client";
import { mapIfoodOrder, pickCancelCode, statusForEvent } from "../src/modules/ifood/ifood.mapping";
import { ifoodPollJob, ifoodSyncJob } from "../src/jobs/ifood";
import { resetLimits } from "../src/lib/slidingLimit";
import { makeApp, registerStore, resetDb } from "./helpers";

const MERCHANT = "6b487a27-c4fc-4f26-b05e-3967c2331882";
const ORDER = "07110e1b-8191-4670-baed-407219481ffb";

function details(overrides: Record<string, unknown> = {}) {
  return {
    id: ORDER,
    displayId: "4821",
    createdAt: "2026-12-07T18:00:00.000Z",
    category: "FOOD",
    orderTiming: "IMMEDIATE",
    orderType: "DELIVERY",
    isTest: true,
    salesChannel: "IFOOD",
    merchant: { id: MERCHANT, name: "Restaurante Teste" },
    customer: { id: "c1", name: "Cliente Teste", documentNumber: "12345678909", phone: { number: "0800 700 3050", localizer: "61602667" } },
    delivery: {
      mode: "DEFAULT",
      deliveredBy: "MERCHANT",
      pickupCode: "9034",
      observations: "Deixar na portaria",
      deliveryAddress: { formattedAddress: "Rua X, 20A", neighborhood: "Centro", complement: "Apto 101", city: "São Paulo", state: "SP", reference: "perto da praça" },
    },
    items: [
      {
        index: 1,
        id: "i1",
        name: "X-Burger",
        externalCode: "XB01",
        quantity: 2,
        unit: "UN",
        unitPrice: 25,
        optionsPrice: 4,
        totalPrice: 58,
        price: 50,
        observations: "Sem cebola",
        options: [{ index: 1, id: "o1", name: "Bacon", groupName: "Adicionais", quantity: 1, unitPrice: 2, addition: 0, price: 4 }],
      },
      { index: 2, id: "i2", name: "Refri lata", quantity: 1, unit: "UN", unitPrice: 6, totalPrice: 6, price: 6 },
    ],
    benefits: [{ value: 5, target: "CART", sponsorshipValues: [{ name: "IFOOD", value: 5 }, { name: "MERCHANT", value: 0 }] }],
    total: { subTotal: 64, deliveryFee: 8, benefits: 5, additionalFees: 0, orderAmount: 67 },
    payments: { prepaid: 0, pending: 67, methods: [{ value: 67, currency: "BRL", type: "OFFLINE", method: "CASH", cash: { changeFor: 100 } }] },
    ...overrides,
  };
}

/** iFood falso: guarda as chamadas, devolve fila de eventos e detalhes. */
class FakeIfood {
  calls: Array<{ method: string; path: string; body?: unknown; headers: Record<string, string> }> = [];
  pending: IfoodEventPayload[] = [];
  acked = new Set<string>();
  orders = new Map<string, unknown>();
  merchants = [{ id: MERCHANT, name: "Restaurante Teste" }];
  tokens = 0;
  failNext: number | null = null;

  fetch = (async (url: string, init?: RequestInit) => {
    const u = new URL(url);
    const path = u.pathname + u.search;
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    const body = typeof init?.body === "string" && headers["content-type"] === "application/json" ? JSON.parse(init.body) : init?.body;
    this.calls.push({ method: init?.method ?? "GET", path, body, headers });
    const json = (status: number, data?: unknown) => new Response(data === undefined ? null : JSON.stringify(data), { status });
    if (u.pathname === "/authentication/v1.0/oauth/token") {
      this.tokens += 1;
      return json(200, { accessToken: `tok-${this.tokens}`, type: "bearer", expiresIn: 21600 });
    }
    if (this.failNext !== null) {
      const status = this.failNext;
      this.failNext = null;
      return json(status, { message: "falha simulada" });
    }
    if (u.pathname === "/events/v1.0/events:polling") {
      const out = this.pending.filter((e) => !this.acked.has(e.id));
      return out.length ? json(200, out) : json(204);
    }
    if (u.pathname === "/events/v1.0/events/acknowledgment") {
      for (const e of body as Array<{ id: string }>) this.acked.add(e.id);
      return json(202);
    }
    if (u.pathname === "/merchant/v1.0/merchants") return json(200, this.merchants);
    const m = u.pathname.match(/^\/order\/v1\.0\/orders\/([^/]+)(?:\/(\w+))?$/);
    if (m) {
      const [, id, action] = m;
      if (!action) return this.orders.has(id) ? json(200, this.orders.get(id)) : json(404, { message: "not found" });
      if (action === "cancellationReasons") return json(200, [{ cancelCodeId: "503", description: "Item indisponível" }, { cancelCodeId: "509", description: "Dificuldades internas" }]);
      return json(202);
    }
    return json(404);
  }) as unknown as typeof fetch;

  event(fullCode: string, code: string, at: string, id = `evt-${fullCode}-${at}`): IfoodEventPayload {
    // Horários do teste são relativos a BASE (= "18:00:00" do roteiro): o banco usa o relógio real em `nextTryAt`.
    const createdAt = new Date(BASE + Date.parse(at) - Date.parse("2026-12-07T18:00:00.000Z")).toISOString();
    const e = { id, code, fullCode, orderId: ORDER, merchantId: MERCHANT, createdAt };
    this.pending.push(e);
    return e;
  }
  actions() {
    return this.calls.filter((c) => /\/orders\/[^/]+\/\w+$/.test(c.path) && c.method === "POST").map((c) => c.path.split("/").pop());
  }
}

const silent = { info() {}, warn() {}, error() {} };
let BASE = Date.now();
let now = new Date(BASE + 5_000);
const runPoll = () => ifoodPollJob.runOnce({ now, db: prisma, log: silent, limit: 100 });
const runSync = () => ifoodSyncJob.runOnce({ now, db: prisma, log: silent, limit: 50 });

describe("iFood — tradução pura", () => {
  it("pedido do iFood vira pedido nosso: centavos, retirada = BALCAO, troco, cupom e quem paga, código de coleta, CPF só no detalhe", () => {
    const mapped = mapIfoodOrder(details(), (sku) => (sku === "XB01" ? "prod-1" : null));
    expect(mapped.type).toBe("DELIVERY");
    expect(mapped.lines[0]).toMatchObject({ productId: "prod-1", productName: "X-Burger", quantity: 2, unitPriceCents: 2900, notes: "Sem cebola" });
    expect(mapped.lines[0].optionCopies[0]).toMatchObject({ groupName: "Adicionais", name: "Bacon", priceCents: 200 });
    expect(mapped.lines[1]).toMatchObject({ productId: null, productName: "Refri lata", unitPriceCents: 600 });
    expect(mapped).toMatchObject({ subtotalCents: 6400, discountCents: 500, deliveryFeeCents: 800, totalCents: 6700, paymentMethod: "DINHEIRO", changeForCents: 10000 });
    expect(mapped.notes).toContain("Código de coleta: 9034");
    expect(mapped.notes).toContain("troco para R$ 100,00: R$ 33,00");
    expect(mapped.notes).toContain("Cupom R$ 5,00 pago por iFood");
    expect(mapped.notes).not.toContain("12345678909");
    expect(mapped.internalNote).toBe("CPF/CNPJ na nota: 12345678909");
    expect(mapped.address).toContain("Rua X, 20A");
    expect(mapIfoodOrder(details({ orderType: "TAKEOUT" })).type).toBe("BALCAO");
    expect(mapIfoodOrder(details({ orderType: "TAKEOUT" })).address).toBeNull();
  });
  it("evento de lá ⇒ status daqui; motivo de cancelamento cai num código aceito pelo iFood", () => {
    expect(statusForEvent("CONFIRMED", "DELIVERY")).toBe("CONFIRMADO");
    expect(statusForEvent("DISPATCHED", "DELIVERY")).toBe("SAIU_PARA_ENTREGA");
    expect(statusForEvent("CONCLUDED", "BALCAO")).toBe("CONCLUIDO");
    expect(statusForEvent("CANCELLED", "BALCAO")).toBe("CANCELADO");
    expect(statusForEvent("ORDER_PATCHED", "BALCAO")).toBeNull();
    expect(pickCancelCode("ITEM_EM_FALTA", [{ cancelCodeId: "503" }, { cancelCodeId: "509" }])).toBe("503");
    expect(pickCancelCode("ITEM_EM_FALTA", [{ cancelCodeId: "509" }])).toBe("509");
    expect(pickCancelCode("OUTRO", [])).toBeNull();
  });
});

describe("iFood — integração", () => {
  let app: ReturnType<typeof makeApp>;
  let fake: FakeIfood;
  let cookie: string;
  let storeId: string;

  beforeEach(async () => {
    await resetDb();
    resetLimits();
    app = makeApp(); // um app por teste: o limite de cadastros por IP é do app
    await prisma.ifoodEvent.deleteMany();
    await prisma.ifoodOutbox.deleteMany();
    fake = new FakeIfood();
    setIfoodClientForTests(new IfoodClient({ baseUrl: "https://ifood.test", clientId: "cid", clientSecret: "secret" }, fake.fetch));
    // O relógio do job fica 30 s À FRENTE do real: o que o banco grava agora (nextTryAt = now()) já está vencido para ele.
    BASE = Date.now() + 25_000;
    now = new Date(BASE + 5_000);
    const r = await registerStore(app);
    cookie = r.cookie!;
    storeId = (JSON.parse(r.response.body) as { store: { id: string } }).store.id;
  });
  afterEach(async () => {
    setIfoodClientForTests(undefined);
    await app.close();
  });

  async function link() {
    const res = await app.inject({ method: "PUT", url: "/api/store/ifood", headers: { cookie }, payload: { merchantId: MERCHANT } });
    expect(res.statusCode, res.body).toBe(200);
  }
  async function placeOrder() {
    fake.orders.set(ORDER, details());
    fake.event("PLACED", "PLC", "2026-12-07T18:00:00.000Z");
    await runPoll();
    await runSync();
    return prisma.order.findUniqueOrThrow({ where: { externalId: ORDER }, include: { items: { include: { options: true } } } });
  }

  it("sem credenciais o painel mostra indisponível e o vínculo responde 503", async () => {
    setIfoodClientForTests(null);
    expect((await app.inject({ method: "GET", url: "/api/store/ifood", headers: { cookie } })).json()).toMatchObject({ available: false, link: null });
    const res = await app.inject({ method: "PUT", url: "/api/store/ifood", headers: { cookie }, payload: { merchantId: MERCHANT } });
    expect(res.statusCode).toBe(503);
    expect(res.json().code).toBe("IFOOD_UNAVAILABLE");
  });

  it("vínculo: confere no iFood se o app tem acesso à loja; loja já ligada a outra loja da Vitry é recusada", async () => {
    fake.merchants = [];
    const denied = await app.inject({ method: "PUT", url: "/api/store/ifood", headers: { cookie }, payload: { merchantId: MERCHANT } });
    expect(denied.statusCode).toBe(409);
    expect(denied.json().code).toBe("IFOOD_MERCHANT_NOT_AUTHORIZED");
    expect((await app.inject({ method: "PUT", url: "/api/store/ifood", headers: { cookie }, payload: { merchantId: "x" } })).statusCode).toBe(400);
    fake.merchants = [{ id: MERCHANT, name: "Restaurante Teste" }];
    await link();
    const status = (await app.inject({ method: "GET", url: "/api/store/ifood", headers: { cookie } })).json();
    expect(status).toMatchObject({ available: true, link: { merchantId: MERCHANT, name: "Restaurante Teste", active: true } });
    const other = await registerStore(app);
    const taken = await app.inject({ method: "PUT", url: "/api/store/ifood", headers: { cookie: other.cookie! }, payload: { merchantId: MERCHANT } });
    expect(taken.json().code).toBe("IFOOD_MERCHANT_IN_USE");
  });

  it("PLACED: grava, manda ACK, busca os detalhes e cria UM pedido PENDENTE com origem iFood (PLACED repetido não duplica)", async () => {
    await link();
    const category = await prisma.category.create({ data: { storeId, name: "Lanches" } });
    await prisma.product.create({ data: { storeId, categoryId: category.id, name: "X-Burger", priceCents: 2500, sku: "XB01" } });
    const order = await placeOrder();
    expect(order).toMatchObject({ source: "IFOOD", status: "PENDENTE", type: "DELIVERY", externalDisplayId: "4821", totalCents: 6700, channel: "IFOOD" });
    expect(order.items).toHaveLength(2);
    expect(order.items[0].productId).not.toBeNull(); // ligado pelo SKU = código PDV do iFood
    expect(order.items[0].options[0]).toMatchObject({ name: "Bacon" });
    expect(fake.acked.size).toBe(1);
    const poll = fake.calls.find((c) => c.path.startsWith("/events/v1.0/events:polling"))!;
    expect(poll.headers["x-polling-merchants"]).toBe(MERCHANT);
    expect(poll.headers.authorization).toBe("Bearer tok-1");
    // o iFood pode devolver o PLACED de novo (com outro id de evento): nunca cria outro pedido
    fake.event("PLACED", "PLC", "2026-12-07T18:00:01.000Z", "evt-dup");
    await runPoll();
    await runSync();
    expect(await prisma.order.count({ where: { storeId } })).toBe(1);
    expect(fake.tokens).toBe(1); // um token só: a homologação reprova quem renova antes de vencer
  });

  it("detalhes ainda não disponíveis (404): tenta de novo depois, sem perder o evento", async () => {
    await link();
    fake.event("PLACED", "PLC", "2026-12-07T18:00:00.000Z");
    await runPoll();
    await runSync();
    expect(await prisma.order.count({ where: { storeId } })).toBe(0);
    fake.orders.set(ORDER, details());
    now = new Date(now.getTime() + 60_000);
    await runSync();
    expect(await prisma.order.count({ where: { storeId } })).toBe(1);
  });

  it("A29: detalhes que nunca chegam em 10 min: o evento encerra com erro, auditoria `ifood.order_lost` e o painel conta o pedido perdido", async () => {
    await link();
    fake.event("PLACED", "PLC", "2026-12-07T18:00:00.000Z");
    await runPoll();
    await runSync();
    now = new Date(now.getTime() + 11 * 60_000);
    await runSync();
    expect(await prisma.order.count({ where: { storeId } })).toBe(0);
    const event = await prisma.ifoodEvent.findFirstOrThrow({ where: { orderId: ORDER } });
    expect(event.processedAt).not.toBeNull();
    expect(event.lastError).toMatch(/^Pedido não importado/);
    expect(await prisma.auditLog.findFirst({ where: { storeId, action: "ifood.order_lost", targetId: ORDER } })).not.toBeNull();
    const status = JSON.parse((await app.inject({ method: "GET", url: "/api/store/ifood", headers: { cookie } })).body);
    expect(status.lostOrders).toBe(1);
  });

  it("A29: pedido criado do iFood já tem a linha do tempo (PENDENTE); agendado fica retido até a hora de preparo", async () => {
    await link();
    const order = await placeOrder();
    expect(await prisma.orderStatusHistory.findMany({ where: { orderId: order.id }, select: { status: true, source: true } })).toEqual([{ status: "PENDENTE", source: "WEBHOOK" }]);
    expect(order.held).toBe(false);

    await prisma.order.deleteMany({ where: { storeId } });
    await prisma.ifoodEvent.deleteMany();
    await prisma.store.update({ where: { id: storeId }, data: { prepMinutesDelivery: 30 } });
    const start = new Date(now.getTime() + 3 * 60 * 60_000).toISOString();
    fake.orders.set(ORDER, details({ orderTiming: "SCHEDULED", schedule: { deliveryDateTimeStart: start, deliveryDateTimeEnd: start } }));
    fake.event("PLACED", "PLC", "2026-12-07T18:00:00.000Z", "evt-agendado");
    await runPoll();
    await runSync();
    const agendado = await prisma.order.findUniqueOrThrow({ where: { externalId: ORDER } });
    expect(agendado).toMatchObject({ held: true, scheduledFor: new Date(start) });
    expect(await prisma.printJob.count({ where: { orderId: agendado.id } })).toBe(0);
  });

  it("painel aceita, inicia preparo, pronto e despacha (entrega própria): cada passo vai ao iFood, na ordem", async () => {
    await link();
    const order = await placeOrder();
    for (const to of ["CONFIRMADO", "EM_PREPARO", "PRONTO", "SAIU_PARA_ENTREGA"]) {
      const res = await app.inject({ method: "POST", url: `/api/orders/${order.id}/transition`, headers: { cookie }, payload: { to } });
      expect(res.statusCode, res.body).toBe(200);
    }
    await runSync();
    expect(fake.actions()).toEqual(["confirm", "startPreparation", "readyToPickup", "dispatch"]);
    expect(await prisma.ifoodOutbox.count({ where: { status: "DONE" } })).toBe(4);
  });

  it("falha do iFood ao confirmar: a fila tenta de novo e as ações seguintes esperam a anterior", async () => {
    await link();
    const order = await placeOrder();
    await app.inject({ method: "POST", url: `/api/orders/${order.id}/transition`, headers: { cookie }, payload: { to: "CONFIRMADO" } });
    await app.inject({ method: "POST", url: `/api/orders/${order.id}/transition`, headers: { cookie }, payload: { to: "EM_PREPARO" } });
    fake.failNext = 503;
    await runSync();
    expect(fake.actions()).toEqual(["confirm"]); // falhou; startPreparation não passou na frente
    now = new Date(now.getTime() + 15_000);
    await runSync();
    expect(fake.actions()).toEqual(["confirm", "confirm", "startPreparation"]);
  });

  it("eventos de lá mudam o status aqui só para a frente; CANCELLED cancela com o motivo do iFood", async () => {
    await link();
    const order = await placeOrder();
    fake.event("CONFIRMED", "CFM", "2026-12-07T18:01:00.000Z");
    fake.event("CONCLUDED", "CON", "2026-12-07T18:40:00.000Z");
    fake.event("CONFIRMED", "CFM", "2026-12-07T18:00:30.000Z", "evt-atrasado"); // chega fora de ordem: ordenamos por createdAt
    await runPoll();
    await runSync();
    const done = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(done.status).toBe("CONCLUIDO");
    expect(fake.actions()).toEqual([]); // status que veio de lá não volta para lá
  });

  it("cancelar no painel PEDE ao iFood (motivo válido de cancellationReasons); só cancela aqui quando o CANCELLED chega", async () => {
    await link();
    const order = await placeOrder();
    const res = await app.inject({ method: "POST", url: `/api/orders/${order.id}/cancel`, headers: { cookie }, payload: { reason: { code: "ITEM_EM_FALTA" } } });
    expect(res.statusCode, res.body).toBe(202);
    expect(res.json()).toMatchObject({ ifoodCancelRequested: true });
    await runSync();
    const call = fake.calls.find((c) => c.path.endsWith("/requestCancellation"))!;
    expect(call.body).toMatchObject({ cancellationCode: "503" });
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PENDENTE");
    fake.event("CANCELLED", "CAN", "2026-12-07T18:02:00.000Z");
    await runPoll();
    await runSync();
    const canceled = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { statusHistory: true } });
    expect(canceled.status).toBe("CANCELADO");
    expect(canceled.statusHistory.find((h) => h.status === "CANCELADO")?.reasonCode).toBe("CANCELADO_NO_IFOOD");
  });

  it("loja pausada ou desligada não é consultada (fica offline no iFood)", async () => {
    await link();
    expect((await app.inject({ method: "PATCH", url: "/api/store/ifood", headers: { cookie }, payload: { active: false } })).statusCode).toBe(200);
    await runPoll();
    expect(fake.calls.some((c) => c.path.startsWith("/events/v1.0/events:polling"))).toBe(false);
    expect((await app.inject({ method: "DELETE", url: "/api/store/ifood", headers: { cookie } })).statusCode).toBe(204);
    expect(await prisma.ifoodMerchant.count()).toBe(0);
  });
});
