// Achados da auditoria de fluxos (apps/web/features/fluxos/achados.ts): A6, A10, A11, A13 e A14 (A5 em whatsapp-bot; A31 em catalog-import).
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { allowedTransitions, blockedTransitions } from "../src/lib/orderStateMachine";
import { resetLimits } from "../src/lib/slidingLimit";
import { makeApp, registerStore, resetDb } from "./helpers";

describe("achados de pedidos (A6, A10, A11, A13, A14)", () => {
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
    const owner = cookie!;
    const cat = json(await app.inject({ method: "POST", url: "/api/catalog/categories", headers: { cookie: owner }, payload: { name: "C" } })).category.id;
    const productId = json(await app.inject({ method: "POST", url: "/api/catalog/products", headers: { cookie: owner }, payload: { categoryId: cat, name: "P", priceCents: 4000 } })).product.id as string;
    const mesa = json(await app.inject({ method: "POST", url: "/api/tables", headers: { cookie: owner }, payload: { label: "4" } })).table as { id: string; qrToken: string };
    return { owner, store, productId, mesa };
  }
  type Loja = Awaited<ReturnType<typeof loja>>;

  async function funcionario(l: Loja, areas?: string[]) {
    const email = `s-${Math.random().toString(36).slice(2, 8)}@t.com`;
    await app.inject({ method: "POST", url: "/api/users", headers: { cookie: l.owner }, payload: { email, password: "provisoria-12" } });
    if (areas) {
      const user = await prisma.user.findFirstOrThrow({ where: { email } });
      const put = await app.inject({ method: "PUT", url: `/api/users/${user.id}/access`, headers: { cookie: l.owner }, payload: { staffFunction: "GARCOM", areas } });
      expect(put.statusCode, put.body).toBe(200);
    }
    return ((await app.inject({ method: "POST", url: "/auth/login", payload: { email, password: "provisoria-12" } })).headers["set-cookie"] as string).split(";")[0]!;
  }

  const pedirNaMesa = (l: Loja, headers: Record<string, string> = {}, quantity = 1) =>
    app.inject({ method: "POST", url: `/stores/${l.store.slug}/tables/${l.mesa.qrToken}/orders`, headers, payload: { items: [{ productId: l.productId, quantity }] } });

  // ───────── A6 ─────────
  describe("A6: pedido pelo QR da mesa com Idempotency-Key", () => {
    it("repetir com a mesma chave devolve o MESMO pedido e os mesmos tokens; não cria outro", async () => {
      const l = await loja();
      const key = "mesa-tentativa-0001";
      const first = await pedirNaMesa(l, { "idempotency-key": key });
      expect(first.statusCode, first.body).toBe(201);
      const again = await pedirNaMesa(l, { "idempotency-key": key });
      expect(again.statusCode, again.body).toBe(200);
      const a = json(first);
      const b = json(again);
      expect(b).toMatchObject({ orderId: a.orderId, code: a.code, token: a.token, deviceToken: a.deviceToken, replay: true });
      expect(await prisma.order.count({ where: { tableId: l.mesa.id } })).toBe(1);
      // o token devolvido na repetição abre o pedido
      const mine = await app.inject({ method: "GET", url: `/stores/${l.store.slug}/tables/${l.mesa.qrToken}/my-orders`, headers: { "x-device-token": b.deviceToken } });
      expect(json(mine).orders).toHaveLength(1);
    });

    it("mesma chave com corpo diferente => 409 IDEMPOTENCY_KEY_REUSED; chave inválida => 400; sem chave segue como antes", async () => {
      const l = await loja();
      expect((await pedirNaMesa(l, { "idempotency-key": "mesa-tentativa-0002" })).statusCode).toBe(201);
      const other = await pedirNaMesa(l, { "idempotency-key": "mesa-tentativa-0002" }, 2);
      expect(other.statusCode).toBe(409);
      expect(json(other).code).toBe("IDEMPOTENCY_KEY_REUSED");
      expect(json(await pedirNaMesa(l, { "idempotency-key": "x" })).code).toBe("IDEMPOTENCY_KEY_INVALID");
      expect((await pedirNaMesa(l)).statusCode).toBe(201);
      expect((await pedirNaMesa(l)).statusCode).toBe(201);
      expect(await prisma.order.count({ where: { tableId: l.mesa.id } })).toBe(3);
    });
  });

  // ───────── A10 ─────────
  it("A10: garçom só com MESAS vê o pendente na conta, aceita o pedido do QR e recebe a mesa", async () => {
    const l = await loja();
    await prisma.store.update({ where: { id: l.store.id }, data: { qrOrdersNeedApproval: true } });
    const garcom = await funcionario(l, ["MESAS"]);
    const orderId = json(await pedirNaMesa(l)).orderId as string;
    const conta = json(await app.inject({ method: "GET", url: `/api/tables/${l.mesa.id}/account`, headers: { cookie: garcom } }));
    expect(conta.pendingOrders).toBe(1);
    expect(conta.pendingOrderList.map((o: { id: string }) => o.id)).toEqual([orderId]);
    const blocked = await app.inject({ method: "POST", url: `/api/tables/${l.mesa.id}/receive`, headers: { cookie: garcom }, payload: { paymentMethod: "PIX" } });
    expect(json(blocked).code).toBe("PENDING_ORDERS");
    const accept = await app.inject({ method: "POST", url: `/api/orders/${orderId}/transition`, headers: { cookie: garcom }, payload: { to: "CONFIRMADO" } });
    expect(accept.statusCode, accept.body).toBe(200);
    const received = await app.inject({ method: "POST", url: `/api/tables/${l.mesa.id}/receive`, headers: { cookie: garcom }, payload: { paymentMethod: "PIX" } });
    expect(received.statusCode, received.body).toBe(201);
  });

  // ───────── A11 ─────────
  describe("A11: motivos de bloqueio do cancelar", () => {
    const base = { status: "CONFIRMADO" as const, type: "BALCAO" as const, awaitingPayment: false, payment: null };
    it("mesa já recebida: ORDER_ALREADY_RECEIVED, também para o dono, e o botão some", () => {
      const order = { ...base, type: "MESA" as const, receiptId: "r1" };
      for (const role of ["OWNER", "STAFF"] as const) {
        expect(allowedTransitions(order, role).some((t) => t.kind === "CANCEL")).toBe(false);
        expect(blockedTransitions(order, role)).toContainEqual({ to: "CANCELADO", kind: "CANCEL", reason: "ORDER_ALREADY_RECEIVED" });
      }
    });
    it("caixa fechado: STAFF recebe CASH_CLOSED_OWNER_ONLY; o dono continua podendo", () => {
      expect(allowedTransitions(base, "STAFF", { closedCash: true }).some((t) => t.kind === "CANCEL")).toBe(false);
      expect(blockedTransitions(base, "STAFF", { closedCash: true })).toContainEqual({ to: "CANCELADO", kind: "CANCEL", reason: "CASH_CLOSED_OWNER_ONLY" });
      expect(allowedTransitions(base, "OWNER", { closedCash: true }).some((t) => t.kind === "CANCEL")).toBe(true);
      expect(blockedTransitions(base, "OWNER", { closedCash: true })).toEqual([]);
    });
    it("API: o pedido de caixa fechado chega ao funcionário já bloqueado (lista e detalhe)", async () => {
      const l = await loja();
      const user = await prisma.user.findFirstOrThrow({ where: { storeId: l.store.id } });
      const H = 3600_000;
      await prisma.cashSession.create({
        data: { storeId: l.store.id, openedByUserId: user.id, openingBalanceCents: 0, openedAt: new Date(Date.now() - 30 * H), closedAt: new Date(Date.now() - 20 * H), closingBalanceCents: 0, expectedClosingCents: 0, differenceCents: 0 },
      });
      const res = await app.inject({ method: "POST", url: `/stores/${l.store.slug}/orders`, payload: { type: "BALCAO", items: [{ productId: l.productId, quantity: 1 }], paymentMethod: "DINHEIRO" } });
      const id = json(res).orderId as string;
      await prisma.order.update({ where: { id }, data: { status: "CONFIRMADO", paidAt: new Date(Date.now() - 25 * H) } });
      const staff = await funcionario(l);
      const detail = json(await app.inject({ method: "GET", url: `/api/orders/${id}`, headers: { cookie: staff } }));
      const order = detail.order ?? detail;
      expect(order.blocked).toContainEqual({ to: "CANCELADO", kind: "CANCEL", reason: "CASH_CLOSED_OWNER_ONLY" });
      expect(order.allowedTransitions.some((t: { kind: string }) => t.kind === "CANCEL")).toBe(false);
      const list = json(await app.inject({ method: "GET", url: "/api/orders", headers: { cookie: staff } }));
      const inList = list.orders.find((o: { id: string }) => o.id === id);
      expect(inList.blocked).toContainEqual({ to: "CANCELADO", kind: "CANCEL", reason: "CASH_CLOSED_OWNER_ONLY" });
    });
  });

  // ───────── A13 ─────────
  it("A13: concluir pedido em DINHEIRO sem caixa aberto => 409 CASH_REQUIRED (nada muda); com caixa aberto conclui e grava paidAt", async () => {
    const l = await loja();
    const res = await app.inject({ method: "POST", url: `/stores/${l.store.slug}/orders`, payload: { type: "BALCAO", items: [{ productId: l.productId, quantity: 1 }], paymentMethod: "DINHEIRO" } });
    const id = json(res).orderId as string;
    await prisma.order.update({ where: { id }, data: { status: "PRONTO" } });
    const concluir = () => app.inject({ method: "POST", url: `/api/orders/${id}/transition`, headers: { cookie: l.owner }, payload: { to: "CONCLUIDO" } });
    const blocked = await concluir();
    expect(blocked.statusCode).toBe(409);
    expect(json(blocked).code).toBe("CASH_REQUIRED");
    expect(await prisma.order.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "PRONTO", paidAt: null });
    expect((await app.inject({ method: "POST", url: "/api/cashier/open", headers: { cookie: l.owner }, payload: { openingBalanceCents: 0 } })).statusCode).toBe(201);
    const done = await concluir();
    expect(done.statusCode, done.body).toBe(200);
    expect((await prisma.order.findUniqueOrThrow({ where: { id } })).paidAt).not.toBeNull();
  });

  // ───────── A14 ─────────
  it("A14: reserva só troca de situação pela tabela; o resto => 409 RESERVATION_INVALID_TRANSITION", async () => {
    const l = await loja();
    const created = await app.inject({ method: "POST", url: "/api/reservations", headers: { cookie: l.owner }, payload: { tableId: l.mesa.id, customerName: "Carla", partySize: 2, startsAt: new Date(Date.now() + 3600_000).toISOString() } });
    expect(created.statusCode, created.body).toBe(201);
    const id = json(created).reservation.id as string;
    const patch = (status: string) => app.inject({ method: "PATCH", url: `/api/reservations/${id}`, headers: { cookie: l.owner }, payload: { status } });
    expect((await patch("NO_SHOW")).statusCode).toBe(200);
    expect((await patch("SEATED")).statusCode).toBe(200); // atrasou e chegou
    const bad = await patch("BOOKED"); // "Chegou" é final
    expect(bad.statusCode).toBe(409);
    expect(json(bad).code).toBe("RESERVATION_INVALID_TRANSITION");
    expect((await patch("SEATED")).statusCode).toBe(200); // mesma situação: inofensivo
    expect((await prisma.reservation.findUniqueOrThrow({ where: { id } })).status).toBe("SEATED");
  });
});

describe("A12: estorno encerrado não bloqueia como em andamento", () => {
  it("REFUND_PENDING só com estorno em curso", () => {
    const base = { status: "CONFIRMADO" as const, type: "BALCAO" as const, awaitingPayment: false };
    const pending = { ...base, payment: { status: "ESTORNO_PENDENTE" as const, refundAbandonedAt: null } };
    expect(blockedTransitions(pending, "OWNER").map((b) => b.reason)).toContain("REFUND_PENDING");
    const abandoned = { ...base, payment: { status: "ESTORNO_PENDENTE" as const, refundAbandonedAt: new Date() } };
    expect(blockedTransitions(abandoned, "OWNER").map((b) => b.reason)).not.toContain("REFUND_PENDING");
  });
});
