// SALÃO 3D: o CLIENTE pede reserva pelo link da loja (REQUESTED) e a equipe confirma (BOOKED, com mesa) ou recusa.
// O dono liga/desliga; o cliente acompanha pelo código (só o hash fica no banco) e nunca vê dado pessoal na consulta.
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { resetLimits } from "../src/lib/slidingLimit";
import { hashToken } from "../src/lib/tokenHash";
import { login, makeApp, registerStore, resetDb } from "./helpers";

describe("salão 3D — reserva pedida pelo cliente", () => {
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
  const inHours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();

  async function loja() {
    const { cookie, response } = await registerStore(app);
    const store = json(response).store as { id: string; slug: string };
    const owner = cookie!;
    const email = `r-${randomUUID().slice(0, 8)}@t.com`;
    const secret = randomUUID();
    await app.inject({ method: "POST", url: "/api/users", headers: { cookie: owner }, payload: { email, password: secret } });
    const staff = (await login(app, email, secret)).cookie!;
    const table = json(await app.inject({ method: "POST", url: "/api/tables", headers: { cookie: owner }, payload: { label: "12" } })).table as { id: string };
    return { owner, staff, store, table };
  }
  type Loja = Awaited<ReturnType<typeof loja>>;
  const turn = (l: Loja, cookie: string, online: boolean) => app.inject({ method: "POST", url: "/api/reservations/settings", headers: { cookie }, payload: { online } });
  const request = (slug: string, payload: Record<string, unknown>, ip = "203.0.113.10") =>
    app.inject({ method: "POST", url: `/stores/${slug}/reservations`, remoteAddress: ip, payload });
  const lookup = (slug: string, token: unknown) => app.inject({ method: "POST", url: `/stores/${slug}/reservations/lookup`, payload: { token } });
  const valid = () => ({ customerName: "Bia", customerPhone: "11987654321", partySize: 4, startsAt: inHours(26), notes: "Aniversário" });

  it("BUG-028/029: o painel diz qual campo está errado e não aceita reserva no passado (nem ao remarcar)", async () => {
    const l = await loja();
    const book = (extra: Record<string, unknown>) =>
      app.inject({ method: "POST", url: "/api/reservations", headers: { cookie: l.staff }, payload: { customerName: "Caio", partySize: 2, startsAt: inHours(5), ...extra } });
    const phone = await book({ customerPhone: "123" });
    expect([phone.statusCode, json(phone).code]).toEqual([400, "VALIDATION_ERROR"]);
    expect(json(phone).error).toMatch(/telefone|DDD/i);
    expect(json(await book({ partySize: 0 })).error).toBe("Informe de 1 a 100 pessoas.");
    const past = await book({ startsAt: inHours(-24) });
    expect([past.statusCode, json(past).code]).toEqual([400, "RESERVATION_IN_PAST"]);
    expect(await prisma.reservation.count()).toBe(0);

    expect((await book({ startsAt: inHours(-0.1) })).statusCode).toBe(201); // quem acabou de chegar
    const { id } = json(await book({})).reservation as { id: string };
    const patch = (payload: Record<string, unknown>) => app.inject({ method: "PATCH", url: `/api/reservations/${id}`, headers: { cookie: l.staff }, payload });
    expect(json(await patch({ startsAt: inHours(-24) })).code).toBe("RESERVATION_IN_PAST");
    const old = new Date(Date.now() - 3 * 3600_000);
    await prisma.reservation.update({ where: { id }, data: { startsAt: old } });
    expect((await patch({ status: "CANCELED" })).statusCode).toBe(200); // reserva antiga continua podendo ser cancelada
  });

  it("desligado por padrão; só o dono liga; o cardápio público passa a dizer que aceita reserva", async () => {
    const l = await loja();
    const off = await request(l.store.slug, valid());
    expect(off.statusCode).toBe(409);
    expect(json(off).code).toBe("RESERVATIONS_OFFLINE");
    expect(json(await app.inject({ method: "GET", url: `/stores/${l.store.slug}/menu` })).store.reservations).toBe(false);

    expect((await turn(l, l.staff, true)).statusCode).toBe(403);
    expect((await turn(l, l.owner, true)).statusCode).toBe(200);
    expect(json(await app.inject({ method: "GET", url: "/api/reservations", headers: { cookie: l.staff } })).settings).toEqual({ online: true });
    expect(json(await app.inject({ method: "GET", url: `/stores/${l.store.slug}/menu` })).store.reservations).toBe(true);
  });

  it("pedido → aguardando; a equipe confirma com mesa; o cliente acompanha sem ver dado pessoal", async () => {
    const l = await loja();
    await turn(l, l.owner, true);
    const created = await request(l.store.slug, valid());
    expect(created.statusCode).toBe(201);
    const { token, status } = json(created) as { token: string; status: string };
    expect(status).toBe("REQUESTED");
    expect(token).toMatch(/^mcr_/);

    const row = await prisma.reservation.findFirstOrThrow({ where: { storeId: l.store.id } });
    expect(row).toMatchObject({ status: "REQUESTED", tableId: null, createdByUserId: null, customerPhone: "11987654321", publicTokenHash: hashToken(token) });
    expect(JSON.stringify(row)).not.toContain(token); // o código em claro nunca vai ao banco

    const list = json(await app.inject({ method: "GET", url: "/api/reservations", headers: { cookie: l.staff } })).reservations as { id: string; status: string; customerName: string }[];
    expect(list).toEqual([expect.objectContaining({ id: row.id, status: "REQUESTED", customerName: "Bia" })]);

    const waiting = json(await lookup(l.store.slug, token));
    expect(waiting).toEqual({ status: "REQUESTED", startsAt: row.startsAt.toISOString(), partySize: 4, tableLabel: null });

    const confirm = await app.inject({ method: "PATCH", url: `/api/reservations/${row.id}`, headers: { cookie: l.staff }, payload: { status: "BOOKED", tableId: l.table.id } });
    expect(confirm.statusCode).toBe(200);
    const booked = json(await lookup(l.store.slug, token));
    expect(booked).toMatchObject({ status: "BOOKED", tableLabel: "12" });
    expect(JSON.stringify(booked)).not.toMatch(/Bia|98765/);

    const audit = await prisma.auditLog.findFirstOrThrow({ where: { storeId: l.store.id, action: "reservation.request" } });
    expect(JSON.stringify(audit.metadata)).not.toMatch(/Bia|98765/);
  });

  it("recusa dados ruins: horário passado ou longe demais, sem telefone, grupo grande; a equipe não devolve para 'aguardando'", async () => {
    const l = await loja();
    await turn(l, l.owner, true);
    const past = await request(l.store.slug, { ...valid(), startsAt: inHours(-1) });
    expect(json(past).code).toBe("RESERVATION_TIME_INVALID");
    expect((await request(l.store.slug, { ...valid(), startsAt: inHours(24 * 61) }, "203.0.113.11")).statusCode).toBe(400);
    const { customerPhone: _phone, ...noPhone } = valid();
    expect((await request(l.store.slug, noPhone, "203.0.113.12")).statusCode).toBe(400);
    expect((await request(l.store.slug, { ...valid(), partySize: 21 }, "203.0.113.13")).statusCode).toBe(400);

    const booked = json(await app.inject({ method: "POST", url: "/api/reservations", headers: { cookie: l.staff }, payload: { customerName: "Caio", partySize: 2, startsAt: inHours(5) } })).reservation.id;
    expect((await app.inject({ method: "PATCH", url: `/api/reservations/${booked}`, headers: { cookie: l.staff }, payload: { status: "REQUESTED" } })).statusCode).toBe(400);
  });

  it("código errado, de outra loja ou fora do formato = 404; limite por origem", async () => {
    const l = await loja();
    const other = await loja();
    await turn(l, l.owner, true);
    const token = json(await request(l.store.slug, valid())).token as string;
    expect((await lookup(other.store.slug, token)).statusCode).toBe(404);
    expect((await lookup(l.store.slug, "mcr_" + "x".repeat(43))).statusCode).toBe(404);
    expect((await lookup(l.store.slug, 123)).statusCode).toBe(404);

    expect((await request(l.store.slug, valid())).statusCode).toBe(201); // 2º da mesma origem no minuto
    expect((await request(l.store.slug, valid())).statusCode).toBe(429);
  });
});
