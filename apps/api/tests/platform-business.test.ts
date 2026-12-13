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

const DAY = 24 * 60 * 60 * 1000;

// GESTÃO DA PLATAFORMA (/plataforma/gestao): rotas reais sobre o banco. As contas em si estão por tabela em tests/unit/platform-business.test.ts.
describe("gestão da plataforma (rotas)", () => {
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

  async function staff(role: "ADMIN" | "SUPPORT") {
    const created = await createPlatformAdmin(role);
    const { cookie } = await platformLogin(app, created.email, created.password);
    return { ...created, cookie: cookie! };
  }

  /** Duas lojas: uma pagante em dia (com cobrança aprovada) e uma devendo há 2 dias (Consulta). */
  async function twoStores() {
    const paying = await registerStore(app);
    const owing = await registerStore(app);
    const idOf = (response: { body: string }) => json(response).store.id as string;
    const payingId = idOf(paying.response);
    const owingId = idOf(owing.response);
    const now = Date.now();
    await prisma.subscription.update({ where: { storeId: payingId }, data: { status: "ACTIVE", currentPeriodEnd: new Date(now + 20 * DAY) } });
    await prisma.subscription.update({ where: { storeId: owingId }, data: { status: "ACTIVE", currentPeriodEnd: new Date(now - 2 * DAY) } });
    await prisma.store.update({ where: { id: owingId }, data: { whatsapp: "5521988887777" } });
    const sub = await prisma.subscription.findUniqueOrThrow({ where: { storeId: payingId }, include: { plan: true } });
    await prisma.subscriptionPayment.create({ data: { subscriptionId: sub.id, planCode: sub.plan!.code, status: "APROVADO", amountCents: sub.plan!.priceCents } });
    return { payingId, owingId, priceCents: sub.plan!.priceCents };
  }

  it("só ADMIN: sem sessão 401, SUPPORT 403, cookie de loja 401", async () => {
    const support = await staff("SUPPORT");
    const store = await registerStore(app);
    for (const url of ["/api/platform/business", "/api/platform/business/accounts"]) {
      expect((await get(url)).statusCode).toBe(401);
      expect((await get(url, support.cookie)).statusCode).toBe(403);
      expect((await get(url, store.cookie!)).statusCode).toBe(401);
    }
  });

  it("resumo: situação de cada loja, MRR pelo preço do plano e recebido do mês; consulta fica na auditoria", async () => {
    const { priceCents } = await twoStores();
    const admin = await staff("ADMIN");
    const response = await get("/api/platform/business?dueDays=7", admin.cookie);
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    const body = json(response);
    expect(body.counts).toMatchObject({ total: 2, paying: 1, overdue: 1 });
    expect(body.money).toMatchObject({ mrrCents: priceCents, payingCount: 1, overdueCents: priceCents, receivedThisMonthCents: priceCents });
    expect(body.monthly).toHaveLength(12);
    const actions = (await prisma.platformAuditLog.findMany({ where: { adminId: admin.admin.id } })).map((log) => log.action);
    expect(actions).toContain("business.view");
  });

  it("lista: aba 'devendo' traz a loja com dias de atraso e o WhatsApp; abas com contagem; filtro inválido é 400", async () => {
    const { owingId } = await twoStores();
    const admin = await staff("ADMIN");
    const response = await get("/api/platform/business/accounts?group=overdue", admin.cookie);
    expect(response.statusCode).toBe(200);
    const body = json(response);
    expect(body.total).toBe(1);
    expect(body.accounts[0]).toMatchObject({ storeId: owingId, situation: "overdue", daysToDue: -2, whatsapp: "5521988887777" });
    expect(body.groupCounts).toMatchObject({ overdue: 1, paying: 1, all: 2 });
    expect((await get("/api/platform/business/accounts?group=quem-sabe", admin.cookie)).statusCode).toBe(400);
    expect((await get("/api/platform/business?dueDays=0", admin.cookie)).statusCode).toBe(400);
  });
});
