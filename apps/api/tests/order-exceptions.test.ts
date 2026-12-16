// Auditoria de exceções, fase 1 (docs/AUDITORIA-EXCECOES.md):
// P1 — cancelar e desfazer gravam a auditoria NA MESMA transação, só com códigos; o detalhe traz a linha do tempo inteira.
// P2 — desfazer leva motivo (opcional no prazo, obrigatório depois dele; texto só em OUTRO, nunca na auditoria).
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { activateSubscription } from "../src/lib/subscription";
import { resetLimits } from "../src/lib/slidingLimit";
import { login, makeApp, registerStore, resetDb } from "./helpers";

describe("exceções da operação — motivo, auditoria e linha do tempo", { timeout: 60_000 }, () => {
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
    const subscription = await prisma.subscription.findFirstOrThrow({ where: { storeId: store.id } });
    await activateSubscription({ subscriptionId: subscription.id, planCode: "PRO" });
    const email = `x-${randomUUID().slice(0, 8)}@t.com`;
    const secret = randomUUID();
    const invited = await app.inject({ method: "POST", url: "/api/users", headers: { cookie: cookie! }, payload: { email, password: secret } });
    expect(invited.statusCode).toBe(201);
    const staffId = json(invited).user.id as string;
    const staff = (await login(app, email, secret)).cookie!;
    const cat = json(await app.inject({ method: "POST", url: "/api/catalog/categories", headers: { cookie: cookie! }, payload: { name: "X" } })).category.id;
    const productId = json(await app.inject({ method: "POST", url: "/api/catalog/products", headers: { cookie: cookie! }, payload: { categoryId: cat, name: "P", priceCents: 1000 } })).product.id as string;
    return { owner: cookie!, staff, staffId, email, store, productId };
  }
  type Loja = Awaited<ReturnType<typeof loja>>;
  async function pedido(l: Loja) {
    const res = await app.inject({ method: "POST", url: `/stores/${l.store.slug}/orders`, payload: { type: "BALCAO", items: [{ productId: l.productId, quantity: 1 }] } });
    expect(res.statusCode).toBe(201);
    return json(res).orderId as string;
  }
  const transition = (cookie: string, id: string, to: string) => app.inject({ method: "POST", url: `/api/orders/${id}/transition`, headers: { cookie }, payload: { to } });
  const undo = (cookie: string, id: string, reason?: unknown) =>
    app.inject({ method: "POST", url: `/api/orders/${id}/undo`, headers: { cookie }, ...(reason === undefined ? {} : { payload: { reason } }) });
  const audits = (targetId: string, action: string) => prisma.auditLog.findMany({ where: { targetId, action }, orderBy: { createdAt: "asc" } });

  it("P2: desfazer no prazo aceita sem motivo ou com motivo; o código vai ao histórico e à auditoria, o texto só ao histórico", async () => {
    const l = await loja();
    const id = await pedido(l);
    await transition(l.staff, id, "CONFIRMADO");
    expect((await undo(l.staff, id)).statusCode).toBe(200); // aviso logo depois do toque, cliente antigo: sem motivo ainda vale
    await transition(l.staff, id, "CONFIRMADO");
    expect((await undo(l.staff, id, { code: "OUTRO" })).statusCode).toBe(400); // OUTRO sem texto
    expect(json(await undo(l.staff, id, { code: "INVENTADO" })).code).toBe("REASON_INVALID");
    expect(json(await undo(l.staff, id, { code: "OUTRO", text: "x".repeat(201) })).code).toBe("TEXT_TOO_LONG");
    const ok = await undo(l.staff, id, { code: "OUTRO", text: "  Cliente pediu para esperar  " });
    expect(ok.statusCode).toBe(200);

    const undos = await prisma.orderStatusHistory.findMany({ where: { orderId: id, kind: "UNDO" }, orderBy: { seq: "asc" } });
    expect(undos.map((h) => [h.reasonCode, h.reasonText])).toEqual([[null, null], ["OUTRO", "Cliente pediu para esperar"]]);
    const logged = await audits(id, "order.undo");
    expect(logged.map((a) => a.metadata)).toEqual([{ from: "CONFIRMADO", to: "PENDENTE" }, { from: "CONFIRMADO", to: "PENDENTE", reason: "OUTRO" }]);
    expect(JSON.stringify(logged)).not.toContain("Cliente pediu"); // ADR-0014: texto livre nunca na auditoria
    expect(logged.every((a) => a.userId === l.staffId)).toBe(true);
  });

  it("P1: cancelar grava a auditoria com o código, a origem e o desperdício; a nota do Outro não entra", async () => {
    const l = await loja();
    const id = await pedido(l);
    await transition(l.owner, id, "CONFIRMADO");
    await transition(l.owner, id, "EM_PREPARO");
    const res = await app.inject({
      method: "POST",
      url: `/api/orders/${id}/cancel`,
      headers: { cookie: l.owner },
      payload: { reason: { code: "OUTRO", text: "Cliente brigou no balcão" }, stockWasted: true },
    });
    expect(res.statusCode).toBe(200);
    const logged = await audits(id, "order.cancel");
    expect(logged).toHaveLength(1); // uma vez só (antes ia também depois do commit)
    expect(logged[0].metadata).toEqual({ source: "PANEL", reason: "OUTRO", stockWasted: true });
    expect(JSON.stringify(logged)).not.toContain("brigou");
  });

  it("P1: o detalhe traz a linha do tempo inteira, com o papel de quem fez e o nome de exibição (nunca o e-mail)", async () => {
    const l = await loja();
    await prisma.user.update({ where: { id: l.staffId }, data: { displayName: "Rafa" } });
    const id = await pedido(l);
    await transition(l.staff, id, "CONFIRMADO");
    await transition(l.owner, id, "EM_PREPARO");
    await undo(l.owner, id, { code: "TOQUE_ERRADO" });
    await app.inject({ method: "POST", url: `/api/orders/${id}/cancel`, headers: { cookie: l.owner }, payload: { reason: { code: "ITEM_EM_FALTA" } } });

    const res = await app.inject({ method: "GET", url: `/api/orders/${id}`, headers: { cookie: l.staff } });
    expect(res.statusCode).toBe(200);
    const timeline = json(res).order.timeline as { status: string; kind: string; source: string; by: string | null; byRole: string | null; reasonCode: string | null }[];
    expect(timeline.map((t) => [t.status, t.kind, t.source, t.by, t.byRole, t.reasonCode])).toEqual([
      ["PENDENTE", "ADVANCE", "SYSTEM", null, null, null], // a criação do pedido entra como sistema
      ["CONFIRMADO", "ADVANCE", "PANEL", "Rafa", "STAFF", null],
      ["EM_PREPARO", "ADVANCE", "PANEL", null, "OWNER", null], // dono sem nome de exibição: só o papel
      ["CONFIRMADO", "UNDO", "PANEL", null, "OWNER", "TOQUE_ERRADO"],
      ["CANCELADO", "CANCEL", "PANEL", null, "OWNER", "ITEM_EM_FALTA"],
    ]);
    expect(res.body).not.toContain(l.email);
    expect(res.body).not.toContain(l.email.split("@")[0]);
    // A lista do quadro não carrega a linha do tempo.
    const list = json(await app.inject({ method: "GET", url: "/api/orders", headers: { cookie: l.owner } }));
    expect(JSON.stringify(list)).not.toContain("timeline");
  });
  it("P1: juntar, separar e trocar o garçom gravam o registro junto com a mudança (já está lá quando a resposta chega)", async () => {
    const l = await loja();
    const mesa = async (label: string) => json(await app.inject({ method: "POST", url: "/api/tables", headers: { cookie: l.owner }, payload: { label } })).table.id as string;
    const [a, b] = [await mesa("1"), await mesa("2")];
    expect((await app.inject({ method: "POST", url: `/api/tables/${a}/join`, headers: { cookie: l.staff }, payload: { tableIds: [b] } })).statusCode).toBe(200);
    expect((await audits(a, "table.join"))[0]).toMatchObject({ userId: l.staffId, metadata: { tableIds: [a, b] } });
    expect((await app.inject({ method: "POST", url: `/api/tables/${a}/separate`, headers: { cookie: l.staff } })).statusCode).toBe(200);
    expect(await audits(a, "table.separate")).toHaveLength(1);
    expect((await app.inject({ method: "POST", url: `/api/tables/${a}/waiter`, headers: { cookie: l.owner }, payload: { userId: l.staffId } })).statusCode).toBe(200);
    expect((await app.inject({ method: "POST", url: `/api/tables/${a}/waiter`, headers: { cookie: l.owner }, payload: { userId: null } })).statusCode).toBe(200);
    expect((await audits(a, "table.waiter")).map((x) => x.metadata)).toEqual([
      { waiterUserId: l.staffId, previousWaiterUserId: null },
      { waiterUserId: null, previousWaiterUserId: l.staffId },
    ]);
  });
});
