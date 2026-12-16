// Modo cozinha (Pedidos › Modo cozinha): GET /api/orders/kitchen traz ACEITOS e EM PREPARO com o que vai no tíquete (itens, opções,
// adicionais, observações, mesa) e nada que a cozinha não usa (telefone, endereço, valores, pagamento). Pedido novo = só a contagem.
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { resetLimits } from "../src/lib/slidingLimit";
import { login, makeApp, registerStore, resetDb } from "./helpers";

describe("modo cozinha — GET /api/orders/kitchen", () => {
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
    const store = json(response).store as { id: string; slug: string };
    const email = `k-${randomUUID().slice(0, 8)}@t.com`;
    const secret = randomUUID();
    await app.inject({ method: "POST", url: "/api/users", headers: { cookie: cookie! }, payload: { email, password: secret } });
    const staff = (await login(app, email, secret)).cookie!;
    const table = json(await app.inject({ method: "POST", url: "/api/tables", headers: { cookie: cookie! }, payload: { label: "12" } })).table as { id: string };
    return { owner: cookie!, staff, store, table };
  }

  type Status = "PENDENTE" | "CONFIRMADO" | "EM_PREPARO" | "PRONTO" | "CONCLUIDO";
  async function pedido(storeId: string, status: Status, extra: { minutesAgo: number; type?: "MESA" | "BALCAO" | "DELIVERY"; tableId?: string; awaitingPayment?: boolean }) {
    seq += 1;
    const at = new Date(Date.now() - extra.minutesAgo * 60_000);
    const order = await prisma.order.create({
      data: {
        storeId,
        code: `K${String(seq).padStart(5, "0")}`,
        type: extra.type ?? "BALCAO",
        status,
        tableId: extra.tableId ?? null,
        customerName: "Bia",
        customerPhone: "11987654321",
        address: extra.type === "DELIVERY" ? "Rua das Flores, 10" : null,
        notes: "Alergia a amendoim",
        totalCents: 4590,
        awaitingPayment: extra.awaitingPayment ?? false,
        createdAt: at,
        updatedAt: at,
        items: {
          create: [
            {
              productName: "Hambúrguer",
              quantity: 2,
              unitPriceCents: 2000,
              notes: "Sem cebola",
              additionals: { create: [{ name: "Bacon", priceCents: 300 }] },
              options: { create: [{ groupName: "Ponto", name: "Mal passado", priceCents: 0, quantity: 1 }] },
            },
          ],
        },
      },
    });
    await prisma.orderStatusHistory.create({ data: { orderId: order.id, storeId, status, createdAt: at } });
    return order.id;
  }
  const kitchen = (cookie?: string) => app.inject({ method: "GET", url: "/api/orders/kitchen", headers: cookie ? { cookie } : {} });

  it("aceitos e em preparo, o mais antigo no topo, com tudo do tíquete e sem contato nem valores; novo só conta", async () => {
    const l = await loja();
    const mesa = await pedido(l.store.id, "CONFIRMADO", { minutesAgo: 12, type: "MESA", tableId: l.table.id });
    const preparo = await pedido(l.store.id, "EM_PREPARO", { minutesAgo: 20, type: "DELIVERY" });
    await pedido(l.store.id, "PENDENTE", { minutesAgo: 2 });
    await pedido(l.store.id, "PENDENTE", { minutesAgo: 1 });
    await pedido(l.store.id, "PRONTO", { minutesAgo: 30 });
    await pedido(l.store.id, "CONCLUIDO", { minutesAgo: 40 });
    await pedido(l.store.id, "CONFIRMADO", { minutesAgo: 50, awaitingPayment: true }); // PIX ainda não pago: fora, como no quadro
    const outra = await registerStore(app);
    await pedido(json(outra.response).store.id, "CONFIRMADO", { minutesAgo: 5 }); // outra loja: nunca aparece

    const res = await kitchen(l.staff);
    expect(res.statusCode).toBe(200);
    const body = json(res);
    expect(body.waitingAccept).toBe(2);
    expect(body.capped).toBe(false);
    expect(body.orders.map((o: { id: string }) => o.id)).toEqual([preparo, mesa]);

    const [first, second] = body.orders;
    expect(first).toMatchObject({ status: "EM_PREPARO", type: "DELIVERY", tableLabel: null, notes: "Alergia a amendoim" });
    expect(first.allowedTransitions.find((t: { primary?: boolean }) => t.primary)).toMatchObject({ to: "PRONTO", label: "Pronto" });
    expect(second).toMatchObject({ status: "CONFIRMADO", type: "MESA", tableLabel: "Mesa 12", customerName: "Bia" });
    expect(second.allowedTransitions.find((t: { primary?: boolean }) => t.primary)).toMatchObject({ to: "EM_PREPARO", label: "Iniciar preparo" });
    expect(second.items).toEqual([{ id: expect.any(String), quantity: 2, name: "Hambúrguer", notes: "Sem cebola", extras: ["Bacon", "Ponto: Mal passado"] }]);

    // A cozinha não recebe contato, endereço, valores nem pagamento.
    const raw = res.body;
    for (const forbidden of ["11987654321", "Rua das Flores", "totalCents", "unitPriceCents", "priceCents", "payment", "customerPhone", "address"]) {
      expect(raw).not.toContain(forbidden);
    }
  });

  it("o botão da cozinha anda o pedido pela mesma rota do quadro; sem sessão 401", async () => {
    const l = await loja();
    const id = await pedido(l.store.id, "CONFIRMADO", { minutesAgo: 3 });
    expect((await kitchen()).statusCode).toBe(401);

    const moved = await app.inject({ method: "POST", url: `/api/orders/${id}/transition`, headers: { cookie: l.staff }, payload: { to: "EM_PREPARO" } });
    expect(moved.statusCode).toBe(200);
    expect(json(await kitchen(l.staff)).orders[0]).toMatchObject({ id, status: "EM_PREPARO" });

    await app.inject({ method: "POST", url: `/api/orders/${id}/transition`, headers: { cookie: l.staff }, payload: { to: "PRONTO" } });
    expect(json(await kitchen(l.owner)).orders).toEqual([]); // pronto sai da cozinha
  });

  // P4 (auditoria de exceções): cancelado enquanto a cozinha fazia não some calado; fica riscado por alguns minutos com o motivo.
  it("pedido cancelado que estava na cozinha aparece em `canceled` (motivo em código, sem o texto livre) por 10 minutos", async () => {
    const l = await loja();
    const cancel = (id: string, code: string, text?: string) =>
      app.inject({
        method: "POST",
        url: `/api/orders/${id}/cancel`,
        headers: { cookie: l.owner },
        payload: { reason: { code, ...(text ? { text } : {}), customerMessage: "Pedido cancelado pela loja." } },
      });
    const aceito = await pedido(l.store.id, "CONFIRMADO", { minutesAgo: 8, type: "MESA", tableId: l.table.id });
    const preparo = await pedido(l.store.id, "EM_PREPARO", { minutesAgo: 6 });
    const novo = await pedido(l.store.id, "PENDENTE", { minutesAgo: 2 }); // nunca chegou à cozinha
    const pronto = await pedido(l.store.id, "PRONTO", { minutesAgo: 4 }); // a cozinha já tinha terminado
    const antigo = await pedido(l.store.id, "EM_PREPARO", { minutesAgo: 30 });
    expect((await cancel(aceito, "OUTRO", "nota interna da loja")).statusCode).toBe(200);
    expect((await cancel(preparo, "ITEM_EM_FALTA")).statusCode).toBe(200);
    expect((await cancel(novo, "CLIENTE_DESISTIU")).statusCode).toBe(200);
    expect((await cancel(pronto, "CLIENTE_DESISTIU")).statusCode).toBe(200);
    expect((await cancel(antigo, "ITEM_EM_FALTA")).statusCode).toBe(200);
    // O cancelamento do "antigo" foi há 11 minutos: já saiu da tela.
    await prisma.orderStatusHistory.updateMany({ where: { orderId: antigo, status: "CANCELADO" }, data: { createdAt: new Date(Date.now() - 11 * 60_000) } });

    const res = await kitchen(l.staff);
    const body = json(res);
    expect(body.orders).toEqual([]);
    expect(body.canceled.map((o: { id: string }) => o.id)).toEqual([preparo, aceito]); // o mais recente primeiro
    expect(body.canceled[0]).toMatchObject({ wasStatus: "EM_PREPARO", reasonCode: "ITEM_EM_FALTA", tableLabel: null });
    expect(body.canceled[1]).toMatchObject({ wasStatus: "CONFIRMADO", reasonCode: "OUTRO", tableLabel: "Mesa 12", customerName: "Bia" });
    expect(body.canceled[1].items).toEqual([{ id: expect.any(String), quantity: 2, name: "Hambúrguer", notes: "Sem cebola", extras: ["Bacon", "Ponto: Mal passado"] }]);
    expect(Date.parse(body.canceled[0].canceledAt)).toBeGreaterThan(Date.now() - 60_000);
    // A nota interna do "Outro", o contato e os valores não vão para a cozinha.
    for (const forbidden of ["nota interna da loja", "11987654321", "totalCents", "customerPhone"]) expect(res.body).not.toContain(forbidden);

    // Outra loja não vê os cancelados desta.
    const outra = await registerStore(app);
    expect(json(await kitchen(outra.cookie!)).canceled).toEqual([]);
  });
});
