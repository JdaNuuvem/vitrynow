import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@meucardapio/db";
import { sendMfaCodeEmail } from "../src/lib/email";
import { createPlatformAdmin, makeApp, platformLogin, registerStore, resetDb } from "./helpers";

vi.mock("../src/lib/email", () => ({
  sendPasswordResetEmail: vi.fn(),
  sendMfaCodeEmail: vi.fn(),
  sendLoginAlertEmail: vi.fn(),
  sendPaymentReconnectEmail: vi.fn(),
  sendCreditChangeEmail: vi.fn(async () => {}),
}));

vi.setConfig({ testTimeout: 40_000 });

type Entry = { action: string; kind: string | null; reason: string | null; metadata: Record<string, unknown>; admin: { email: string }; storeId: string | null; store: { name: string } | null };

// AUDITORIA DA PLATAFORMA (/plataforma/auditoria): leitura do PlatformAuditLog, só ADMIN, filtros por tipo, pessoa, ação, loja e data.
describe("auditoria da plataforma (rota)", () => {
  let app: ReturnType<typeof makeApp>;

  beforeEach(async () => {
    vi.mocked(sendMfaCodeEmail).mockClear();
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

  const json = (response: { body: string }) => JSON.parse(response.body);
  const get = (url: string, cookie?: string) => app.inject({ method: "GET", url, headers: cookie ? { cookie } : {} });
  const actionsOf = (response: { body: string }) => (json(response).entries as Entry[]).map((entry) => entry.action);

  async function staff(role: "ADMIN" | "SUPPORT") {
    const created = await createPlatformAdmin(role);
    const { cookie } = await platformLogin(app, created.email, created.password);
    return { ...created, cookie: cookie! };
  }

  it("só ADMIN: sem sessão 401, SUPPORT 403, cookie de loja 401", async () => {
    const support = await staff("SUPPORT");
    const store = await registerStore(app);
    expect((await get("/api/platform/audit")).statusCode).toBe(401);
    expect((await get("/api/platform/audit", support.cookie)).statusCode).toBe(403);
    expect((await get("/api/platform/audit", store.cookie!)).statusCode).toBe(401);
  });

  it("padrão = alterações, mais recentes primeiro, com loja, pessoa e motivo; consultas e entradas só em 'Tudo'", async () => {
    const admin = await staff("ADMIN");
    const store = await registerStore(app, { storeName: "Pizzaria do Teste" });
    const storeId = json(store.response).store.id as string;
    const t = Date.now();
    await prisma.platformAuditLog.createMany({
      data: [
        { adminId: admin.admin.id, storeId, action: "store.view", createdAt: new Date(t - 3000) },
        { adminId: admin.admin.id, storeId, action: "store.suspend", reason: "falta de pagamento", createdAt: new Date(t - 2000) },
        { adminId: admin.admin.id, storeId, action: "store.reactivate", reason: "pagou", createdAt: new Date(t - 1000) },
      ],
    });

    const response = await get("/api/platform/audit", admin.cookie);
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    const body = json(response);
    expect(body.entries.map((entry: Entry) => [entry.action, entry.kind, entry.reason])).toEqual([
      ["store.reactivate", "change", "pagou"],
      ["store.suspend", "change", "falta de pagamento"],
    ]);
    expect(body.entries[0]).toMatchObject({ admin: { email: admin.email, role: "ADMIN" }, storeId, store: { id: storeId, name: "Pizzaria do Teste" } });
    expect(body).toMatchObject({ total: 2, page: 1, pageSize: 50, filteredStore: null });
    expect(body.staff).toEqual([{ id: admin.admin.id, email: admin.email, role: "ADMIN", disabled: false }]);
    expect(body.planNames.PRO).toEqual(expect.any(String));

    // "Tudo": a entrada (login real), a consulta e a própria abertura da auditoria (gravada antes de ler).
    const all = actionsOf(await get("/api/platform/audit?kind=all", admin.cookie));
    expect(all).toEqual(expect.arrayContaining(["platform.login", "store.view", "store.suspend", "store.reactivate", "platform_audit.view"]));
    expect(actionsOf(await get("/api/platform/audit?kind=access", admin.cookie))).toEqual(expect.arrayContaining(["platform.login"]));
    expect(actionsOf(await get("/api/platform/audit?kind=access", admin.cookie)).every((action) => action.startsWith("platform."))).toBe(true);
  });

  it("abrir a auditoria fica registrado, com os filtros (sem o e-mail de quem foi filtrado)", async () => {
    const admin = await staff("ADMIN");
    await get(`/api/platform/audit?kind=read&adminId=${admin.admin.id}&from=2026-12-01&page=2`, admin.cookie);
    const row = await prisma.platformAuditLog.findFirstOrThrow({ where: { adminId: admin.admin.id, action: "platform_audit.view" } });
    expect(row.metadata).toEqual({ kind: "read", action: null, byPerson: true, from: "2026-12-01", to: null, page: 2 });
  });

  it("filtros: pessoa, loja (com nome da loja), ação e período (dias no fuso da operação, 'até' inclusive)", async () => {
    const ana = await staff("ADMIN");
    const bia = await createPlatformAdmin("SUPPORT");
    const store = await registerStore(app, { storeName: "Hamburgueria Filtro" });
    const storeId = json(store.response).store.id as string;
    await prisma.platformAuditLog.createMany({
      data: [
        { adminId: ana.admin.id, storeId, action: "credits.change", createdAt: new Date("2026-12-10T12:00:00Z") },
        { adminId: bia.admin.id, storeId, action: "store.suspend", createdAt: new Date("2026-12-11T02:30:00Z") }, // 23:30 do dia 10 em Brasília
        { adminId: bia.admin.id, storeId: null, action: "notice.publish", createdAt: new Date("2026-12-12T12:00:00Z") },
      ],
    });

    expect(actionsOf(await get(`/api/platform/audit?adminId=${bia.admin.id}`, ana.cookie))).toEqual(["notice.publish", "store.suspend"]);
    const byStore = json(await get(`/api/platform/audit?storeId=${storeId}`, ana.cookie));
    expect(byStore.entries.map((entry: Entry) => entry.action)).toEqual(["store.suspend", "credits.change"]);
    expect(byStore.filteredStore).toMatchObject({ id: storeId, name: "Hamburgueria Filtro" });
    expect(actionsOf(await get("/api/platform/audit?action=credits.change", ana.cookie))).toEqual(["credits.change"]);
    expect(actionsOf(await get("/api/platform/audit?from=2026-12-10&to=2026-12-10", ana.cookie))).toEqual(["store.suspend", "credits.change"]);
    expect(actionsOf(await get("/api/platform/audit?from=2026-12-11", ana.cookie))).toEqual(["notice.publish"]);
    // A equipe toda aparece no filtro "Pessoa", inclusive quem foi desativado.
    await prisma.platformAdmin.update({ where: { id: bia.admin.id }, data: { disabledAt: new Date() } });
    const staffList = json(await get("/api/platform/audit", ana.cookie)).staff as { email: string; disabled: boolean }[];
    expect(staffList.find((person) => person.email === bia.email)).toMatchObject({ disabled: true });
  });

  it("loja que não existe mais: o rastro fica, sem nome; metadata só com valores simples", async () => {
    const admin = await staff("ADMIN");
    await prisma.platformAuditLog.create({
      data: { adminId: admin.admin.id, storeId: "loja-apagada", action: "credits.change", metadata: { delta: 50, large: false, reason: "GRANT", nested: { a: 1 }, list: [1, 2] } },
    });
    const body = json(await get("/api/platform/audit", admin.cookie));
    expect(body.entries[0]).toMatchObject({ storeId: "loja-apagada", store: null, metadata: { delta: 50, large: false, reason: "GRANT" } });
    expect(body.entries[0].metadata).not.toHaveProperty("nested");
    expect(body.entries[0].metadata).not.toHaveProperty("list");
    expect(json(await get("/api/platform/audit?storeId=loja-apagada", admin.cookie)).filteredStore).toBeNull();
  });

  it("páginas e filtros inválidos", async () => {
    const admin = await staff("ADMIN");
    await prisma.platformAuditLog.createMany({
      data: Array.from({ length: 5 }, (_, index) => ({ adminId: admin.admin.id, action: "notice.delete", createdAt: new Date(Date.now() - index * 1000) })),
    });
    const second = json(await get("/api/platform/audit?pageSize=2&page=2", admin.cookie));
    expect(second).toMatchObject({ total: 5, page: 2, pageSize: 2 });
    expect(second.entries).toHaveLength(2);
    for (const query of ["kind=tudo", "action=store.delete_everything", "from=2026-12-10&to=2026-12-01", "from=2026-02-30", "to=10/12/2026", "pageSize=500"]) {
      expect((await get(`/api/platform/audit?${query}`, admin.cookie)).statusCode, query).toBe(400);
    }
  });
});
