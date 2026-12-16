// Auditoria de exceções, fase 2 — P7: pedido de cancelamento e aprovação (decisões do dono D1, D2, D5 e D6, 15/12/2026).
// Quem não pode cancelar PEDE com motivo; a cozinha responde se já preparou; o dono ou o GERENTE (D1) aprova cancelando pelo fluxo
// normal ou recusa com motivo. A cozinha segue cancelando antes do preparo (D2). O cliente do QR não pede (D5: não há rota pública).
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { resetLimits } from "../src/lib/slidingLimit";
import { login, makeApp, registerStore, resetDb } from "./helpers";

describe("P7 — pedido de cancelamento", { timeout: 60_000 }, () => {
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
    const garcom = await membro(cookie!, "GARCOM", "Ana");
    const cozinha = await membro(cookie!, "COZINHA", "Beto");
    const gerente = await membro(cookie!, "GERENTE", "Caio");
    const cat = json(await app.inject({ method: "POST", url: "/api/catalog/categories", headers: { cookie: cookie! }, payload: { name: "X" } })).category.id;
    const productId = json(await app.inject({ method: "POST", url: "/api/catalog/products", headers: { cookie: cookie! }, payload: { categoryId: cat, name: "P", priceCents: 1000 } })).product.id as string;
    return { owner: cookie!, store, productId, garcom, cozinha, gerente };
  }
  type Loja = Awaited<ReturnType<typeof loja>>;
  async function pedido(l: Loja, status: "PENDENTE" | "CONFIRMADO" | "EM_PREPARO" | "PRONTO" = "EM_PREPARO") {
    const res = await app.inject({ method: "POST", url: `/stores/${l.store.slug}/orders`, payload: { type: "BALCAO", items: [{ productId: l.productId, quantity: 1 }] } });
    expect(res.statusCode).toBe(201);
    const id = json(res).orderId as string;
    for (const to of ["CONFIRMADO", "EM_PREPARO", "PRONTO"] as const) {
      if (status === "PENDENTE") break;
      await transition(l.owner, id, to);
      if (to === status) break;
    }
    return id;
  }
  const transition = (cookie: string, id: string, to: string) => app.inject({ method: "POST", url: `/api/orders/${id}/transition`, headers: { cookie }, payload: { to } });
  const pedir = (cookie: string, id: string, reason: unknown = { code: "CLIENTE_DESISTIU" }) =>
    app.inject({ method: "POST", url: `/api/orders/${id}/cancel-request`, headers: { cookie }, payload: { reason } });
  const responder = (cookie: string, id: string, answer: unknown) => app.inject({ method: "POST", url: `/api/orders/${id}/cancel-request/kitchen`, headers: { cookie }, payload: { answer } });
  const recusar = (cookie: string, id: string, text?: unknown) =>
    app.inject({ method: "POST", url: `/api/orders/${id}/cancel-request/reject`, headers: { cookie }, payload: text === undefined ? {} : { text } });
  const cancelar = (cookie: string, id: string, extra: Record<string, unknown> = {}) =>
    app.inject({ method: "POST", url: `/api/orders/${id}/cancel`, headers: { cookie }, payload: { reason: { code: "CLIENTE_DESISTIU" }, ...extra } });
  const ver = async (cookie: string, id: string) => json(await app.inject({ method: "GET", url: `/api/orders/${id}`, headers: { cookie } })).order;
  const audits = (targetId: string, action: string) => prisma.auditLog.findMany({ where: { targetId, action }, orderBy: { createdAt: "asc" } });

  it("garçom em preparo: não cancela, PEDE; o pedido mostra o pedido de cancelamento com o nome (nunca o e-mail) e quem decide vê que pode", async () => {
    const l = await loja();
    const id = await pedido(l);
    const antes = await ver(l.garcom.cookie, id);
    expect(antes.allowedTransitions.some((t: { kind: string }) => t.kind === "CANCEL")).toBe(false);
    expect(antes.blocked).toContainEqual({ to: "CANCELADO", kind: "CANCEL", reason: "CANCEL_AFTER_PREP_OWNER_ONLY" });
    expect([antes.canRequestCancel, antes.cancelRequest]).toEqual([true, null]);
    expect((await cancelar(l.garcom.cookie, id)).statusCode).toBe(403);

    expect(json(await pedir(l.garcom.cookie, id, {})).code).toBe("REASON_REQUIRED");
    const res = await pedir(l.garcom.cookie, id, { code: "OUTRO", text: "  Cliente foi embora  " });
    expect(res.statusCode, res.body).toBe(200);
    const visto = json(res).order;
    expect(visto.cancelRequest).toMatchObject({ by: "Ana", reasonCode: "OUTRO", reasonText: "Cliente foi embora", kitchenAnswer: null });
    expect(visto.canRequestCancel).toBe(false);
    expect(visto.canDecideCancelRequest).toBe(false); // o garçom não decide
    expect(JSON.stringify(visto)).not.toContain(l.garcom.email);
    expect((await ver(l.owner, id)).canDecideCancelRequest).toBe(true);
    expect((await ver(l.gerente.cookie, id)).canDecideCancelRequest).toBe(true);
    // pedir de novo: 409, sem duplicar
    expect(json(await pedir(l.cozinha.cookie, id)).code).toBe("CANCEL_REQUEST_EXISTS");
    expect(await prisma.orderCancelRequest.count({ where: { orderId: id } })).toBe(1);
    // auditoria na mesma transação, só com código (ADR-0014)
    const logged = await audits(id, "order.cancel_request");
    expect(logged.map((a) => [a.userId, a.metadata])).toEqual([[l.garcom.id, { reason: "OUTRO", status: "EM_PREPARO" }]]);
    expect(JSON.stringify(logged)).not.toContain("embora");
    // o pedido segue no quadro, com o pedido de cancelamento
    const quadro = json(await app.inject({ method: "GET", url: "/api/orders", headers: { cookie: l.owner } })).orders.find((o: { id: string }) => o.id === id);
    expect(quadro.cancelRequest.reasonCode).toBe("OUTRO");
  });

  it("a cozinha responde (e pode corrigir); o Modo cozinha mostra o pedido de cancelamento; resposta inválida ou sem pedido aberto é recusada", async () => {
    const l = await loja();
    const id = await pedido(l);
    expect(json(await responder(l.cozinha.cookie, id, "PREPARADO")).code).toBe("CANCEL_REQUEST_NOT_FOUND");
    await pedir(l.garcom.cookie, id);
    expect(json(await responder(l.cozinha.cookie, id, "TALVEZ")).code).toBe("VALIDATION_ERROR");
    expect((await responder(l.cozinha.cookie, id, "NAO_COMECEI")).statusCode).toBe(200);
    const res = await responder(l.cozinha.cookie, id, "PREPARADO");
    expect(json(res).order.cancelRequest.kitchenAnswer).toBe("PREPARADO");
    const kitchen = json(await app.inject({ method: "GET", url: "/api/orders/kitchen", headers: { cookie: l.cozinha.cookie } }));
    expect(kitchen.orders.find((o: { id: string }) => o.id === id).cancelRequest).toMatchObject({ by: "Ana", kitchenAnswer: "PREPARADO" });
    expect((await audits(id, "order.cancel_request_kitchen")).map((a) => a.metadata)).toEqual([{ answer: "NAO_COMECEI" }, { answer: "PREPARADO" }]);
  });

  it("D1: o GERENTE aprova cancelando direto (com desperdício, D6); o pedido de cancelamento fica APROVADO por ele na mesma transação", async () => {
    const l = await loja();
    const id = await pedido(l);
    await pedir(l.garcom.cookie, id);
    await responder(l.cozinha.cookie, id, "PREPARADO");
    const gerenteVe = await ver(l.gerente.cookie, id);
    expect(gerenteVe.allowedTransitions.some((t: { kind: string }) => t.kind === "CANCEL")).toBe(true);
    expect(gerenteVe.canRequestCancel).toBe(false);
    const res = await cancelar(l.gerente.cookie, id, { stockWasted: true });
    expect(res.statusCode, res.body).toBe(200);
    const row = await prisma.orderCancelRequest.findFirstOrThrow({ where: { orderId: id } });
    expect([row.status, row.decidedById]).toEqual(["APPROVED", l.gerente.id]);
    expect((await audits(id, "order.cancel"))[0].metadata).toEqual({ source: "PANEL", reason: "CLIENTE_DESISTIU", stockWasted: true, approvedRequest: true });
    // a linha do tempo conta a história inteira
    const timeline = (await ver(l.owner, id)).timeline as { kind: string; by: string | null; reasonCode: string | null }[];
    expect(timeline.filter((t) => t.kind.startsWith("CANCEL")).map((t) => [t.kind, t.by, t.reasonCode])).toEqual([
      ["CANCEL_REQUEST", "Ana", "CLIENTE_DESISTIU"],
      ["CANCEL_REQUEST_KITCHEN", "Beto", "PREPARADO"],
      ["CANCEL", "Caio", "CLIENTE_DESISTIU"],
    ]);
  });

  it("recusar: só o dono ou o gerente, com motivo; a recusa entra na linha do tempo (o texto não vai para a auditoria) e o pedido pode ser pedido de novo", async () => {
    const l = await loja();
    const id = await pedido(l);
    await pedir(l.garcom.cookie, id);
    expect(json(await recusar(l.cozinha.cookie, id, "não")).code).toBe("FORBIDDEN_ROLE");
    expect(json(await recusar(l.owner, id)).code).toBe("CANCEL_REQUEST_REJECT_REASON_REQUIRED");
    expect(json(await recusar(l.owner, id, "x".repeat(201))).code).toBe("TEXT_TOO_LONG");
    const res = await recusar(l.owner, id, "Já está saindo, o cliente vai levar");
    expect(res.statusCode, res.body).toBe(200);
    expect(json(res).order.cancelRequest).toBeNull();
    expect(json(res).order.status).toBe("EM_PREPARO");
    const timeline = (await ver(l.owner, id)).timeline as { kind: string; reasonText: string | null }[];
    expect(timeline.find((t) => t.kind === "CANCEL_REQUEST_REJECTED")?.reasonText).toBe("Já está saindo, o cliente vai levar");
    const logged = await audits(id, "order.cancel_request_reject");
    expect(logged).toHaveLength(1);
    expect(JSON.stringify(logged)).not.toContain("saindo");
    expect(json(await recusar(l.owner, id, "de novo")).code).toBe("CANCEL_REQUEST_NOT_FOUND");
    expect((await pedir(l.garcom.cookie, id)).statusCode).toBe(200); // depois da recusa, um novo pedido é possível
  });

  it("D2: a cozinha cancela direto antes do preparo (não pede); o dono nunca pede; pedido final não aceita pedido", async () => {
    const l = await loja();
    const aceito = await pedido(l, "CONFIRMADO");
    expect((await ver(l.cozinha.cookie, aceito)).canRequestCancel).toBe(false);
    expect(json(await pedir(l.cozinha.cookie, aceito)).code).toBe("CANCEL_REQUEST_NOT_NEEDED");
    expect((await cancelar(l.cozinha.cookie, aceito)).statusCode).toBe(200);
    const outro = await pedido(l);
    expect(json(await pedir(l.owner, outro)).code).toBe("CANCEL_REQUEST_NOT_NEEDED");
    expect(json(await pedir(l.garcom.cookie, aceito)).code).toBe("CANCEL_REQUEST_NOT_ALLOWED"); // já cancelado
  });

  it("concluir com pedido de cancelamento em aberto fecha o pedido de cancelamento sem decisão (CLOSED)", async () => {
    const l = await loja();
    const id = await pedido(l, "PRONTO");
    await pedir(l.garcom.cookie, id);
    expect((await transition(l.owner, id, "CONCLUIDO")).statusCode).toBe(200);
    const row = await prisma.orderCancelRequest.findFirstOrThrow({ where: { orderId: id } });
    expect([row.status, row.decidedById]).toEqual(["CLOSED", null]);
    expect((await ver(l.owner, id)).cancelRequest).toBeNull();
  });

  it("pedido pago online: o gerente não cancela (o estorno é do dono) mas pode pedir; o dono decide", async () => {
    const l = await loja();
    const id = await pedido(l);
    await prisma.payment.create({ data: { orderId: id, storeId: l.store.id, status: "APROVADO", amountCents: 1000 } });
    const gerenteVe = await ver(l.gerente.cookie, id);
    expect(gerenteVe.blocked).toContainEqual({ to: "CANCELADO", kind: "CANCEL", reason: "REFUND_REQUIRES_OWNER" });
    expect(gerenteVe.canRequestCancel).toBe(true);
    expect((await pedir(l.gerente.cookie, id)).statusCode).toBe(200);
    expect((await ver(l.owner, id)).canDecideCancelRequest).toBe(true);
  });
});
