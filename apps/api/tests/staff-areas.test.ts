import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { STAFF_AREAS } from "@meucardapio/shared-types";
import { login, makeApp, registerStore, resetDb } from "./helpers";

// EQUIPE-FUNCOES: o funcionário só usa as áreas marcadas, o servidor bloqueia (não é só o menu) e o dono ajusta na hora.

const app = makeApp();
const json = (response: { body: string }) => JSON.parse(response.body) as Record<string, any>;

describe("funções e áreas da equipe", () => {
  beforeAll(async () => {
    await app.ready();
  });
  beforeEach(async () => {
    await resetDb();
  });

  it("contrato: toda rota que o funcionário alcança está classificada na tabela de áreas", () => {
    const unclassified = app.staffRouteRegistry.filter((route) => route.rule === undefined).map((route) => `${route.method} ${route.url}`);
    expect(unclassified).toEqual([]);
    expect(app.staffRouteRegistry.length).toBeGreaterThan(100);
  });

  async function setup() {
    const { cookie: owner } = await registerStore(app);
    if (!owner) throw new Error("cadastro falhou");
    const invite = (payload: Record<string, unknown>) => app.inject({ method: "POST", url: "/api/users", headers: { cookie: owner }, payload: { password: "provisoria1", ...payload } });
    return { owner, invite };
  }

  it("cadastro com nome e função: o garçom usa mesas e pedidos, e o servidor recusa o caixa", async () => {
    const { owner, invite } = await setup();
    const created = await invite({ email: "ana@t.com", displayName: "Ana", staffFunction: "GARCOM" });
    expect(created.statusCode).toBe(201);
    expect(json(created).user).toMatchObject({ displayName: "Ana", role: "STAFF", staffFunction: "GARCOM", staffAreas: ["PEDIDOS", "MESAS"] });

    const { cookie: ana } = await login(app, "ana@t.com", "provisoria1");
    expect((await app.inject({ method: "GET", url: "/auth/me", headers: { cookie: ana! } })).body).toContain('"areas":["PEDIDOS","MESAS"]');
    expect((await app.inject({ method: "GET", url: "/api/tables", headers: { cookie: ana! } })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/api/orders", headers: { cookie: ana! } })).statusCode).toBe(200);
    const blocked = await app.inject({ method: "GET", url: "/api/cashier/current", headers: { cookie: ana! } });
    expect(blocked.statusCode).toBe(403);
    expect(json(blocked).code).toBe("STAFF_AREA_FORBIDDEN");
    expect((await app.inject({ method: "GET", url: "/api/reports/summary", headers: { cookie: ana! } })).statusCode).toBe(403);
    expect((await app.inject({ method: "POST", url: "/api/catalog/categories", headers: { cookie: ana! }, payload: { name: "X" } })).statusCode).toBe(403);

    // O dono muda o acesso: vale na próxima requisição, sem novo login.
    const id = json(created).user.id as string;
    const changed = await app.inject({ method: "PUT", url: `/api/users/${id}/access`, headers: { cookie: owner }, payload: { staffFunction: "CAIXA", areas: ["CAIXA", "PEDIDOS"] } });
    expect(changed.statusCode).toBe(200);
    expect(json(changed).user).toMatchObject({ staffFunction: "CAIXA", staffAreas: ["PEDIDOS", "CAIXA"] });
    expect((await app.inject({ method: "GET", url: "/api/cashier/current", headers: { cookie: ana! } })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/api/tables", headers: { cookie: ana! } })).statusCode).toBe(403);

    const audit = await prisma.auditLog.findFirst({ where: { action: "user.access_changed", targetId: id } });
    expect(audit?.metadata).toMatchObject({ to: { staffFunction: "CAIXA", areas: ["PEDIDOS", "CAIXA"] } });
  });

  it("sem função no cadastro = Gerente com todas as áreas (como antes); o dono não tem área e ignora o portão", async () => {
    const { owner, invite } = await setup();
    const created = await invite({ email: "bia@t.com" });
    expect(json(created).user).toMatchObject({ staffFunction: "GERENTE", staffAreas: [...STAFF_AREAS] });
    expect((await app.inject({ method: "GET", url: "/api/cashier/current", headers: { cookie: owner } })).statusCode).toBe(200);
    const ownerId = (await prisma.user.findFirstOrThrow({ where: { role: "OWNER" } })).id;
    expect((await app.inject({ method: "PUT", url: `/api/users/${ownerId}/access`, headers: { cookie: owner }, payload: { staffFunction: "GARCOM", areas: ["MESAS"] } })).statusCode).toBe(400);
  });

  it("acesso inválido: sem área, área desconhecida e funcionário de outra loja", async () => {
    const { owner, invite } = await setup();
    const id = json(await invite({ email: "caio@t.com", staffFunction: "COZINHA" })).user.id as string;
    const put = (payload: unknown, target = id) => app.inject({ method: "PUT", url: `/api/users/${target}/access`, headers: { cookie: owner }, payload });
    expect((await put({ staffFunction: "COZINHA", areas: [] })).statusCode).toBe(400);
    expect((await put({ staffFunction: "COZINHA", areas: ["ADMIN"] })).statusCode).toBe(400);
    expect((await put({ staffFunction: "PADEIRO", areas: ["PEDIDOS"] })).statusCode).toBe(400);
    expect((await put({ staffFunction: "COZINHA", areas: ["PEDIDOS"] }, "nao-existe")).statusCode).toBe(404);

    // O funcionário não muda o próprio acesso (rota do dono).
    const { cookie: caio } = await login(app, "caio@t.com", "provisoria1");
    expect((await app.inject({ method: "PUT", url: `/api/users/${id}/access`, headers: { cookie: caio! }, payload: { staffFunction: "GERENTE", areas: [...STAFF_AREAS] } })).statusCode).toBe(403);
  });
});

describe("funcionário sem função (criado ou rebaixado fora da tela Equipe)", () => {
  it("mantém o acesso de antes das funções: todas as áreas", async () => {
    await resetDb();
    const { cookie: owner, credentials } = await registerStore(app);
    await app.inject({ method: "GET", url: "/auth/me", headers: { cookie: owner! } });
    await prisma.user.updateMany({ where: { email: credentials.email }, data: { role: "STAFF" } });
    const { cookie } = await login(app, credentials.email, credentials.password);
    const me = JSON.parse((await app.inject({ method: "GET", url: "/auth/me", headers: { cookie: cookie! } })).body);
    expect(me.user.areas).toEqual([...STAFF_AREAS]);
    expect((await app.inject({ method: "GET", url: "/api/cashier/current", headers: { cookie: cookie! } })).statusCode).toBe(200);
  });
});

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});
