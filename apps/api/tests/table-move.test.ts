// Auditoria de exceções, fase 2 — P9: mudar o pedido de mesa (lançado na mesa errada ou o cliente mudou de lugar).
// Quem trabalha em Mesas muda, com motivo. A troca fica no histórico do pedido (de qual mesa para qual, quem e por quê), a conta vai junto
// e, com o prato ainda na cozinha e o tíquete já impresso (fila), sai o tíquete MESA ALTERADA. Recebido, pago ou cancelado não muda.
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { printableOrderSchema, TICKET_SCHEMA_VERSION } from "@meucardapio/shared-types";
import { resetLimits } from "../src/lib/slidingLimit";
import { login, makeApp, registerStore, resetDb } from "./helpers";

describe("P9 — mudar o pedido de mesa", { timeout: 90_000 }, () => {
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

  async function membro(owner: string, staffFunction: string, displayName: string) {
    const email = `x-${randomUUID().slice(0, 8)}@t.com`;
    const secret = randomUUID();
    const invited = await app.inject({ method: "POST", url: "/api/users", headers: { cookie: owner }, payload: { email, password: secret, staffFunction, displayName } });
    expect(invited.statusCode, invited.body).toBe(201);
    return { cookie: (await login(app, email, secret)).cookie! };
  }

  async function loja() {
    const { cookie, response } = await registerStore(app);
    const store = json(response).store as { id: string; slug: string };
    const owner = cookie!;
    const garcom = await membro(owner, "GARCOM", "Ana");
    const cozinha = await membro(owner, "COZINHA", "Bia");
    const call = (method: "GET" | "POST" | "PATCH", url: string, payload?: unknown, as = owner) => app.inject({ method, url, headers: { cookie: as }, payload: payload as never });
    const cat = json(await call("POST", "/api/catalog/categories", { name: "X" })).category.id;
    const pastel = json(await call("POST", "/api/catalog/products", { categoryId: cat, name: "Pastel", priceCents: 1200 })).product.id as string;
    const mesa = async (label: string) => json(await call("POST", "/api/tables", { label })).table as { id: string; qrToken: string };
    return { owner, store, garcom, cozinha, call, pastel, um: await mesa("1"), dois: await mesa("2") };
  }
  type Loja = Awaited<ReturnType<typeof loja>>;

  async function pedidoNaMesa(l: Loja, mesa: { qrToken: string }, ate: "PENDENTE" | "CONFIRMADO" | "EM_PREPARO" | "PRONTO" | "CONCLUIDO" = "CONFIRMADO") {
    resetLimits();
    const res = await app.inject({ method: "POST", url: `/stores/${l.store.slug}/tables/${mesa.qrToken}/orders`, payload: { items: [{ productId: l.pastel, quantity: 1 }] } });
    expect(res.statusCode, res.body).toBe(201);
    const id = json(res).orderId as string;
    for (const to of ["CONFIRMADO", "EM_PREPARO", "PRONTO", "CONCLUIDO"] as const) {
      if (ate === "PENDENTE") break;
      const step = await l.call("POST", `/api/orders/${id}/transition`, { to });
      expect(step.statusCode, step.body).toBe(200);
      if (to === ate) break;
    }
    return id;
  }
  const mover = (l: Loja, id: string, tableId: string, reason: unknown = { code: "MESA_ERRADA" }, as = l.owner) =>
    l.call("POST", `/api/orders/${id}/move-table`, { tableId, reason }, as);
  const conta = async (l: Loja, tableId: string) => json(await l.call("GET", `/api/tables/${tableId}/account`));

  it("o garçom muda o pedido de mesa: a conta vai junto, a troca fica no histórico com quem e por quê, e a auditoria leva só códigos", async () => {
    const l = await loja();
    const id = await pedidoNaMesa(l, l.um);
    expect((await conta(l, l.um.id)).orders.map((o: { id: string; tableId: string }) => [o.id, o.tableId])).toEqual([[id, l.um.id]]);

    expect(json(await mover(l, id, l.dois.id, { code: "OUTRO" }, l.garcom.cookie)).code).toBe("TABLE_MOVE_TEXT_REQUIRED");
    expect(json(await mover(l, id, l.dois.id, { code: "QUALQUER" }, l.garcom.cookie)).code).toBe("VALIDATION_ERROR");
    const res = await mover(l, id, l.dois.id, { code: "OUTRO", text: "  grupo pediu a mesa da janela  " }, l.garcom.cookie);
    expect(res.statusCode, res.body).toBe(200);
    expect(json(res).move).toEqual({ from: "1", to: "2", kitchenTicket: false, kitchenNotice: false }); // fila (D3) e tíquete ainda na fila: sai com a mesa nova
    expect((await prisma.order.findUniqueOrThrow({ where: { id } })).tableId).toBe(l.dois.id);

    expect((await conta(l, l.um.id)).totalCents).toBe(0);
    expect((await conta(l, l.dois.id)).totalCents).toBe(1200);
    const mesas = json(await l.call("GET", "/api/tables")).tables as { id: string; accountOrders: number }[];
    expect(mesas.find((t) => t.id === l.um.id)?.accountOrders).toBe(0);
    expect(mesas.find((t) => t.id === l.dois.id)?.accountOrders).toBe(1);

    const timeline = json(await l.call("GET", `/api/orders/${id}`)).order.timeline as { kind: string; item?: string; by: string | null; reasonCode: string | null; reasonText: string | null }[];
    expect(timeline.find((e) => e.kind === "TABLE_MOVE")).toMatchObject({ item: "1 → 2", by: "Ana", reasonCode: "OUTRO", reasonText: "grupo pediu a mesa da janela" });
    const [audit] = await prisma.auditLog.findMany({ where: { targetId: id, action: "order.table_move" } });
    expect(audit.metadata).toEqual({ fromTableId: l.um.id, toTableId: l.dois.id, reason: "OUTRO", status: "CONFIRMADO", kitchenTicket: false });
    expect(JSON.stringify(audit.metadata)).not.toContain("janela");

    // e volta: duas trocas, duas linhas
    expect((await mover(l, id, l.um.id, { code: "CLIENTE_MUDOU" })).statusCode).toBe(200);
    expect(await prisma.orderTableMove.count({ where: { orderId: id } })).toBe(2);
  });

  it("recusa: mesma mesa, mesa desativada ou de outra loja, pedido que não é de mesa, cancelado ou já recebido; a cozinha não muda pedido de mesa", async () => {
    const l = await loja();
    const id = await pedidoNaMesa(l, l.um);
    expect(json(await mover(l, id, l.um.id)).code).toBe("TABLE_MOVE_SAME");
    expect((await mover(l, id, l.dois.id, undefined, l.cozinha.cookie)).statusCode).toBe(403);
    expect((await l.call("PATCH", `/api/tables/${l.dois.id}`, { active: false })).statusCode).toBe(200);
    expect(json(await mover(l, id, l.dois.id)).code).toBe("TABLE_MOVE_INACTIVE");
    const outra = await registerStore(app);
    const mesaAlheia = json(await app.inject({ method: "POST", url: "/api/tables", headers: { cookie: outra.cookie! }, payload: { label: "9" } })).table.id as string;
    expect(json(await mover(l, id, mesaAlheia)).code).toBe("TABLE_NOT_FOUND");

    resetLimits();
    const balcao = json(await app.inject({ method: "POST", url: `/stores/${l.store.slug}/orders`, payload: { type: "BALCAO", items: [{ productId: l.pastel, quantity: 1 }] } })).orderId as string;
    expect(json(await mover(l, balcao, l.um.id)).code).toBe("TABLE_MOVE_NOT_TABLE");

    expect((await l.call("PATCH", `/api/tables/${l.dois.id}`, { active: true })).statusCode).toBe(200);
    const recebida = await l.call("POST", `/api/tables/${l.um.id}/receive`, { paymentMethod: "PIX", expectedTotalCents: 1200 });
    expect(recebida.statusCode, recebida.body).toBe(201);
    expect(json(await mover(l, id, l.dois.id)).code).toBe("TABLE_MOVE_CLOSED");

    const cancelado = await pedidoNaMesa(l, l.um, "PENDENTE");
    expect((await l.call("POST", `/api/orders/${cancelado}/cancel`, { reason: { code: "CLIENTE_DESISTIU" } })).statusCode).toBe(200);
    expect(json(await mover(l, cancelado, l.dois.id)).code).toBe("TABLE_MOVE_CLOSED");
    expect(await prisma.orderTableMove.count()).toBe(0);
  });

  it("cozinha (fila): com o tíquete já impresso sai o MESA ALTERADA com a mesa nova; ainda na fila, entregue ou pendente não sai nada", async () => {
    const l = await loja();
    await prisma.store.update({ where: { id: l.store.id }, data: { printMode: "QUEUE" } });
    const token = json(await l.call("POST", "/api/device-tokens", { label: "PC" })).token.token as string;
    const bearer = { authorization: `Bearer ${token}` };
    const claim = async () => json(await app.inject({ method: "POST", url: "/api/device/print-jobs/claim", headers: bearer, payload: {} })).job;
    const ack = (jobId: string) => app.inject({ method: "POST", url: `/api/device/print-jobs/${jobId}/ack`, headers: bearer, payload: { status: "PRINTED" } });

    const id = await pedidoNaMesa(l, l.um, "EM_PREPARO");
    const original = await claim();
    expect([original.kind, original.ticket.tableLabel]).toEqual(["ORDER_KITCHEN", "Mesa 1"]);
    await ack(original.id);

    const res = await mover(l, id, l.dois.id);
    expect(json(res).move).toEqual({ from: "1", to: "2", kitchenTicket: true, kitchenNotice: false });
    const aviso = await claim();
    expect(aviso.kind).toBe("ORDER_REPRINT");
    expect(printableOrderSchema.safeParse(aviso.ticket).success).toBe(true);
    expect(aviso.ticket).toMatchObject({
      ticketSchemaVersion: TICKET_SCHEMA_VERSION,
      tableLabel: "Mesa 2",
      alteration: { removed: [], added: [], tableFrom: "Mesa 1", orderNotes: null },
      notes: "MESA ALTERADA — DE: Mesa 1 — PARA: Mesa 2",
    });
    expect(aviso.ticket.items.map((i: { productName: string }) => i.productName)).toEqual(["Pastel"]);
    await ack(aviso.id);

    // tíquete ainda na fila: sai já com a mesa nova, sem aviso extra
    const naFila = await pedidoNaMesa(l, l.um);
    expect(json(await mover(l, naFila, l.dois.id)).move).toMatchObject({ kitchenTicket: false, kitchenNotice: false });
    expect(await prisma.printJob.count({ where: { orderId: naFila } })).toBe(1);
    expect((await claim()).ticket.tableLabel).toBe("Mesa 2");

    // modo antigo (LEGACY): nada sai pela fila, então a tela pede para avisar a cozinha
    await prisma.store.update({ where: { id: l.store.id }, data: { printMode: "LEGACY" } });
    const legado = await pedidoNaMesa(l, l.um, "EM_PREPARO");
    expect(json(await mover(l, legado, l.dois.id)).move).toMatchObject({ kitchenTicket: false, kitchenNotice: true });
    expect(await prisma.printJob.count({ where: { orderId: legado, kind: "ORDER_REPRINT" } })).toBe(0);
    await prisma.store.update({ where: { id: l.store.id }, data: { printMode: "QUEUE" } });

    // entregue (Concluído, conta aberta): muda, mas a cozinha não precisa saber; pendente ainda não foi para a cozinha
    const entregue = await pedidoNaMesa(l, l.um, "CONCLUIDO");
    const pendente = await pedidoNaMesa(l, l.um, "PENDENTE");
    for (const o of [entregue, pendente]) {
      const r = await mover(l, o, l.dois.id, { code: "CLIENTE_MUDOU" }, l.garcom.cookie);
      expect([r.statusCode, json(r).move.kitchenTicket, json(r).move.kitchenNotice]).toEqual([200, false, false]);
      expect(await prisma.printJob.count({ where: { orderId: o, kind: "ORDER_REPRINT" } })).toBe(0);
    }
  });
});
