// Modo garçom: GET /api/orders/waiter junta os pratos prontos (os mesmos de ready-to-serve) e os chamados das mesas ainda não
// atendidos ("Chamar atendente" e "Pedir a conta"), com o garçom responsável e `mine`. As mesas de quem olha vêm primeiro.
// "Atendido" (rota do Salão) tira o chamado. Funcionário precisa da área Mesas.
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { resetLimits } from "../src/lib/slidingLimit";
import { login, makeApp, registerStore, resetDb } from "./helpers";

describe("Modo garçom — GET /api/orders/waiter", () => {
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
    const email = `g-${randomUUID().slice(0, 8)}@t.com`;
    const secret = randomUUID();
    const created = await app.inject({ method: "POST", url: "/api/users", headers: { cookie: cookie! }, payload: { email, password: secret } });
    const staff = (await login(app, email, secret)).cookie!;
    const staffId = json(created).user.id as string;
    const mk = async (label: string) => json(await app.inject({ method: "POST", url: "/api/tables", headers: { cookie: cookie! }, payload: { label } })).table as { id: string; qrToken: string };
    return { owner: cookie!, staff, staffId, store, t3: await mk("3"), t7: await mk("7"), t9: await mk("9") };
  }
  const board = (cookie?: string) => app.inject({ method: "GET", url: "/api/orders/waiter", headers: cookie ? { cookie } : {} });
  const qr = (slug: string, token: string, path: "call-waiter" | "ask-bill") => app.inject({ method: "POST", url: `/stores/${slug}/tables/${token}/${path}` });

  it("chamados em aberto com o garçom da mesa; as mesas do garçom primeiro; mesa inativa e outra loja ficam de fora", async () => {
    const l = await loja();
    await prisma.table.update({ where: { id: l.t7.id }, data: { waiterUserId: l.staffId } });
    expect((await qr(l.store.slug, l.t3.qrToken, "call-waiter")).statusCode).toBe(200);
    expect((await qr(l.store.slug, l.t7.qrToken, "ask-bill")).statusCode).toBe(200);
    // ordem de espera: a Mesa 3 chamou antes
    await prisma.table.update({ where: { id: l.t3.id }, data: { callWaiterAt: new Date(Date.now() - 5 * 60_000) } });
    await prisma.table.update({ where: { id: l.t9.id }, data: { callWaiterAt: new Date(), active: false } }); // desativada: não conta
    const outra = await registerStore(app);
    const outraMesa = json(await app.inject({ method: "POST", url: "/api/tables", headers: { cookie: outra.cookie! }, payload: { label: "1" } })).table.id as string;
    await prisma.table.update({ where: { id: outraMesa }, data: { callWaiterAt: new Date() } });

    const res = await board(l.staff);
    expect(res.statusCode).toBe(200);
    const body = json(res);
    expect(body.orders).toEqual([]);
    expect(body.calls).toHaveLength(2);
    expect(body.calls[0]).toMatchObject({ tableId: l.t7.id, tableLabel: "Mesa 7", kind: "ASK_BILL", mine: true });
    expect(body.calls[0].waiterName).toBeTruthy();
    expect(body.calls[1]).toMatchObject({ tableId: l.t3.id, tableLabel: "Mesa 3", kind: "CALL_WAITER", mine: false, waiterName: null });
    expect(typeof body.calls[1].since).toBe("string");
    // Para o dono nenhuma mesa é "dele": vale a ordem de espera.
    expect(json(await board(l.owner)).calls.map((c: { tableId: string }) => c.tableId)).toEqual([l.t3.id, l.t7.id]);
  });

  it("mesa que chamou e pediu a conta aparece duas vezes; 'Atendido' de um tipo tira só aquele", async () => {
    const l = await loja();
    await qr(l.store.slug, l.t3.qrToken, "call-waiter");
    await qr(l.store.slug, l.t3.qrToken, "ask-bill");
    expect(json(await board(l.staff)).calls.map((c: { kind: string }) => c.kind).sort()).toEqual(["ASK_BILL", "CALL_WAITER"]);
    const cleared = await app.inject({ method: "POST", url: `/api/tables/${l.t3.id}/alerts/clear`, headers: { cookie: l.staff }, payload: { kind: "CALL_WAITER" } });
    expect(cleared.statusCode).toBe(200);
    expect(json(await board(l.staff)).calls.map((c: { kind: string }) => c.kind)).toEqual(["ASK_BILL"]);
  });

  it("traz os pratos prontos como o aviso; sem sessão 401; funcionário sem a área Mesas 403", async () => {
    const l = await loja();
    const at = new Date(Date.now() - 60_000);
    const order = await prisma.order.create({
      data: {
        storeId: l.store.id, code: "W00001", type: "MESA", status: "PRONTO", tableId: l.t3.id, customerName: "Bia", customerPhone: "11987654321", totalCents: 4590,
        awaitingPayment: false, createdAt: at, updatedAt: at, items: { create: [{ productName: "Risoto", quantity: 2, unitPriceCents: 2000 }] },
      },
    });
    await prisma.orderStatusHistory.create({ data: { orderId: order.id, storeId: l.store.id, status: "PRONTO", createdAt: at } });
    const res = await board(l.staff);
    expect(json(res).orders).toMatchObject([{ id: order.id, tableLabel: "Mesa 3", serve: { to: "CONCLUIDO", label: "Entregue na mesa" } }]);
    for (const forbidden of ["11987654321", "totalCents", "unitPriceCents", "customerPhone"]) expect(res.body).not.toContain(forbidden);

    expect((await board()).statusCode).toBe(401);
    const changed = await app.inject({ method: "PUT", url: `/api/users/${l.staffId}/access`, headers: { cookie: l.owner }, payload: { staffFunction: "COZINHA", areas: ["PEDIDOS"] } });
    expect(changed.statusCode).toBe(200);
    expect((await board(l.staff)).statusCode).toBe(403);
  });
});
