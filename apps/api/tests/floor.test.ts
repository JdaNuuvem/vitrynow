// SALÃO 3D: planta (posição/formato/lugares/setor das mesas + elementos do salão), status calculado na API e avisos do QR guardados.
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { RESERVATION_HOLD_MAX_LATE_MIN, RESERVATION_SOON_BEFORE_MIN, emptyTableKitchen, reservationHoldsTable, tableKitchenStage, tableStatusOf } from "@meucardapio/shared-types";
import { resetLimits } from "../src/lib/slidingLimit";
import { makeApp, registerStore, resetDb } from "./helpers";

describe("salão 3D — regra pura do status", () => {
  it("ordem de urgência: inativa > pediu a conta > chamou garçom > aguardando > ocupada > livre", () => {
    const base = { active: true, pendingOrders: 0, accountOrders: 0, callWaiterAt: null, askBillAt: null };
    expect(tableStatusOf(base)).toBe("FREE");
    expect(tableStatusOf({ ...base, accountOrders: 2 })).toBe("OCCUPIED");
    expect(tableStatusOf({ ...base, accountOrders: 2, pendingOrders: 1 })).toBe("WAITING");
    expect(tableStatusOf({ ...base, accountOrders: 2, callWaiterAt: new Date() })).toBe("CALL_WAITER");
    expect(tableStatusOf({ ...base, callWaiterAt: new Date(), askBillAt: new Date() })).toBe("ASK_BILL");
    expect(tableStatusOf({ ...base, active: false, askBillAt: new Date() })).toBe("INACTIVE");
  });

  it("reserva prende a mesa de 30 min antes do horário e NÃO expira sozinha (só a trava de 6 h); só BOOKED com mesa", () => {
    const now = Date.parse("2026-12-16T22:00:00.000Z");
    const at = (min: number) => new Date(now + min * 60_000);
    const booked = (min: number) => ({ status: "BOOKED", tableId: "t1", startsAt: at(min) });
    expect(reservationHoldsTable(booked(RESERVATION_SOON_BEFORE_MIN + 1), now)).toBe(false); // ainda longe
    expect(reservationHoldsTable(booked(RESERVATION_SOON_BEFORE_MIN), now)).toBe(true); // 30 min antes
    expect(reservationHoldsTable(booked(0), now)).toBe(true);
    expect(reservationHoldsTable(booked(-16), now)).toBe(true); // antes sumia 15 min depois; agora fica
    expect(reservationHoldsTable(booked(-3 * 60), now)).toBe(true); // 3 h de atraso: o gerente ainda não marcou
    expect(reservationHoldsTable(booked(-RESERVATION_HOLD_MAX_LATE_MIN), now)).toBe(true);
    expect(reservationHoldsTable(booked(-RESERVATION_HOLD_MAX_LATE_MIN - 1), now)).toBe(false); // esquecida: trava de segurança
    for (const status of ["SEATED", "NO_SHOW", "CANCELED"]) expect(reservationHoldsTable({ ...booked(0), status }, now)).toBe(false);
    expect(reservationHoldsTable({ ...booked(0), tableId: null }, now)).toBe(false); // sem mesa não prende nenhuma
    expect(reservationHoldsTable({ ...booked(0), startsAt: at(0).toISOString() }, now)).toBe(true); // aceita ISO
  });
  it("etapa da cozinha na mesa: a mais adiantada com pedido (pronto > em preparo > na cozinha); sem pedido = nenhuma", () => {
    expect(tableKitchenStage(null)).toBeNull();
    expect(tableKitchenStage(emptyTableKitchen())).toBeNull();
    expect(tableKitchenStage({ ...emptyTableKitchen(), CONFIRMADO: 2 })).toBe("CONFIRMADO");
    expect(tableKitchenStage({ CONFIRMADO: 2, EM_PREPARO: 1, PRONTO: 0 })).toBe("EM_PREPARO");
    expect(tableKitchenStage({ CONFIRMADO: 1, EM_PREPARO: 1, PRONTO: 1 })).toBe("PRONTO");
  });
});

describe("salão 3D — integração", () => {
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

  async function loja(opts: { plan?: "BASICO" } = {}) {
    const { cookie, response } = await registerStore(app, opts);
    const store = json(response).store as { id: string; slug: string };
    const owner = cookie!;
    const cat = json(await app.inject({ method: "POST", url: "/api/catalog/categories", headers: { cookie: owner }, payload: { name: "C" } })).category.id;
    const productId = json(await app.inject({ method: "POST", url: "/api/catalog/products", headers: { cookie: owner }, payload: { categoryId: cat, name: "Pizza", priceCents: 4000 } })).product.id as string;
    return { owner, store, productId };
  }
  type Loja = Awaited<ReturnType<typeof loja>>;
  const mesa = async (l: Loja, label: string) => json(await app.inject({ method: "POST", url: "/api/tables", headers: { cookie: l.owner }, payload: { label } })).table as { id: string; qrToken: string };
  const lista = async (l: Loja) => json(await app.inject({ method: "GET", url: "/api/tables", headers: { cookie: l.owner } })).tables as {
    id: string; label: string; status: string; openedAt: string | null; callWaiterAt: string | null; askBillAt: string | null; layout: { posX: number; posZ: number; rotation: number; shape: string; seats: number; area: string | null };
  }[];

  it("mesa nova nasce na grade; PATCH muda a planta; PUT /api/floor salva mesas + elementos de uma vez", async () => {
    const l = await loja();
    const a = await mesa(l, "01");
    const b = await mesa(l, "02");
    let tables = await lista(l);
    expect(tables.find((t) => t.id === a.id)!.layout).toEqual({ posX: 0, posZ: 0, rotation: 0, shape: "SQUARE", seats: 4, area: null, floor: 1 });
    expect(tables.find((t) => t.id === b.id)!.layout.posX).toBe(2.5);

    const patch = await app.inject({ method: "PATCH", url: `/api/tables/${a.id}`, headers: { cookie: l.owner }, payload: { shape: "ROUND", seats: 2, area: "Varanda" } });
    expect(patch.statusCode).toBe(200);
    expect(json(patch).table.layout).toMatchObject({ shape: "ROUND", seats: 2, area: "Varanda" });

    const put = await app.inject({
      method: "PUT",
      url: "/api/floor",
      headers: { cookie: l.owner },
      payload: {
        tables: [{ id: a.id, posX: 3, posZ: -1.5, rotation: 45 }, { id: b.id, posX: 6, posZ: 2, rotation: 90, shape: "RECT", seats: 6 }],
        elements: [
          { kind: "WALL", posX: 0, posZ: -4, width: 12, depth: 0.15, rotation: 0 },
          { kind: "COUNTER", posX: 4, posZ: 5, width: 4, depth: 0.8, rotation: 0, area: "Bar" },
        ],
      },
    });
    expect(put.statusCode).toBe(200);
    tables = await lista(l);
    expect(tables.find((t) => t.id === a.id)!.layout).toMatchObject({ posX: 3, posZ: -1.5, rotation: 45, shape: "ROUND" });
    expect(tables.find((t) => t.id === b.id)!.layout).toMatchObject({ shape: "RECT", seats: 6 });
    const floor = json(await app.inject({ method: "GET", url: "/api/floor", headers: { cookie: l.owner } }));
    expect(floor.elements).toHaveLength(2);
    expect(floor.elements[0]).not.toHaveProperty("storeId");

    // salvar de novo SUBSTITUI os elementos
    await app.inject({ method: "PUT", url: "/api/floor", headers: { cookie: l.owner }, payload: { tables: [], elements: [] } });
    expect(json(await app.inject({ method: "GET", url: "/api/floor", headers: { cookie: l.owner } })).elements).toHaveLength(0);
  });

  it("formato do salão: começa retangular, o dono troca para quadrado/U ao salvar; valor inválido = 400; sem campo mantém", async () => {
    const l = await loja();
    const get = async () => json(await app.inject({ method: "GET", url: "/api/floor", headers: { cookie: l.owner } }));
    expect((await get()).roomShape).toBe("RECT");
    const put = (payload: object) => app.inject({ method: "PUT", url: "/api/floor", headers: { cookie: l.owner }, payload });
    expect((await put({ tables: [], elements: [], roomShape: "U" })).statusCode).toBe(200);
    expect((await get()).roomShape).toBe("U");
    expect((await put({ tables: [], elements: [] })).statusCode).toBe(200);
    expect((await get()).roomShape).toBe("U");
    expect((await put({ tables: [], elements: [], roomShape: "SQUARE" })).statusCode).toBe(200);
    expect((await get()).roomShape).toBe("SQUARE");
    expect((await put({ tables: [], elements: [], roomShape: "OVAL" })).statusCode).toBe(400);
  });

  it("tamanho do salão: começa automático; o dono põe em metros (com limites) e volta a automático; sem campo mantém", async () => {
    const l = await loja();
    const get = async () => json(await app.inject({ method: "GET", url: "/api/floor", headers: { cookie: l.owner } }));
    const put = (payload: object) => app.inject({ method: "PUT", url: "/api/floor", headers: { cookie: l.owner }, payload: { tables: [], elements: [], ...payload } });
    expect(await get()).toMatchObject({ roomSize: null, floorCount: 1 });
    expect((await put({ roomSize: { width: 18, depth: 9.5 } })).statusCode).toBe(200);
    expect((await get()).roomSize).toEqual({ width: 18, depth: 9.5 });
    expect((await put({})).statusCode).toBe(200);
    expect((await get()).roomSize).toEqual({ width: 18, depth: 9.5 }); // sem campo: mantém
    for (const roomSize of [{ width: 3, depth: 10 }, { width: 10, depth: 101 }, { width: 10 }]) expect((await put({ roomSize })).statusCode).toBe(400);
    expect((await put({ roomSize: null })).statusCode).toBe(200);
    expect((await get()).roomSize).toBeNull(); // automático de novo
  });

  it("andares: mesa e elemento no andar de cima só com 2 andares; voltar a 1 andar com algo em cima = recusado e nada muda", async () => {
    const l = await loja();
    const a = await mesa(l, "01");
    const get = async () => json(await app.inject({ method: "GET", url: "/api/floor", headers: { cookie: l.owner } }));
    const put = (payload: object) => app.inject({ method: "PUT", url: "/api/floor", headers: { cookie: l.owner }, payload: { tables: [], elements: [], ...payload } });
    const plant = { kind: "PLANT", posX: 1, posZ: 1, width: 0.8, depth: 0.8, rotation: 0 };

    // um andar só: nada pode ir para o andar de cima (nem mesa nem elemento)
    const upTable = await put({ tables: [{ id: a.id, posX: 0, posZ: 0, floor: 2 }] });
    expect(upTable.statusCode).toBe(409);
    expect(json(upTable).code).toBe("FLOOR_UPSTAIRS_IN_USE");
    expect((await lista(l))[0].layout).toMatchObject({ floor: 1 }); // transação desfeita
    expect((await put({ elements: [{ ...plant, floor: 2 }] })).statusCode).toBe(409);
    expect((await put({ floorCount: 1, elements: [{ ...plant, floor: 2 }] })).statusCode).toBe(400);

    // dois andares: mesa e planta sobem
    expect((await put({ floorCount: 2, tables: [{ id: a.id, posX: 0, posZ: 0, floor: 2 }], elements: [{ ...plant, floor: 2 }] })).statusCode).toBe(200);
    expect((await lista(l))[0].layout).toMatchObject({ floor: 2 });
    expect(await get()).toMatchObject({ floorCount: 2, elements: [{ kind: "PLANT", floor: 2 }] });

    // voltar a um andar com a mesa lá em cima (mesmo sem mandar a mesa): recusado, continua com 2
    const back = await put({ floorCount: 1 });
    expect(back.statusCode).toBe(409);
    expect((await get()).floorCount).toBe(2);
    expect((await put({ floorCount: 3 })).statusCode).toBe(400);

    // escada: elemento como os outros (fica no andar de onde sobe)
    const stairs = { kind: "STAIRS", posX: -3, posZ: 0, width: 1.2, depth: 3.6, rotation: 90, floor: 1 };
    expect((await put({ floorCount: 2, tables: [{ id: a.id, posX: 0, posZ: 0, floor: 2 }], elements: [{ ...plant, floor: 2 }, stairs] })).statusCode).toBe(200);
    expect((await get()).elements).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "STAIRS", width: 1.2, depth: 3.6, rotation: 90, floor: 1 })]));

    // desce a mesa e o elemento: aí volta a um andar
    expect((await put({ floorCount: 1, tables: [{ id: a.id, posX: 0, posZ: 0, floor: 1 }], elements: [plant] })).statusCode).toBe(200);
    expect(await get()).toMatchObject({ floorCount: 1, elements: [{ floor: 1 }] });
  });

  it("validação e isolamento: rotação/lugares fora do limite = 400; mesa de outra loja = 404; BASICO não tem o salão (402)", async () => {
    const l = await loja();
    const t = await mesa(l, "01");
    expect((await app.inject({ method: "PATCH", url: `/api/tables/${t.id}`, headers: { cookie: l.owner }, payload: { rotation: 400 } })).statusCode).toBe(400);
    expect((await app.inject({ method: "PATCH", url: `/api/tables/${t.id}`, headers: { cookie: l.owner }, payload: { seats: 0 } })).statusCode).toBe(400);

    const outra = await loja();
    const res = await app.inject({ method: "PUT", url: "/api/floor", headers: { cookie: outra.owner }, payload: { tables: [{ id: t.id, posX: 1 }], elements: [] } });
    expect(res.statusCode).toBe(404);
    expect((await lista(l))[0].layout.posX).toBe(0);

    const basico = await loja({ plan: "BASICO" });
    expect((await app.inject({ method: "GET", url: "/api/floor", headers: { cookie: basico.owner } })).statusCode).toBe(402);
  });

  it("status vem da API; aviso do QR fica guardado até ser atendido; receber a mesa limpa os avisos", async () => {
    const l = await loja();
    await app.inject({ method: "POST", url: "/api/store/qr-settings", headers: { cookie: l.owner }, payload: { qrOrderingEnabled: true, qrOrdersNeedApproval: false, confirmNoApproval: true } });
    const t = await mesa(l, "07");
    expect((await lista(l))[0].status).toBe("FREE");

    const order = await app.inject({ method: "POST", url: `/stores/${l.store.slug}/tables/${t.qrToken}/orders`, payload: { items: [{ productId: l.productId, quantity: 1 }] } });
    expect(order.statusCode).toBe(201);
    let row = (await lista(l))[0];
    expect(row.status).toBe("OCCUPIED");
    expect(row.openedAt).not.toBeNull();

    await app.inject({ method: "POST", url: `/stores/${l.store.slug}/tables/${t.qrToken}/call-waiter` });
    row = (await lista(l))[0];
    expect(row.status).toBe("CALL_WAITER");
    const firstCall = row.callWaiterAt;
    expect(firstCall).not.toBeNull();

    await app.inject({ method: "POST", url: `/stores/${l.store.slug}/tables/${t.qrToken}/ask-bill` });
    expect((await lista(l))[0].status).toBe("ASK_BILL");

    const clear = await app.inject({ method: "POST", url: `/api/tables/${t.id}/alerts/clear`, headers: { cookie: l.owner }, payload: { kind: "CALL_WAITER" } });
    expect(clear.statusCode).toBe(200);
    row = (await lista(l))[0];
    expect(row.callWaiterAt).toBeNull();
    expect(row.status).toBe("ASK_BILL");

    const receive = await app.inject({ method: "POST", url: `/api/tables/${t.id}/receive`, headers: { cookie: l.owner }, payload: { paymentMethod: "PIX" } });
    expect(receive.statusCode).toBe(201);
    row = (await lista(l))[0];
    expect(row.askBillAt).toBeNull();
    expect(row.status).toBe("FREE");
  });

  it("pedido do QR aguardando aprovação já conta o tempo da mesa (a partir do pedido)", async () => {
    const l = await loja();
    await app.inject({ method: "POST", url: "/api/store/qr-settings", headers: { cookie: l.owner }, payload: { qrOrderingEnabled: true, qrOrdersNeedApproval: true } });
    const t = await mesa(l, "08");
    expect((await lista(l))[0].openedAt).toBeNull();

    const order = await app.inject({ method: "POST", url: `/stores/${l.store.slug}/tables/${t.qrToken}/orders`, payload: { items: [{ productId: l.productId, quantity: 1 }] } });
    expect(order.statusCode).toBe(201);
    const pending = await prisma.order.findFirstOrThrow({ where: { tableId: t.id } });
    expect(pending.status).toBe("PENDENTE");
    expect((await lista(l))[0].openedAt).toBe(pending.createdAt.toISOString());
  });
});
