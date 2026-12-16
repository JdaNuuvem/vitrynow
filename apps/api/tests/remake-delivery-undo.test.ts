// Auditoria de exceções, fase 2 — P10: "entregue na mesa" errado e prato que precisa ser refeito.
// (a) Desfazer a entrega: o dono e o gerente voltam um pedido de mesa de Concluído para Pronto nos primeiros 15 min, sempre com motivo;
//     depois disso, ninguém (nem o dono). Conta recebida não volta.
// (b) Refazer: o dono e o gerente mandam pratos de um pedido de mesa Pronto ou Entregue de volta para a cozinha (sem cobrar de novo), com
//     motivo; a cozinha vê REFAZER (e, com a fila e o tíquete já impresso, recebe o tíquete REFAZER); o prato perdido sai como desperdício.
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { printableOrderSchema, TICKET_SCHEMA_VERSION } from "@meucardapio/shared-types";
import { resetLimits } from "../src/lib/slidingLimit";
import { login, makeApp, registerStore, resetDb } from "./helpers";

describe("P10 — desfazer a entrega e refazer prato de mesa", { timeout: 90_000 }, () => {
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
    return (await login(app, email, secret)).cookie!;
  }

  async function loja() {
    const { cookie, response } = await registerStore(app);
    const store = json(response).store as { id: string; slug: string };
    const owner = cookie!;
    const gerente = await membro(owner, "GERENTE", "Caio");
    const garcom = await membro(owner, "GARCOM", "Ana");
    const cozinha = await membro(owner, "COZINHA", "Bia");
    const call = (method: "GET" | "POST" | "PUT" | "PATCH", url: string, payload?: unknown, as = owner) => app.inject({ method, url, headers: { cookie: as }, payload: payload as never });
    const cat = json(await call("POST", "/api/catalog/categories", { name: "X" })).category.id;
    const pastel = json(await call("POST", "/api/catalog/products", { categoryId: cat, name: "Pastel", priceCents: 1200 })).product.id as string;
    const suco = json(await call("POST", "/api/catalog/products", { categoryId: cat, name: "Suco", priceCents: 800 })).product.id as string;
    const mesa = json(await call("POST", "/api/tables", { label: "1" })).table as { id: string; qrToken: string };
    return { owner, gerente, garcom, cozinha, store, call, pastel, suco, mesa };
  }
  type Loja = Awaited<ReturnType<typeof loja>>;

  async function pedido(l: Loja, ate: "CONFIRMADO" | "EM_PREPARO" | "PRONTO" | "CONCLUIDO") {
    resetLimits();
    const res = await app.inject({
      method: "POST",
      url: `/stores/${l.store.slug}/tables/${l.mesa.qrToken}/orders`,
      payload: { items: [{ productId: l.pastel, quantity: 1 }, { productId: l.suco, quantity: 2 }] },
    });
    expect(res.statusCode, res.body).toBe(201);
    const id = json(res).orderId as string;
    for (const to of ["CONFIRMADO", "EM_PREPARO", "PRONTO", "CONCLUIDO"] as const) {
      const step = await l.call("POST", `/api/orders/${id}/transition`, { to });
      expect(step.statusCode, step.body).toBe(200);
      if (to === ate) break;
    }
    return id;
  }
  const detalhe = async (l: Loja, id: string, as = l.owner) => json(await l.call("GET", `/api/orders/${id}`, undefined, as)).order;
  const itemId = async (l: Loja, id: string, name: string) => ((await detalhe(l, id)).items as { id: string; productName: string }[]).find((i) => i.productName === name)!.id;
  const refazer = (l: Loja, id: string, body: unknown, as = l.owner) => l.call("POST", `/api/orders/${id}/remake`, body, as);
  const desfazer = (l: Loja, id: string, reason?: unknown, as = l.owner) => l.call("POST", `/api/orders/${id}/undo`, reason === undefined ? {} : { reason }, as);

  it("desfazer a entrega: dono e gerente, com motivo, nos primeiros 15 min; o garçom não; depois do prazo nem o dono; conta recebida não volta", async () => {
    const l = await loja();
    const id = await pedido(l, "CONCLUIDO");

    // quem vê "Voltar um passo": dono e gerente (o garçom não vê, e o Concluído segue final para ele)
    expect((await detalhe(l, id)).canUndo).toBe(true);
    expect((await detalhe(l, id, l.gerente)).canUndo).toBe(true);
    expect((await detalhe(l, id, l.garcom)).canUndo).toBe(false);
    expect(json(await desfazer(l, id, { code: "TOQUE_ERRADO" }, l.garcom)).code).toBe("INVALID_TRANSITION");

    // sempre com motivo (mesmo dentro do prazo)
    expect(json(await desfazer(l, id, undefined, l.gerente)).code).toBe("UNDO_REASON_REQUIRED");
    const res = await desfazer(l, id, { code: "TOQUE_ERRADO" }, l.gerente);
    expect(res.statusCode, res.body).toBe(200);
    expect(json(res).order.status).toBe("PRONTO");
    const [audit] = await prisma.auditLog.findMany({ where: { targetId: id, action: "order.undo" } });
    expect(audit.metadata).toEqual({ from: "CONCLUIDO", to: "PRONTO", reason: "TOQUE_ERRADO" });

    // entregue de novo e 16 min depois: ninguém desfaz (nem o dono); o motivo do bloqueio aparece para a tela
    expect((await l.call("POST", `/api/orders/${id}/transition`, { to: "CONCLUIDO" })).statusCode).toBe(200);
    const last = await prisma.orderStatusHistory.findFirstOrThrow({ where: { orderId: id }, orderBy: { seq: "desc" } });
    await prisma.orderStatusHistory.update({ where: { id: last.id }, data: { createdAt: new Date(Date.now() - 16 * 60_000) } });
    const tarde = await detalhe(l, id);
    expect(tarde.canUndo).toBe(false);
    expect(tarde.blocked).toContainEqual({ to: "PRONTO", kind: "UNDO", reason: "DELIVERY_UNDO_EXPIRED" });
    expect(json(await desfazer(l, id, { code: "TOQUE_ERRADO" })).code).toBe("DELIVERY_UNDO_EXPIRED");

    // conta recebida: o Concluído volta a ser final
    const outro = await pedido(l, "CONCLUIDO");
    const recebida = await l.call("POST", `/api/tables/${l.mesa.id}/receive`, { paymentMethod: "PIX", expectedTotalCents: 5600 });
    expect(recebida.statusCode, recebida.body).toBe(201);
    expect((await detalhe(l, outro)).canUndo).toBe(false);
    expect(json(await desfazer(l, outro, { code: "TOQUE_ERRADO" })).code).toBe("INVALID_TRANSITION");
  });

  it("refazer: dono e gerente, pratos escolhidos e motivo; volta para Em preparo, a cozinha vê REFAZER, o histórico guarda o quê e por quê", async () => {
    const l = await loja();
    const id = await pedido(l, "PRONTO");
    const pastel = await itemId(l, id, "Pastel");

    expect((await detalhe(l, id)).canRemake).toBe(true);
    expect((await detalhe(l, id, l.gerente)).canRemake).toBe(true);
    expect((await detalhe(l, id, l.garcom)).canRemake).toBe(false);
    expect((await refazer(l, id, { itemIds: [pastel], reason: { code: "VOLTOU" } }, l.garcom)).statusCode).toBe(403);
    expect((await refazer(l, id, { itemIds: [pastel], reason: { code: "VOLTOU" } }, l.cozinha)).statusCode).toBe(403);

    expect(json(await refazer(l, id, { itemIds: [], reason: { code: "VOLTOU" } })).code).toBe("VALIDATION_ERROR");
    expect(json(await refazer(l, id, { itemIds: [pastel], reason: { code: "QUALQUER" } })).code).toBe("VALIDATION_ERROR");
    expect(json(await refazer(l, id, { itemIds: [pastel], reason: { code: "OUTRO", text: "   " } })).code).toBe("REMAKE_TEXT_REQUIRED");
    expect(json(await refazer(l, id, { itemIds: [randomUUID()], reason: { code: "VOLTOU" } })).code).toBe("ITEM_NOT_FOUND");

    const res = await refazer(l, id, { itemIds: [pastel], reason: { code: "OUTRO", text: "  caiu no chão  " } }, l.gerente);
    expect(res.statusCode, res.body).toBe(200);
    expect(json(res).remake).toEqual({ items: "1× Pastel", kitchenTicket: false, kitchenNotice: false, stockWasted: false });
    const depois = json(res).order;
    expect([depois.status, depois.canRemake]).toEqual(["EM_PREPARO", false]);
    expect(depois.timeline.find((e: { kind: string }) => e.kind === "REMAKE")).toMatchObject({ item: "1× Pastel", by: "Caio", reasonCode: "OUTRO", reasonText: "caiu no chão" });
    const [audit] = await prisma.auditLog.findMany({ where: { targetId: id, action: "order.remake" } });
    expect(audit.metadata).toEqual({ from: "PRONTO", reason: "OUTRO", items: 1, stockWasted: false, kitchenTicket: false });
    expect(JSON.stringify(audit.metadata)).not.toContain("chão");
    // o histórico de "refazer" não é um passo para frente: não se desfaz
    expect(json(await desfazer(l, id, { code: "TOQUE_ERRADO" })).code).toBe("NOTHING_TO_UNDO");

    // a cozinha vê REFAZER até marcar Pronto de novo
    const cozinha = async () => (json(await l.call("GET", "/api/orders/kitchen", undefined, l.cozinha)).orders as { id: string; remake?: string | null }[]).find((o) => o.id === id);
    expect((await cozinha())?.remake).toBe("1× Pastel");
    expect((await l.call("POST", `/api/orders/${id}/transition`, { to: "PRONTO" }, l.cozinha)).statusCode).toBe(200);
    expect(await cozinha()).toBeUndefined();
    expect((await l.call("POST", `/api/orders/${id}/transition`, { to: "CONCLUIDO" })).statusCode).toBe(200);

    // entregue também refaz (os dois pratos); confirmado (ainda na cozinha) não
    const suco = await itemId(l, id, "Suco");
    const entregue = await refazer(l, id, { itemIds: [pastel, suco, pastel], reason: { code: "MESA_ERRADA" } });
    expect(entregue.statusCode, entregue.body).toBe(200);
    expect(json(entregue).remake.items.split(", ").sort()).toEqual(["1× Pastel", "2× Suco"]);
    const confirmado = await pedido(l, "CONFIRMADO");
    expect(json(await refazer(l, confirmado, { itemIds: [await itemId(l, confirmado, "Pastel")], reason: { code: "VOLTOU" } })).code).toBe("REMAKE_INVALID");

    // conta recebida: não refaz (a correção depois disso é estorno)
    const fechado = await pedido(l, "CONCLUIDO");
    await l.call("POST", `/api/orders/${id}/transition`, { to: "PRONTO" });
    await l.call("POST", `/api/orders/${id}/transition`, { to: "CONCLUIDO" });
    await l.call("POST", `/api/orders/${confirmado}/transition`, { to: "EM_PREPARO" });
    await l.call("POST", `/api/orders/${confirmado}/transition`, { to: "PRONTO" });
    await l.call("POST", `/api/orders/${confirmado}/transition`, { to: "CONCLUIDO" });
    const recebida = await l.call("POST", `/api/tables/${l.mesa.id}/receive`, { paymentMethod: "PIX", expectedTotalCents: 8400 });
    expect(recebida.statusCode, recebida.body).toBe(201);
    expect((await detalhe(l, fechado)).canRemake).toBe(false);
    expect(json(await refazer(l, fechado, { itemIds: [await itemId(l, fechado, "Pastel")], reason: { code: "VOLTOU" } })).code).toBe("REMAKE_INVALID");
  });

  it("estoque: o prato perdido sai como desperdício (PEDIDO_REFEITO) só dos pratos refeitos; sem perda, nada muda", async () => {
    const l = await loja();
    const carne = json(await l.call("POST", "/api/stock/ingredients", { name: "Carne", unit: "G" })).ingredient.id as string;
    expect((await l.call("POST", `/api/stock/ingredients/${carne}/purchase`, { quantity: 10_000, totalCostCents: 40_000 })).statusCode).toBe(201);
    expect((await l.call("PUT", `/api/stock/products/${l.pastel}/recipe`, { items: [{ ingredientId: carne, quantity: 100 }] })).statusCode).toBe(200);
    expect((await l.call("PUT", `/api/stock/products/${l.suco}/recipe`, { items: [{ ingredientId: carne, quantity: 10 }] })).statusCode).toBe(200);
    const saldo = async () => Number((await prisma.ingredient.findUniqueOrThrow({ where: { id: carne } })).stockQty);

    const id = await pedido(l, "CONCLUIDO");
    expect(await saldo()).toBe(10_000 - 100 - 20);
    const cogs = (await prisma.order.findUniqueOrThrow({ where: { id } })).cogsCents;

    const perdido = await refazer(l, id, { itemIds: [await itemId(l, id, "Pastel")], reason: { code: "VOLTOU" }, stockWasted: true });
    expect(perdido.statusCode, perdido.body).toBe(200);
    expect(json(perdido).remake.stockWasted).toBe(true);
    expect(await saldo()).toBe(10_000 - 100 - 20 - 100);
    const waste = await prisma.stockMovement.findMany({ where: { orderId: id, type: "WASTE" }, select: { quantity: true, reason: true } });
    expect(waste.map((m) => [Number(m.quantity), m.reason])).toEqual([[-100, "PEDIDO_REFEITO"]]);
    // a venda é a mesma: o CMV do pedido não muda (o refeito é perda, não custo da venda)
    expect((await prisma.order.findUniqueOrThrow({ where: { id } })).cogsCents).toBe(cogs);

    // sem perda (o prato faltou e nunca foi feito): estoque igual
    await l.call("POST", `/api/orders/${id}/transition`, { to: "PRONTO" });
    const faltou = await refazer(l, id, { itemIds: [await itemId(l, id, "Suco")], reason: { code: "PRATO_FALTOU" } });
    expect(json(faltou).remake.stockWasted).toBe(false);
    expect(await saldo()).toBe(10_000 - 100 - 20 - 100);
  });

  it("cozinha (fila): com o tíquete já impresso sai o tíquete REFAZER só com os pratos; no modo antigo a tela pede para avisar", async () => {
    const l = await loja();
    await prisma.store.update({ where: { id: l.store.id }, data: { printMode: "QUEUE" } });
    const token = json(await l.call("POST", "/api/device-tokens", { label: "PC" })).token.token as string;
    const bearer = { authorization: `Bearer ${token}` };
    const claim = async () => json(await app.inject({ method: "POST", url: "/api/device/print-jobs/claim", headers: bearer, payload: {} })).job;
    const ack = (jobId: string) => app.inject({ method: "POST", url: `/api/device/print-jobs/${jobId}/ack`, headers: bearer, payload: { status: "PRINTED" } });

    const id = await pedido(l, "PRONTO");
    const original = await claim();
    expect(original.kind).toBe("ORDER_KITCHEN");
    await ack(original.id);

    const res = await refazer(l, id, { itemIds: [await itemId(l, id, "Suco")], reason: { code: "VOLTOU" } });
    expect(json(res).remake).toMatchObject({ kitchenTicket: true, kitchenNotice: false });
    const aviso = await claim();
    expect(aviso.kind).toBe("ORDER_REPRINT");
    expect(printableOrderSchema.safeParse(aviso.ticket).success).toBe(true);
    expect(aviso.ticket).toMatchObject({
      ticketSchemaVersion: TICKET_SCHEMA_VERSION,
      tableLabel: "Mesa 1",
      alteration: { removed: [], added: [{ quantity: 2, productName: "Suco" }], remake: "O cliente devolveu", orderNotes: null },
      notes: "REFAZER — MOTIVO: O cliente devolveu — 2x Suco",
    });
    await ack(aviso.id);

    // modo antigo (LEGACY): nada sai pela fila; a tela pede para avisar a cozinha
    await prisma.store.update({ where: { id: l.store.id }, data: { printMode: "LEGACY" } });
    const legado = await pedido(l, "PRONTO");
    const r = await refazer(l, legado, { itemIds: [await itemId(l, legado, "Pastel")], reason: { code: "PRATO_FALTOU" } });
    expect(json(r).remake).toMatchObject({ kitchenTicket: false, kitchenNotice: true });
    expect(await prisma.printJob.count({ where: { orderId: legado, kind: "ORDER_REPRINT" } })).toBe(0);
  });
});
