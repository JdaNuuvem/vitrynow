import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@meucardapio/db";
import { sendMfaCodeEmail } from "../src/lib/email";
import { activateSubscription } from "../src/lib/subscription";
import { createPlatformAdmin, ensureRestrictedPlan, makeApp, platformCreditProof, platformLogin, registerStore, resetDb } from "./helpers";

vi.mock("../src/lib/email", () => ({
  sendPasswordResetEmail: vi.fn(),
  sendMfaCodeEmail: vi.fn(),
  sendLoginAlertEmail: vi.fn(),
  sendPaymentReconnectEmail: vi.fn(),
  sendCreditChangeEmail: vi.fn(async () => {}),
}));

vi.setConfig({ testTimeout: 40_000 });

const DAY = 24 * 60 * 60 * 1000;
const PASSWORD = "senha-da-equipe-12345";

// COBRANÇA DA LOJA pelo back-office: pagamento manual (renova pela mesma regra do PIX), troca de plano, cancelar e desfazer.
describe("cobrança da loja pelo back-office", () => {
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
  const post = (url: string, cookie: string | undefined, payload: unknown, headers: Record<string, string> = {}) =>
    app.inject({ method: "POST", url, payload: payload as object, headers: { ...(cookie ? { cookie } : {}), ...headers } });

  async function staff(role: "ADMIN" | "SUPPORT") {
    const created = await createPlatformAdmin(role);
    const { cookie } = await platformLogin(app, created.email, created.password);
    return { ...created, cookie: cookie! };
  }

  /** Loja em teste (BASICO) ou pagante (PRO, período de 30 dias a partir do cadastro). */
  async function store(plan: "BASICO" | "PRO" = "BASICO") {
    const { response } = await registerStore(app, { plan });
    return json(response).store.id as string;
  }
  const subscriptionOf = (storeId: string) => prisma.subscription.findUniqueOrThrow({ where: { storeId }, include: { plan: true } });

  const payment = (over: Record<string, unknown> = {}) => ({
    planCode: "PRO", periods: 1, amountCents: 25000, method: "PIX", paidAt: new Date(Date.now() - DAY).toISOString(),
    reference: "PIX-E2E-0001", note: "PIX recebido direto na conta", idempotencyKey: `k-${Math.random().toString(36).slice(2)}`, password: PASSWORD, ...over,
  });
  const pay = (storeId: string, cookie: string, proof: string | undefined, body: Record<string, unknown>) =>
    post(`/api/platform/stores/${storeId}/subscription/payments`, cookie, body, proof ? { "x-mfa-challenge": proof } : {});

  it("só ADMIN: SUPPORT recebe 403 em tudo e nada muda; sem sessão é 401", async () => {
    const storeId = await store("PRO");
    const { cookie } = await staff("SUPPORT");
    for (const [path, body] of [
      ["payments", payment()], ["plan", { planCode: "BASICO", reason: "cliente pediu" }], ["cancel", { reason: "cliente pediu" }], ["resume", { reason: "cliente pediu" }],
    ] as const) {
      const response = await post(`/api/platform/stores/${storeId}/subscription/${path}`, cookie, body);
      expect(response.statusCode, path).toBe(403);
      expect(json(response).code).toBe("PLATFORM_ROLE_REQUIRED");
    }
    expect((await app.inject({ method: "GET", url: "/api/platform/plans", headers: { cookie } })).statusCode).toBe(403);
    expect((await post("/api/platform/mfa/challenge", cookie, { purpose: "platform_billing" })).statusCode).toBe(403);
    expect((await post(`/api/platform/stores/${storeId}/subscription/cancel`, undefined, { reason: "cliente pediu" })).statusCode).toBe(401);
    expect(await prisma.subscriptionPayment.count({ where: { manual: true } })).toBe(0);
    expect((await subscriptionOf(storeId)).status).toBe("ACTIVE");
  });

  it("pagamento manual exige senha + código: sem comprovante 403 MFA_REQUIRED; senha errada 403 REAUTH_FAILED; comprovante de crédito não vale", async () => {
    const storeId = await store();
    const { cookie } = await staff("ADMIN");
    const noProof = await pay(storeId, cookie, undefined, payment());
    expect(noProof.statusCode).toBe(403);
    expect(json(noProof)).toMatchObject({ code: "MFA_REQUIRED", purpose: "platform_billing" });
    const proof = await platformCreditProof(app, cookie, "platform_billing");
    const badPass = await pay(storeId, cookie, proof, payment({ password: "senha-errada-123456" }));
    expect(badPass.statusCode).toBe(403);
    expect(json(badPass).code).toBe("REAUTH_FAILED");
    const creditProof = await platformCreditProof(app, cookie);
    expect(json(await pay(storeId, cookie, creditProof, payment())).code).toBe("MFA_REQUIRED");
    expect(await prisma.subscriptionPayment.count()).toBe(0);
  });

  it("loja em teste: pagamento manual de 2 meses ativa o plano por 60 dias, grava quem/como/quando e é idempotente", async () => {
    const storeId = await store();
    const { cookie, admin, email } = await staff("ADMIN");
    const body = payment({ periods: 2, amountCents: 50000 });
    const before = Date.now();
    const first = await pay(storeId, cookie, await platformCreditProof(app, cookie, "platform_billing"), body);
    expect(first.statusCode).toBe(201);
    const created = json(first).payment;
    expect(created).toMatchObject({ manual: true, method: "PIX", periods: 2, amountCents: 50000, status: "APROVADO", reference: "PIX-E2E-0001", recordedBy: email });
    expect(created.paidAt).toBe(body.paidAt);

    const sub = await subscriptionOf(storeId);
    expect(sub.status).toBe("ACTIVE");
    expect(sub.plan!.code).toBe("PRO");
    const end = sub.currentPeriodEnd!.getTime();
    expect(end).toBeGreaterThanOrEqual(before + 60 * DAY);
    expect(end).toBeLessThanOrEqual(Date.now() + 60 * DAY);

    const audit = await prisma.platformAuditLog.findFirstOrThrow({ where: { adminId: admin.id, action: "subscription.manual_payment" } });
    expect(audit).toMatchObject({ storeId, reason: "PIX recebido direto na conta" });
    expect(audit.metadata).toMatchObject({ paymentId: created.id, periods: 2, amountCents: 50000, method: "PIX" });

    // a MESMA chave de novo: devolve o mesmo pagamento, sem novo comprovante e sem renovar outra vez
    const again = await pay(storeId, cookie, undefined, body);
    expect(again.statusCode).toBe(200);
    expect(json(again)).toMatchObject({ idempotent: true, payment: { id: created.id } });
    expect((await subscriptionOf(storeId)).currentPeriodEnd!.getTime()).toBe(end);
    expect(await prisma.subscriptionPayment.count()).toBe(1);

    // a ficha da loja mostra o pagamento manual com quem registrou
    const detail = json(await app.inject({ method: "GET", url: `/api/platform/stores/${storeId}`, headers: { cookie } }));
    const proName = (await prisma.plan.findUniqueOrThrow({ where: { code: "PRO" } })).name;
    expect(created.planName).toBe(proName);
    expect(detail.subscriptionPayments[0]).toMatchObject({ id: created.id, planName: proName, manual: true, method: "PIX", recordedBy: email, note: "PIX recebido direto na conta" });

    // a gestão conta o dinheiro no mês em que entrou (paidAt)
    const overview = json(await app.inject({ method: "GET", url: "/api/platform/business", headers: { cookie } }));
    expect(overview.money.received12mCents).toBe(50000);
  });

  it("recusa data futura, data muito antiga, plano inexistente ou inativo (fora o plano atual) e valor inválido", async () => {
    const storeId = await store();
    const { cookie } = await staff("ADMIN");
    // tudo isso é conferido ANTES da reautenticação: nenhum código é gasto
    const tryPay = (over: Record<string, unknown>) => pay(storeId, cookie, undefined, payment(over));
    expect(json(await tryPay({ paidAt: new Date(Date.now() + 2 * DAY).toISOString() })).code).toBe("PAID_AT_INVALID");
    expect(json(await tryPay({ paidAt: new Date(Date.now() - 400 * DAY).toISOString() })).code).toBe("PAID_AT_INVALID");
    expect(json(await tryPay({ planCode: "NAO_EXISTE" })).code).toBe("PLAN_NOT_AVAILABLE");
    const restricted = await ensureRestrictedPlan();
    const inactive = await tryPay({ planCode: restricted });
    expect(inactive.statusCode).toBe(422);
    expect((await tryPay({ amountCents: 0 })).statusCode).toBe(400);
    expect((await tryPay({ periods: 13 })).statusCode).toBe(400);
    expect((await tryPay({ method: "CHEQUE" })).statusCode).toBe(400);
    expect(await prisma.subscriptionPayment.count()).toBe(0);
  });

  it("renova a partir do fim do período que ainda corre — inclusive de quem CANCELOU (não perde os dias pagos)", async () => {
    const storeId = await store("PRO");
    const { cookie } = await staff("ADMIN");
    const endBefore = (await subscriptionOf(storeId)).currentPeriodEnd!.getTime();
    expect((await pay(storeId, cookie, await platformCreditProof(app, cookie, "platform_billing"), payment())).statusCode).toBe(201);
    const afterActive = (await subscriptionOf(storeId)).currentPeriodEnd!.getTime();
    expect(afterActive - endBefore).toBe(30 * DAY);

    await prisma.subscription.update({ where: { storeId }, data: { status: "CANCELED", canceledAt: new Date() } });
    expect((await pay(storeId, cookie, await platformCreditProof(app, cookie, "platform_billing"), payment())).statusCode).toBe(201);
    const sub = await subscriptionOf(storeId);
    expect(sub.status).toBe("ACTIVE");
    expect(sub.canceledAt).toBeNull();
    expect(sub.currentPeriodEnd!.getTime() - afterActive).toBe(30 * DAY);
  });

  it("a mesma regra vale para o PIX: assinatura vencida renova a partir de agora", async () => {
    const storeId = await store("PRO");
    await prisma.subscription.update({ where: { storeId }, data: { currentPeriodEnd: new Date(Date.now() - 3 * DAY) } });
    const sub = await subscriptionOf(storeId);
    const before = Date.now();
    const renewed = await activateSubscription({ subscriptionId: sub.id, planCode: "PRO", periods: 3 });
    expect(renewed.currentPeriodEnd!.getTime()).toBeGreaterThanOrEqual(before + 90 * DAY);
    expect(renewed.currentPeriodEnd!.getTime()).toBeLessThanOrEqual(Date.now() + 90 * DAY);
  });

  it("troca de plano: só com período pago em curso; mesmo plano 409; plano inativo 422; audita de/para", async () => {
    const trial = await store();
    const paying = await store("PRO");
    const { cookie, admin } = await staff("ADMIN");
    const change = (storeId: string, planCode: string) => post(`/api/platform/stores/${storeId}/subscription/plan`, cookie, { planCode, reason: "cliente pediu outro plano" });

    expect(json(await change(trial, "PRO")).code).toBe("NO_PAID_PERIOD");
    expect(json(await change(paying, "PRO")).code).toBe("SAME_PLAN");
    expect((await change(paying, await ensureRestrictedPlan())).statusCode).toBe(422);
    expect((await post(`/api/platform/stores/${paying}/subscription/plan`, cookie, { planCode: "BASICO" })).statusCode).toBe(400);

    const ok = await change(paying, "BASICO");
    expect(ok.statusCode).toBe(200);
    expect((await subscriptionOf(paying)).plan!.code).toBe("BASICO");
    const audit = await prisma.platformAuditLog.findFirstOrThrow({ where: { adminId: admin.id, action: "subscription.change_plan" } });
    expect(audit.metadata).toEqual({ from: "PRO", to: "BASICO" });

    await prisma.subscription.update({ where: { storeId: paying }, data: { currentPeriodEnd: new Date(Date.now() - DAY) } });
    expect(json(await change(paying, "PRO")).code).toBe("NO_PAID_PERIOD");
  });

  it("cortesia: só ADMIN com senha + código; vale para teste e ativa; não encurta período pago; limite de 5 anos; audita", async () => {
    const trial = await store();
    const paying = await store("PRO");
    const { cookie: supportCookie } = await staff("SUPPORT");
    const { cookie, admin } = await staff("ADMIN");
    const until = (days: number) => new Date(Date.now() + days * DAY).toISOString();
    const body = (over: Record<string, unknown> = {}) => ({ planCode: "PRO", until: until(730), reason: "loja parceira de lançamento", password: PASSWORD, ...over });
    const grant = async (storeId: string, over: Record<string, unknown> = {}, proof = true) =>
      post(`/api/platform/stores/${storeId}/subscription/courtesy`, cookie, body(over), proof ? { "x-mfa-challenge": await platformCreditProof(app, cookie, "platform_billing") } : {});

    const denied = await post(`/api/platform/stores/${trial}/subscription/courtesy`, supportCookie, body());
    expect(denied.statusCode).toBe(403);
    expect(json(denied).code).toBe("PLATFORM_ROLE_REQUIRED");
    expect((await post(`/api/platform/stores/${trial}/subscription/courtesy`, cookie, body({ reason: "x" }))).statusCode).toBe(400);
    expect(json(await grant(trial, { password: "errada-123" }, false)).code).toBe("REAUTH_FAILED");
    expect(json(await grant(trial, {}, false)).code).toBe("MFA_REQUIRED");
    expect(json(await grant(trial, { until: until(-1) }, false)).code).toBe("COURTESY_UNTIL_INVALID");
    expect(json(await grant(trial, { until: until(5 * 366 + 2) }, false)).code).toBe("COURTESY_UNTIL_INVALID");
    expect((await grant(trial, { planCode: await ensureRestrictedPlan() }, false)).statusCode).toBe(422);
    expect((await subscriptionOf(trial)).status).toBe("TRIAL");

    // Loja em teste: vira ACTIVE no plano escolhido até a data.
    const end = until(730);
    const ok = await grant(trial, { until: end });
    expect(ok.statusCode).toBe(200);
    const sub = await subscriptionOf(trial);
    expect(sub.status).toBe("ACTIVE");
    expect(sub.plan!.code).toBe("PRO");
    expect(sub.currentPeriodEnd!.toISOString()).toBe(end);
    expect(await prisma.subscriptionPayment.count({ where: { subscriptionId: sub.id } })).toBe(0);
    const audit = await prisma.platformAuditLog.findFirstOrThrow({ where: { adminId: admin.id, action: "subscription.courtesy", storeId: trial } });
    expect(audit.reason).toBe("loja parceira de lançamento");
    expect(audit.metadata).toMatchObject({ fromPlan: null, fromStatus: "TRIAL", planCode: "PRO", until: end });

    // Loja ativa (cancelada): não encurta o período já pago; prolongar troca o plano e desfaz o cancelamento.
    await prisma.subscription.update({ where: { storeId: paying }, data: { status: "CANCELED", canceledAt: new Date() } });
    expect(json(await grant(paying, { until: until(10) })).code).toBe("COURTESY_UNTIL_INVALID");
    expect((await grant(paying, { planCode: "BASICO", until: until(365) })).statusCode).toBe(200);
    const after = await subscriptionOf(paying);
    expect(after).toMatchObject({ status: "ACTIVE", canceledAt: null });
    expect(after.plan!.code).toBe("BASICO");
  });

  it("cancelar e desfazer: cancela só ativa; desfaz só cancelada com período em curso; tudo auditado", async () => {
    const storeId = await store("PRO");
    const { cookie, admin } = await staff("ADMIN");
    const act = (path: "cancel" | "resume") => post(`/api/platform/stores/${storeId}/subscription/${path}`, cookie, { reason: "pedido do cliente por WhatsApp" });

    expect(json(await act("resume")).code).toBe("SUBSCRIPTION_NOT_CANCELED");
    expect((await act("cancel")).statusCode).toBe(200);
    const canceled = await subscriptionOf(storeId);
    expect(canceled.status).toBe("CANCELED");
    expect(canceled.canceledAt).not.toBeNull();
    expect(json(await act("cancel")).code).toBe("SUBSCRIPTION_NOT_ACTIVE");

    expect((await act("resume")).statusCode).toBe(200);
    const resumed = await subscriptionOf(storeId);
    expect(resumed.status).toBe("ACTIVE");
    expect(resumed.canceledAt).toBeNull();
    expect(resumed.currentPeriodEnd!.getTime()).toBe(canceled.currentPeriodEnd!.getTime());

    await act("cancel");
    await prisma.subscription.update({ where: { storeId }, data: { currentPeriodEnd: new Date(Date.now() - DAY) } });
    expect(json(await act("resume")).code).toBe("PAID_PERIOD_OVER");

    const actions = (await prisma.platformAuditLog.findMany({ where: { adminId: admin.id, storeId } })).map((row) => row.action).sort();
    expect(actions).toEqual(["subscription.cancel_by_platform", "subscription.cancel_by_platform", "subscription.resume"]);
    expect((await post(`/api/platform/stores/nao-existe/subscription/cancel`, cookie, { reason: "pedido do cliente" })).statusCode).toBe(404);
  });

  it("lista os planos (inclusive inativos) para os formulários", async () => {
    await ensureRestrictedPlan();
    const { cookie } = await staff("ADMIN");
    const response = await app.inject({ method: "GET", url: "/api/platform/plans", headers: { cookie } });
    expect(response.statusCode).toBe(200);
    const codes = (json(response).plans as { code: string; active: boolean }[]).map((p) => `${p.code}:${p.active}`);
    expect(codes).toEqual(expect.arrayContaining(["BASICO:true", "PRO:true", "TESTE_RESTRITO:false"]));
  });
});
