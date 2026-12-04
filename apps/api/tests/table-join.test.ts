// JUNTAR MESAS (dia a dia): grupo com UMA conta; qualquer mesa do grupo mostra e recebe a conta de todas; ao receber, separa.
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { joinedSeats } from "@meucardapio/shared-types";
import { resetLimits } from "../src/lib/slidingLimit";
import { login, makeApp, registerStore, resetDb } from "./helpers";

describe("juntar mesas", () => {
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
    const store = json(response).store as { id: string };
    const owner = cookie!;
    const cat = json(await app.inject({ method: "POST", url: "/api/catalog/categories", headers: { cookie: owner }, payload: { name: "C" } })).category.id;
    const productId = json(await app.inject({ method: "POST", url: "/api/catalog/products", headers: { cookie: owner }, payload: { categoryId: cat, name: "Chopp", priceCents: 1000 } })).product.id as string;
    const email = `j-${Math.random().toString(36).slice(2, 8)}@t.com`;
    await app.inject({ method: "POST", url: "/api/users", headers: { cookie: owner }, payload: { email, password: "senha-forte-123" } });
    const staff = (await login(app, email, "senha-forte-123")).cookie!;
    const mesa = async (label: string) => json(await app.inject({ method: "POST", url: "/api/tables", headers: { cookie: owner }, payload: { label } })).table.id as string;
    const [a, b, c, d] = [await mesa("01"), await mesa("02"), await mesa("03"), await mesa("04")];
    return { owner, staff, store, productId, a, b, c, d };
  }
  type Loja = Awaited<ReturnType<typeof loja>>;
  const join = (l: Loja, id: string, tableIds: string[], cookie = l.staff) => app.inject({ method: "POST", url: `/api/tables/${id}/join`, headers: { cookie }, payload: { tableIds } });
  const order = (l: Loja, tableId: string, quantity: number) =>
    app.inject({ method: "POST", url: "/api/orders", headers: { cookie: l.staff }, payload: { type: "MESA", tableId, items: [{ productId: l.productId, quantity }] } });
  const rows = async (l: Loja) => json(await app.inject({ method: "GET", url: "/api/tables", headers: { cookie: l.owner } })).tables as { id: string; joinedToId: string | null; status: string; accountCents: number }[];

  it("lugares: cada emenda perde as 2 pontas (2 mesas de 4 = 6; 3 = 8)", () => {
    expect(joinedSeats([4, 4])).toBe(6);
    expect(joinedSeats([4, 4, 4])).toBe(8);
    expect(joinedSeats([4])).toBe(4);
    expect(joinedSeats([2, 2])).toBe(2); // nunca menos que a maior mesa
  });

  it("a equipe junta; a conta é uma só (pedidos das duas mesas); receber cobra tudo e separa", async () => {
    const l = await loja();
    expect((await order(l, l.a, 1)).statusCode).toBe(201);
    const joined = await join(l, l.a, [l.b]);
    expect(joined.statusCode).toBe(200);
    expect(json(joined).group).toEqual({ leaderId: l.a, tableIds: [l.a, l.b], label: "01 + 02" });
    expect((await order(l, l.b, 2)).statusCode).toBe(201); // pedido pela mesa juntada

    const list = await rows(l);
    expect(list.find((t) => t.id === l.b)).toMatchObject({ joinedToId: l.a, status: "OCCUPIED" });
    expect(list.find((t) => t.id === l.a)).toMatchObject({ joinedToId: null, status: "OCCUPIED" });

    // qualquer mesa do grupo mostra a MESMA conta
    for (const id of [l.a, l.b]) {
      const account = json(await app.inject({ method: "GET", url: `/api/tables/${id}/account`, headers: { cookie: l.staff } }));
      expect(account).toMatchObject({ table: { id: l.a, label: "01 + 02" }, totalCents: 3000 });
      expect(account.orders).toHaveLength(2);
    }

    // receber pela mesa juntada cobra o grupo inteiro, a nota fica na principal e as mesas se separam
    const received = await app.inject({ method: "POST", url: `/api/tables/${l.b}/receive`, headers: { cookie: l.staff }, payload: { paymentMethod: "PIX", expectedTotalCents: 3000 } });
    expect(received.statusCode).toBe(201);
    expect(json(received).receipt).toMatchObject({ totalCents: 3000 });
    expect(json(received).receipt.orderIds).toHaveLength(2);
    expect(await prisma.receipt.findFirstOrThrow({ where: { storeId: l.store.id } })).toMatchObject({ tableId: l.a });
    const after = await rows(l);
    expect(after.filter((t) => t.joinedToId !== null)).toEqual([]);
    expect(after.find((t) => t.id === l.b)).toMatchObject({ status: "FREE", accountCents: 0 });
  });

  it("aviso de uma mesa vale para o grupo; separar volta cada conta para a sua mesa", async () => {
    const l = await loja();
    await join(l, l.a, [l.b, l.c]);
    await order(l, l.c, 1);
    await prisma.table.update({ where: { id: l.b }, data: { askBillAt: new Date() } });
    const list = await rows(l);
    for (const id of [l.a, l.b, l.c]) expect(list.find((t) => t.id === id)?.status).toBe("ASK_BILL");
    expect(list.find((t) => t.id === l.d)?.status).toBe("FREE");

    expect((await app.inject({ method: "POST", url: `/api/tables/${l.c}/separate`, headers: { cookie: l.staff } })).statusCode).toBe(200);
    const after = await rows(l);
    expect(after.filter((t) => t.joinedToId !== null)).toEqual([]);
    expect(after.find((t) => t.id === l.c)).toMatchObject({ status: "OCCUPIED", accountCents: 1000 }); // o pedido continua na mesa onde foi feito
    expect(after.find((t) => t.id === l.a)?.status).toBe("FREE");
  });

  it("recusa: mesa já junta com outra (409), a própria mesa, mesa inativa, de outra loja ou inexistente", async () => {
    const l = await loja();
    expect((await join(l, l.a, [l.b])).statusCode).toBe(200);
    const taken = await join(l, l.c, [l.b]);
    expect(taken.statusCode).toBe(409);
    expect(json(taken).code).toBe("TABLE_ALREADY_JOINED");
    expect((await join(l, l.c, [l.a])).statusCode).toBe(409); // a principal de um grupo também já está junta
    expect(json(await join(l, l.b, [l.a])).code).toBe("TABLE_JOIN_INVALID"); // mesmo grupo
    await app.inject({ method: "PATCH", url: `/api/tables/${l.d}`, headers: { cookie: l.owner }, payload: { active: false } });
    expect(json(await join(l, l.c, [l.d])).code).toBe("TABLE_JOIN_INVALID");
    const other = await loja();
    expect((await join(l, l.c, [other.a])).statusCode).toBe(400);
    expect((await join(other, l.c, [other.a], other.staff)).statusCode).toBe(404); // mesa de outra loja não existe para esta
    expect((await join(l, l.c, [l.c])).statusCode).toBe(400);
    expect((await join(l, l.c, [])).statusCode).toBe(400);
  });

  it("juntar mais uma mesa a um grupo existente usa a mesma principal; desativar a principal desfaz o grupo", async () => {
    const l = await loja();
    await join(l, l.a, [l.b]);
    const more = await join(l, l.b, [l.c]); // tocou na juntada: entra no grupo da principal
    expect(json(more).group).toMatchObject({ leaderId: l.a, tableIds: [l.a, l.b, l.c], label: "01 + 02 + 03" });
    await app.inject({ method: "PATCH", url: `/api/tables/${l.a}`, headers: { cookie: l.owner }, payload: { active: false } });
    expect((await rows(l)).filter((t) => t.joinedToId !== null)).toEqual([]);
  });
});
