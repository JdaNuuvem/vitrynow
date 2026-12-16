// Aviso ao garçom: GET /api/orders/ready-to-serve lista os pedidos de MESA prontos e ainda não entregues, com a mesa, os itens e o
// garçom responsável; as mesas de quem está olhando vêm primeiro. Sem telefone, valores nem pagamento. "Entregue na mesa" tira da lista.
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { resetLimits } from "../src/lib/slidingLimit";
import { login, makeApp, registerStore, resetDb } from "./helpers";

describe("aviso ao garçom — GET /api/orders/ready-to-serve", () => {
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
  let seq = 0;

  async function loja() {
    const { cookie, response } = await registerStore(app);
    const store = json(response).store as { id: string };
    const email = `g-${randomUUID().slice(0, 8)}@t.com`;
    const secret = randomUUID();
    await app.inject({ method: "POST", url: "/api/users", headers: { cookie: cookie! }, payload: { email, password: secret } });
    const staff = (await login(app, email, secret)).cookie!;
    const staffId = (await prisma.user.findFirstOrThrow({ where: { email }, select: { id: true } })).id;
    const mk = async (label: string) => json(await app.inject({ method: "POST", url: "/api/tables", headers: { cookie: cookie! }, payload: { label } })).table.id as string;
    return { owner: cookie!, staff, staffId, store, t3: await mk("3"), t7: await mk("7") };
  }

  type Status = "CONFIRMADO" | "EM_PREPARO" | "PRONTO" | "CONCLUIDO";
  async function pedido(storeId: string, status: Status, minutesAgo: number, tableId: string | null, type: "MESA" | "BALCAO" = "MESA") {
    seq += 1;
    const at = new Date(Date.now() - minutesAgo * 60_000);
    const order = await prisma.order.create({
      data: {
        storeId, code: `G${String(seq).padStart(5, "0")}`, type, status, tableId, customerName: "Bia", customerPhone: "11987654321", totalCents: 4590,
        awaitingPayment: false, createdAt: at, updatedAt: at,
        items: { create: [{ productName: "Risoto", quantity: 2, unitPriceCents: 2000 }] },
      },
    });
    await prisma.orderStatusHistory.create({ data: { orderId: order.id, storeId, status, createdAt: at } });
    return order.id;
  }
  const ready = (cookie?: string) => app.inject({ method: "GET", url: "/api/orders/ready-to-serve", headers: cookie ? { cookie } : {} });

  it("só pratos de mesa prontos; as mesas do garçom primeiro; sem contato nem valores", async () => {
    const l = await loja();
    await prisma.table.update({ where: { id: l.t7 }, data: { waiterUserId: l.staffId } });
    const outraMesa = await pedido(l.store.id, "PRONTO", 9, l.t3);
    const minhaMesa = await pedido(l.store.id, "PRONTO", 2, l.t7);
    await pedido(l.store.id, "EM_PREPARO", 5, l.t3); // ainda na cozinha
    await pedido(l.store.id, "CONCLUIDO", 5, l.t3); // já entregue
    await pedido(l.store.id, "PRONTO", 5, null, "BALCAO"); // retirada: não é do garçom
    const outra = await registerStore(app);
    const outraLoja = json(outra.response).store.id as string;
    const mesaOutra = json(await app.inject({ method: "POST", url: "/api/tables", headers: { cookie: outra.cookie! }, payload: { label: "1" } })).table.id as string;
    await pedido(outraLoja, "PRONTO", 1, mesaOutra); // outra loja: nunca aparece

    const res = await ready(l.staff);
    expect(res.statusCode).toBe(200);
    const body = json(res);
    expect(body.orders.map((o: { id: string }) => o.id)).toEqual([minhaMesa, outraMesa]);
    expect(body.orders[0]).toMatchObject({ tableId: l.t7, tableLabel: "Mesa 7", mine: true, customerName: "Bia", items: [{ quantity: 2, name: "Risoto" }], serve: { to: "CONCLUIDO", label: "Entregue na mesa" } });
    expect(body.orders[0].waiterName).toBeTruthy();
    expect(body.orders[1]).toMatchObject({ tableLabel: "Mesa 3", mine: false, waiterName: null });
    // Para o dono, nenhuma mesa é "dele": só a ordem de espera vale.
    expect(json(await ready(l.owner)).orders.map((o: { id: string }) => o.id)).toEqual([outraMesa, minhaMesa]);
    for (const forbidden of ["11987654321", "totalCents", "unitPriceCents", "payment", "customerPhone"]) expect(res.body).not.toContain(forbidden);
  });

  it("'Entregue na mesa' pela rota do quadro tira o prato do aviso; sem sessão 401", async () => {
    const l = await loja();
    const id = await pedido(l.store.id, "PRONTO", 1, l.t3);
    expect((await ready()).statusCode).toBe(401);
    const served = await app.inject({ method: "POST", url: `/api/orders/${id}/transition`, headers: { cookie: l.staff }, payload: { to: "CONCLUIDO" } });
    expect(served.statusCode).toBe(200);
    expect(json(await ready(l.staff)).orders).toEqual([]);
  });
});
