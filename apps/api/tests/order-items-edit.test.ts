// Auditoria de exceções, fase 2 — P6: cancelar UM item ou acrescentar itens num pedido já feito (decisão D6 do dono, 15/12/2026).
// O item cancelado fica (riscado no detalhe, linha do tempo, tíquete de alteração) e sai do total, da conta e da cozinha. Quem cancela
// item é quem cancela o pedido naquele momento (a equipe antes do preparo, o gerente e o dono depois). Estoque: devolve ou, já feito,
// vira desperdício; o acrescentado baixa na hora. Com a cozinha já com o tíquete (fila), sai um tíquete de ALTERAÇÃO.
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { printableOrderSchema, TICKET_SCHEMA_VERSION } from "@meucardapio/shared-types";
import { resetLimits } from "../src/lib/slidingLimit";
import { login, makeApp, registerStore, resetDb } from "./helpers";

describe("P6 — cancelar item e acrescentar itens", { timeout: 90_000 }, () => {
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
    return { id: json(invited).user.id as string, email, cookie: (await login(app, email, secret)).cookie! };
  }

  async function loja() {
    const { cookie, response } = await registerStore(app);
    const store = json(response).store as { id: string; slug: string };
    const owner = cookie!;
    const garcom = await membro(owner, "GARCOM", "Ana");
    const gerente = await membro(owner, "GERENTE", "Caio");
    const call = (method: "GET" | "POST" | "PUT", url: string, payload?: unknown, as = owner) => app.inject({ method, url, headers: { cookie: as }, payload: payload as never });
    const cat = json(await call("POST", "/api/catalog/categories", { name: "X" })).category.id;
    const produto = async (name: string, priceCents: number) => json(await call("POST", "/api/catalog/products", { categoryId: cat, name, priceCents })).product.id as string;
    const pizza = await produto("Pizza", 1000);
    const coca = await produto("Coca", 500);
    return { owner, store, garcom, gerente, call, pizza, coca };
  }
  type Loja = Awaited<ReturnType<typeof loja>>;

  async function pedido(l: Loja, status: "PENDENTE" | "CONFIRMADO" | "EM_PREPARO" | "PRONTO", items = [{ productId: l.pizza, quantity: 2 }, { productId: l.coca, quantity: 1 }], extra: Record<string, unknown> = {}) {
    const res = await app.inject({ method: "POST", url: `/stores/${l.store.slug}/orders`, payload: { type: "BALCAO", items, ...extra } });
    expect(res.statusCode, res.body).toBe(201);
    const id = json(res).orderId as string;
    for (const to of ["CONFIRMADO", "EM_PREPARO", "PRONTO"] as const) {
      if (status === "PENDENTE") break;
      expect((await l.call("POST", `/api/orders/${id}/transition`, { to })).statusCode).toBe(200);
      if (to === status) break;
    }
    return id;
  }
  const ver = async (l: Loja, id: string, as = l.owner) => json(await l.call("GET", `/api/orders/${id}`, undefined, as)).order;
  const itemDe = async (l: Loja, id: string, name: string) => (await ver(l, id)).items.find((i: { productName: string; canceled: unknown }) => i.productName === name && !i.canceled).id as string;
  const cancelarItem = (l: Loja, id: string, itemId: string, as = l.owner, body: Record<string, unknown> = { reason: { code: "ITEM_EM_FALTA" } }) =>
    l.call("POST", `/api/orders/${id}/items/${itemId}/cancel`, body, as);
  const acrescentar = (l: Loja, id: string, items: unknown, as = l.owner) => l.call("POST", `/api/orders/${id}/items`, { items }, as);
  const audits = (targetId: string, action: string) => prisma.auditLog.findMany({ where: { targetId, action }, orderBy: { createdAt: "asc" } });

  it("antes do preparo a equipe cancela o item: total refeito, item riscado no detalhe com quem e por quê, linha do tempo e auditoria só com código", async () => {
    const l = await loja();
    const id = await pedido(l, "CONFIRMADO");
    expect((await ver(l, id, l.garcom.cookie)).itemEdit).toEqual({ block: null, canCancel: true, canAdd: true });
    const coca = await itemDe(l, id, "Coca");

    expect(json(await cancelarItem(l, id, coca, l.garcom.cookie, {})).code).toBe("REASON_REQUIRED");
    const res = await cancelarItem(l, id, coca, l.garcom.cookie, { reason: { code: "OUTRO", text: "  cliente trocou de ideia  " } });
    expect(res.statusCode, res.body).toBe(200);
    // a resposta (e o quadro) trazem só os itens ativos
    expect(json(res).order.items.map((i: { productName: string }) => i.productName)).toEqual(["Pizza"]);
    expect(json(res).order.totalCents).toBe(2000);

    const detalhe = await ver(l, id);
    expect([detalhe.subtotalCents, detalhe.totalCents]).toEqual([2000, 2000]);
    const riscado = detalhe.items.find((i: { productName: string }) => i.productName === "Coca");
    expect(riscado.canceled).toMatchObject({ by: "Ana", reasonCode: "OUTRO", reasonText: "cliente trocou de ideia", stockWasted: false });
    expect(detalhe.timeline).toContainEqual(expect.objectContaining({ kind: "ITEM_CANCEL", item: "1× Coca", by: "Ana", byRole: "STAFF", reasonCode: "OUTRO" }));
    expect(JSON.stringify(detalhe)).not.toContain(l.garcom.email);
    const logged = await audits(id, "order.item_cancel");
    expect(logged.map((a) => [a.userId, a.metadata])).toEqual([[l.garcom.id, { reason: "OUTRO", stockWasted: false, status: "CONFIRMADO" }]]);
    expect(JSON.stringify(logged)).not.toContain("ideia");
    const quadro = json(await l.call("GET", "/api/orders")).orders.find((o: { id: string }) => o.id === id);
    expect(quadro.items.map((i: { productName: string }) => i.productName)).toEqual(["Pizza"]);

    // de novo, o último e o que não existe
    expect(json(await cancelarItem(l, id, coca)).code).toBe("ITEM_ALREADY_CANCELED");
    expect(json(await cancelarItem(l, id, await itemDe(l, id, "Pizza"))).code).toBe("ITEM_LAST_ACTIVE");
    expect((await cancelarItem(l, id, "nao-existe")).statusCode).toBe(404);
  });

  it("em preparo: garçom não cancela item (pede ao gerente); o gerente cancela; todos acrescentam, com preço do servidor e linha do tempo", async () => {
    const l = await loja();
    const id = await pedido(l, "EM_PREPARO");
    expect((await ver(l, id, l.garcom.cookie)).itemEdit).toEqual({ block: null, canCancel: false, canAdd: true });
    const coca = await itemDe(l, id, "Coca");
    const negado = await cancelarItem(l, id, coca, l.garcom.cookie);
    expect([negado.statusCode, json(negado).code]).toEqual([403, "ITEM_CANCEL_FORBIDDEN"]);
    expect((await cancelarItem(l, id, coca, l.gerente.cookie)).statusCode).toBe(200);

    const add = await acrescentar(l, id, [{ productId: l.coca, quantity: 2, notes: "gelada" }], l.garcom.cookie);
    expect(add.statusCode, add.body).toBe(200);
    expect(json(add).order.totalCents).toBe(3000); // 2 pizzas (2000) + 2 cocas (1000)
    const detalhe = await ver(l, id);
    const nova = detalhe.items.find((i: { productName: string; canceled: unknown }) => i.productName === "Coca" && !i.canceled);
    expect(nova).toMatchObject({ quantity: 2, unitPriceCents: 500, notes: "gelada" });
    expect(typeof nova.addedAt).toBe("string");
    expect(detalhe.timeline).toContainEqual(expect.objectContaining({ kind: "ITEM_ADD", item: "2× Coca", by: "Ana" }));
    expect((await audits(id, "order.item_add")).map((a) => a.metadata)).toEqual([{ count: 1, status: "EM_PREPARO" }]);

    // corpo inválido, produto de outra loja e produto inativo
    expect(json(await acrescentar(l, id, [])).code).toBe("VALIDATION_ERROR");
    expect(json(await acrescentar(l, id, [{ productId: "nao-existe", quantity: 1 }])).code).toBe("PRODUCT_NOT_FOUND");
    await prisma.product.update({ where: { id: l.pizza }, data: { active: false } });
    expect(json(await acrescentar(l, id, [{ productId: l.pizza, quantity: 1 }])).code).toBe("ITEM_UNAVAILABLE");
  });

  it("bloqueios: cupom, pagamento e pedido encerrado não mudam de itens (o detalhe diz por quê)", async () => {
    const l = await loja();
    expect((await l.call("POST", "/api/coupons", { code: "DEZ", discountType: "PERCENT", discountValue: 10, maxUses: 5 })).statusCode).toBe(201);
    const comCupom = await pedido(l, "CONFIRMADO", undefined, { couponCode: "DEZ" });
    expect((await ver(l, comCupom)).itemEdit).toEqual({ block: "ITEM_EDIT_COUPON", canCancel: false, canAdd: false });
    expect(json(await acrescentar(l, comCupom, [{ productId: l.coca, quantity: 1 }])).code).toBe("ITEM_EDIT_COUPON");

    const pago = await pedido(l, "CONFIRMADO");
    await prisma.payment.create({ data: { orderId: pago, storeId: l.store.id, status: "APROVADO", amountCents: 2500 } });
    expect((await ver(l, pago)).itemEdit.block).toBe("ITEM_EDIT_PAID");
    expect(json(await cancelarItem(l, pago, await itemDe(l, pago, "Coca"))).code).toBe("ITEM_EDIT_PAID");

    const concluido = await pedido(l, "PRONTO");
    expect((await l.call("POST", `/api/orders/${concluido}/transition`, { to: "CONCLUIDO" })).statusCode).toBe(200);
    expect((await ver(l, concluido)).itemEdit.block).toBe("ITEM_EDIT_CLOSED");
    expect(json(await acrescentar(l, concluido, [{ productId: l.coca, quantity: 1 }])).code).toBe("ITEM_EDIT_CLOSED");
    // nada mudou
    expect(await prisma.orderItem.count({ where: { orderId: { in: [comCupom, pago, concluido] }, OR: [{ canceledAt: { not: null } }, { addedAt: { not: null } }] } })).toBe(0);
  });

  it("estoque: cancelar devolve o insumo, já feito vira desperdício, acrescentado baixa na hora e cancelar o pedido depois devolve só o resto", async () => {
    const l = await loja();
    const carne = json(await l.call("POST", "/api/stock/ingredients", { name: "Carne", unit: "G" })).ingredient.id as string;
    expect((await l.call("POST", `/api/stock/ingredients/${carne}/purchase`, { quantity: 10_000, totalCostCents: 40_000 })).statusCode).toBe(201); // R$ 4,00 a cada 100 g
    expect((await l.call("PUT", `/api/stock/products/${l.pizza}/recipe`, { items: [{ ingredientId: carne, quantity: 100 }] })).statusCode).toBe(200);
    expect((await l.call("PUT", `/api/stock/products/${l.coca}/recipe`, { items: [{ ingredientId: carne, quantity: 50 }] })).statusCode).toBe(200);
    const saldo = async () => (await prisma.ingredient.findUniqueOrThrow({ where: { id: carne } })).stockQty;
    const cmv = async (id: string) => (await prisma.order.findUniqueOrThrow({ where: { id } })).cogsCents;

    const id = await pedido(l, "CONFIRMADO"); // 2 pizzas (200 g) + 1 coca (50 g)
    expect([await saldo(), await cmv(id)]).toEqual([9_750, 1_000]);
    await cancelarItem(l, id, await itemDe(l, id, "Coca")); // não feito: volta ao estoque
    expect([await saldo(), await cmv(id)]).toEqual([9_800, 800]);

    expect((await acrescentar(l, id, [{ productId: l.coca, quantity: 1 }])).statusCode).toBe(200); // acrescentado: baixa na hora
    expect([await saldo(), await cmv(id)]).toEqual([9_750, 1_000]);
    const feito = await cancelarItem(l, id, await itemDe(l, id, "Coca"), l.owner, { reason: { code: "CLIENTE_DESISTIU" }, stockWasted: true });
    expect(json(feito).order.totalCents).toBe(2000);
    expect([await saldo(), await cmv(id)]).toEqual([9_750, 800]); // estornou a venda e saiu de novo como desperdício
    const movs = await prisma.stockMovement.findMany({ where: { orderId: id }, orderBy: { createdAt: "asc" }, select: { type: true, quantity: true, reason: true } });
    expect(movs.filter((m) => m.type === "WASTE")).toEqual([{ type: "WASTE", quantity: -50, reason: "PEDIDO_CANCELADO" }]);
    expect((await prisma.orderItem.findMany({ where: { orderId: id, stockWasted: true } })).length).toBe(1);

    // cancelar o pedido inteiro devolve só o que ainda estava baixado (as 2 pizzas); o desperdício fica
    expect((await l.call("POST", `/api/orders/${id}/cancel`, { reason: { code: "CLIENTE_DESISTIU" } })).statusCode).toBe(200);
    expect(await saldo()).toBe(9_950);
  });

  it("cozinha (fila): tíquete já impresso ⇒ sai o tíquete de ALTERAÇÃO (o que saiu, o que entrou e o pedido como ficou); 2ª via não conta; LEGACY não cria job", async () => {
    const l = await loja();
    await prisma.store.update({ where: { id: l.store.id }, data: { printMode: "QUEUE" } });
    const token = json(await l.call("POST", "/api/device-tokens", { label: "PC" })).token.token as string;
    const bearer = { authorization: `Bearer ${token}` };
    const claim = async () => json(await app.inject({ method: "POST", url: "/api/device/print-jobs/claim", headers: bearer, payload: {} })).job;
    const ack = (jobId: string) => app.inject({ method: "POST", url: `/api/device/print-jobs/${jobId}/ack`, headers: bearer, payload: { status: "PRINTED" } });

    const id = await pedido(l, "CONFIRMADO", undefined, { notes: "sem cebola" });
    const original = await claim();
    expect(original.kind).toBe("ORDER_KITCHEN");
    expect((await ack(original.id)).statusCode).toBe(200);

    await cancelarItem(l, id, await itemDe(l, id, "Coca"));
    await acrescentar(l, id, [{ productId: l.pizza, quantity: 1 }]);
    const saiu = await claim();
    expect(saiu.kind).toBe("ORDER_REPRINT");
    expect(printableOrderSchema.safeParse(saiu.ticket).success).toBe(true);
    expect(saiu.ticket).toMatchObject({
      ticketSchemaVersion: TICKET_SCHEMA_VERSION,
      reprintCount: 0,
      alteration: { removed: [{ quantity: 1, productName: "Coca" }], added: [], orderNotes: "sem cebola" },
      notes: "ALTERAÇÃO — SAIU: 1x Coca · OBS: sem cebola",
    });
    // o tíquete sai com os itens ATIVOS e o total de agora (o acréscimo já entrou)
    expect(saiu.ticket.items.map((i: { productName: string; quantity: number }) => [i.productName, i.quantity])).toEqual([["Pizza", 2], ["Pizza", 1]]);
    expect(saiu.ticket.totalCents).toBe(3000);
    await ack(saiu.id);
    const entrou = await claim();
    expect(entrou.ticket.alteration).toEqual({ removed: [], added: [{ quantity: 1, productName: "Pizza" }], orderNotes: "sem cebola" });
    await ack(entrou.id);

    // a 2ª via pedida depois continua sendo a "1"
    const via = await l.call("POST", `/api/orders/${id}/reprint`);
    expect([via.statusCode, json(via).job.reprintNumber]).toEqual([201, 1]);

    // tíquete ainda na fila: não precisa de alteração (sai montado na hora, já certo)
    const naFila = await pedido(l, "CONFIRMADO");
    await cancelarItem(l, naFila, await itemDe(l, naFila, "Coca"));
    expect(await prisma.printJob.count({ where: { orderId: naFila } })).toBe(1);

    // LEGACY (modo antigo, D3 escolheu a fila): ninguém consome jobs, então não se cria o de alteração
    await prisma.store.update({ where: { id: l.store.id }, data: { printMode: "LEGACY" } });
    const legado = await pedido(l, "CONFIRMADO");
    await prisma.order.update({ where: { id: legado }, data: { printedAt: new Date() } });
    await cancelarItem(l, legado, await itemDe(l, legado, "Coca"));
    expect(await prisma.printJob.count({ where: { orderId: legado, kind: "ORDER_REPRINT" } })).toBe(0);
  });

  it("cozinha e mesa: o item cancelado aparece riscado na tela da cozinha, sai da conta da mesa e, recebida a mesa, o pedido não muda mais", async () => {
    const l = await loja();
    const id = await pedido(l, "EM_PREPARO");
    await cancelarItem(l, id, await itemDe(l, id, "Coca"), l.gerente.cookie);
    const cozinha = json(await l.call("GET", "/api/orders/kitchen")).orders.find((o: { id: string }) => o.id === id);
    expect(cozinha.items.map((i: { name: string; canceled?: boolean }) => [i.name, i.canceled ?? false])).toEqual([["Pizza", false], ["Coca", true]]);

    const mesa = json(await l.call("POST", "/api/tables", { label: "4" })).table as { id: string; qrToken: string };
    resetLimits();
    const qr = await app.inject({ method: "POST", url: `/stores/${l.store.slug}/tables/${mesa.qrToken}/orders`, payload: { items: [{ productId: l.pizza, quantity: 1 }, { productId: l.coca, quantity: 2 }] } });
    expect(qr.statusCode, qr.body).toBe(201);
    const daMesa = json(qr).orderId as string;
    expect((await l.call("POST", `/api/orders/${daMesa}/transition`, { to: "CONFIRMADO" })).statusCode).toBe(200);
    await cancelarItem(l, daMesa, await itemDe(l, daMesa, "Coca"), l.garcom.cookie);
    const conta = json(await l.call("GET", `/api/tables/${mesa.id}/account`));
    expect(conta.totalCents).toBe(1000);
    expect(conta.orders[0].items.map((i: { productName: string }) => i.productName)).toEqual(["Pizza"]);
    const recebida = await l.call("POST", `/api/tables/${mesa.id}/receive`, { paymentMethod: "PIX", expectedTotalCents: 1000 });
    expect(recebida.statusCode, recebida.body).toBe(201);
    expect(json(await acrescentar(l, daMesa, [{ productId: l.coca, quantity: 1 }])).code).toMatch(/^ITEM_EDIT_(RECEIVED|CLOSED)$/);
  });
});
