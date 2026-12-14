import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@meucardapio/db";
import { PARTNER_CODE_PATTERN } from "@meucardapio/shared-types";
import { sendMfaCodeEmail } from "../src/lib/email";
import { createChallenge, verifyChallenge } from "../src/lib/mfa";
import { createPlatformAdmin, makeApp, platformCreditProof, platformLogin, registerStore, resetDb } from "./helpers";

vi.mock("../src/lib/email", () => ({
  sendPasswordResetEmail: vi.fn(),
  sendMfaCodeEmail: vi.fn(),
  sendLoginAlertEmail: vi.fn(),
  sendPaymentReconnectEmail: vi.fn(),
  sendCreditChangeEmail: vi.fn(async () => {}),
}));

vi.setConfig({ testTimeout: 60_000 });

const DAY = 24 * 60 * 60 * 1000;

// PARCEIROS (/plataforma/parceiros): cadastro, link de indicação no cadastro da loja, vínculo pela ficha, taxa de implementação (30%),
// mensalidade manual (5%) e o pagamento ao parceiro, que quita as comissões em aberto conferindo o total revisado.
describe("parceiros da plataforma (rota)", () => {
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
  const post = (url: string, cookie: string | undefined, payload: object, proof?: string) =>
    app.inject({ method: "POST", url, payload, headers: { ...(cookie ? { cookie } : {}), ...(proof ? { "x-mfa-challenge": proof } : {}) } });
  type Purpose = "platform_partner" | "platform_billing";
  // Comprovante pela LIB (o pedido de código pela rota tem limite de 5 por minuto; o fluxo HTTP completo está no teste de cadastro).
  async function proof(who: { admin: { id: string } }, purpose: Purpose = "platform_partner") {
    const { challenge, code } = await createChallenge(who.admin.id, purpose);
    expect(await verifyChallenge(who.admin.id, challenge.id, code)).toBe("ok");
    return challenge.id;
  }
  const httpProof = (cookie: string, purpose: Purpose = "platform_partner") => platformCreditProof(app, cookie, purpose);
  const actions = async () => (await prisma.platformAuditLog.findMany({ orderBy: { createdAt: "asc" } })).map((row) => row.action);
  const key = () => `k-${Math.random().toString(36).slice(2)}`;

  async function staff(role: "ADMIN" | "SUPPORT") {
    const created = await createPlatformAdmin(role);
    const { cookie } = await platformLogin(app, created.email, created.password);
    return { ...created, cookie: cookie! };
  }
  type Staff = Awaited<ReturnType<typeof staff>>;

  async function createPartner(admin: Staff, over: Record<string, unknown> = {}) {
    const response = await post("/api/platform/partners", admin.cookie, { name: "Maria Souza", email: "maria@parceira.com", pixKey: "maria@pix.com", password: admin.password, ...over }, await proof(admin));
    expect(response.statusCode, response.body).toBe(201);
    return json(response).partner as { id: string; code: string; name: string };
  }
  async function store(plan: "BASICO" | "PRO" = "PRO") {
    const { response } = await registerStore(app, { plan });
    return json(response).store.id as string;
  }
  async function link(admin: Staff, storeId: string, partnerId: string | null) {
    return post(`/api/platform/stores/${storeId}/partner`, admin.cookie, { partnerId, reason: "parceiro trouxe a loja", password: admin.password }, await proof(admin));
  }
  async function implementation(admin: Staff, storeId: string, over: Record<string, unknown> = {}) {
    const body = { amountCents: 150000, method: "PIX", paidAt: new Date(Date.now() - DAY).toISOString(), note: "implantação combinada", idempotencyKey: key(), password: admin.password, ...over };
    return post(`/api/platform/stores/${storeId}/implementation-payments`, admin.cookie, body, await proof(admin, "platform_billing"));
  }
  async function monthly(admin: Staff, storeId: string, amountCents = 25000) {
    const body = { planCode: "PRO", periods: 1, amountCents, method: "PIX", paidAt: new Date(Date.now() - DAY).toISOString(), note: "PIX recebido direto", idempotencyKey: key(), password: admin.password };
    const response = await post(`/api/platform/stores/${storeId}/subscription/payments`, admin.cookie, body, await proof(admin, "platform_billing"));
    expect(response.statusCode, response.body).toBe(201);
  }
  const detail = async (admin: Staff, partnerId: string) => json(await get(`/api/platform/partners/${partnerId}`, admin.cookie));
  async function payout(admin: Staff, partnerId: string, expectedCents: number, over: Record<string, unknown> = {}, proofId?: string) {
    const body = { until: new Date().toISOString(), expectedCents, method: "PIX", paidAt: new Date().toISOString(), idempotencyKey: key(), password: admin.password, ...over };
    return post(`/api/platform/partners/${partnerId}/payouts`, admin.cookie, body, proofId ?? (await proof(admin)));
  }

  it("só ADMIN: sem sessão 401; SUPPORT 403 para ler, mudar e pedir o código", async () => {
    const support = await staff("SUPPORT");
    expect((await get("/api/platform/partners")).statusCode).toBe(401);
    expect((await get("/api/platform/partners", support.cookie)).statusCode).toBe(403);
    expect((await post("/api/platform/partners", support.cookie, { name: "X", email: "x@y.com", password: support.password })).statusCode).toBe(403);
    expect((await post("/api/platform/mfa/challenge", support.cookie, { purpose: "platform_partner" })).statusCode).toBe(403);
    expect(await prisma.partner.count()).toBe(0);
  });

  it("cadastro: senha + código; código gerado do nome; e-mail e código repetidos recusados; ficha com o link e na auditoria", async () => {
    const admin = await staff("ADMIN");
    const body = { name: "Jôão Pereira", email: " Joao@Parceiro.com ", phone: "(11) 98765-4321", password: admin.password };
    expect(json(await post("/api/platform/partners", admin.cookie, body))).toMatchObject({ code: "MFA_REQUIRED", purpose: "platform_partner" });
    expect(json(await post("/api/platform/partners", admin.cookie, { ...body, password: `${admin.password}-errada` }, await httpProof(admin.cookie))).code).toBe("REAUTH_FAILED");
    // Código de OUTRO propósito não serve.
    expect(json(await post("/api/platform/partners", admin.cookie, body, await httpProof(admin.cookie, "platform_billing"))).code).toBe("MFA_REQUIRED");

    const created = await createPartner(admin, body);
    expect(created.code).toMatch(/^JOAO-[A-Z2-9]{4}$/);
    expect(PARTNER_CODE_PATTERN.test(created.code)).toBe(true);
    const row = await prisma.partner.findUniqueOrThrow({ where: { id: created.id } });
    expect(row).toMatchObject({ email: "joao@parceiro.com", phone: "11987654321", pixKey: "maria@pix.com", note: null });

    const again = await post("/api/platform/partners", admin.cookie, { ...body, name: "Outro" }, await proof(admin));
    expect([again.statusCode, json(again).code]).toEqual([409, "PARTNER_EMAIL_TAKEN"]);
    const chosen = await createPartner(admin, { name: "Ana", email: "ana@parceira.com", code: "ana-centro" });
    expect(chosen.code).toBe("ANA-CENTRO");
    const clash = await post("/api/platform/partners", admin.cookie, { name: "Bia", email: "bia@parceira.com", code: "ANA-CENTRO", password: admin.password }, await proof(admin));
    expect([clash.statusCode, json(clash).code]).toEqual([409, "PARTNER_CODE_TAKEN"]);

    const view = await detail(admin, chosen.id);
    expect(view.partner.referralUrl).toMatch(/\/cadastro\?parceiro=ANA-CENTRO$/);
    expect(view.totals).toEqual({ pendingCents: 0, paidCents: 0 });
    const list = json(await get("/api/platform/partners", admin.cookie)).partners;
    expect(list.map((p: { name: string }) => p.name)).toEqual(["Ana", "Jôão Pereira"]);
    expect(await actions()).toEqual(expect.arrayContaining(["partner.create", "partner.view"]));
  });

  it("link de indicação: a loja nasce vinculada (código em minúsculas vale); código inválido ou de parceiro desativado não vincula nem impede o cadastro", async () => {
    const admin = await staff("ADMIN");
    const partner = await createPartner(admin, { code: "LINK-01" });
    const register = (n: number, partnerCode?: unknown) =>
      app.inject({ method: "POST", url: "/auth/register", payload: { storeName: `Loja ${n}`, slug: `loja-link-${n}`, email: `dono-link-${n}@teste.com`, password: randomUUID(), partnerCode } });

    const ok = await register(1, " link-01 ");
    expect(ok.statusCode).toBe(201);
    const linked = await prisma.store.findUniqueOrThrow({ where: { id: json(ok).store.id } });
    expect(linked).toMatchObject({ partnerId: partner.id, partnerSource: "SIGNUP" });
    expect(linked.partnerLinkedAt).not.toBeNull();

    // O cadastro tem limite de 5 por minuto: 1 vinculado + 3 inválidos + 1 com o parceiro desativado.
    for (const [n, code] of [[2, "NAO-EXISTE"], [3, "x".repeat(500)], [4, 123]] as const) {
      const response = await register(n, code);
      expect(response.statusCode, String(code)).toBe(201);
      expect((await prisma.store.findUniqueOrThrow({ where: { id: json(response).store.id } })).partnerId).toBeNull();
    }

    expect((await post(`/api/platform/partners/${partner.id}/disable`, admin.cookie, { reason: "saiu do programa", password: admin.password }, await proof(admin))).statusCode).toBe(200);
    const closed = await register(5, "LINK-01");
    expect((await prisma.store.findUniqueOrThrow({ where: { id: json(closed).store.id } })).partnerId).toBeNull();
    expect(json(await get("/api/platform/partners", admin.cookie)).partners[0]).toMatchObject({ disabled: true, storeCount: 1 });
  });

  it("vínculo pela ficha da loja: vincular, repetir (409), parceiro desativado (409), trocar e tirar; tudo na auditoria com os nomes", async () => {
    const admin = await staff("ADMIN");
    const storeId = await store();
    const maria = await createPartner(admin);
    const ana = await createPartner(admin, { name: "Ana", email: "ana@parceira.com" });

    expect((await link(admin, storeId, maria.id)).statusCode).toBe(200);
    expect(json(await link(admin, storeId, maria.id)).code).toBe("STORE_PARTNER_UNCHANGED");
    const panel = json(await get(`/api/platform/stores/${storeId}/partner`, admin.cookie));
    expect(panel).toMatchObject({ partner: { id: maria.id, name: "Maria Souza" }, source: "PLATFORM" });

    await post(`/api/platform/partners/${ana.id}/disable`, admin.cookie, { reason: "pausa no programa", password: admin.password }, await proof(admin));
    expect(json(await link(admin, storeId, ana.id)).code).toBe("PARTNER_DISABLED");
    await post(`/api/platform/partners/${ana.id}/enable`, admin.cookie, { reason: "voltou ao programa", password: admin.password }, await proof(admin));
    expect((await link(admin, storeId, ana.id)).statusCode).toBe(200);
    expect((await link(admin, storeId, null)).statusCode).toBe(200);
    expect(await prisma.store.findUniqueOrThrow({ where: { id: storeId } })).toMatchObject({ partnerId: null, partnerSource: null, partnerLinkedAt: null });

    const links = await prisma.platformAuditLog.findMany({ where: { action: "store.partner_link" }, orderBy: { createdAt: "asc" } });
    expect(links.map((row) => row.metadata)).toEqual([
      { from: null, fromName: null, to: maria.id, toName: "Maria Souza" },
      { from: maria.id, fromName: "Maria Souza", to: ana.id, toName: "Ana" },
      { from: ana.id, fromName: "Ana", to: null, toName: null },
    ]);
    expect(links.every((row) => row.storeId === storeId && row.reason === "parceiro trouxe a loja")).toBe(true);
  });

  it("implementação gera 30% e mensalidade manual 5% para o parceiro da loja NAQUELE momento; repetir a chave não duplica; loja sem parceiro não gera", async () => {
    const admin = await staff("ADMIN");
    const partner = await createPartner(admin);
    const storeId = await store();
    const lonely = await store();
    expect((await link(admin, storeId, partner.id)).statusCode).toBe(200);

    const idempotencyKey = key();
    const first = await implementation(admin, storeId, { amountCents: 150000, idempotencyKey });
    expect(first.statusCode).toBe(201);
    expect(json(first).payment).toMatchObject({ amountCents: 150000, method: "PIX", commissionCents: 45000 });
    const replay = await implementation(admin, storeId, { amountCents: 150000, idempotencyKey });
    expect([replay.statusCode, json(replay).idempotent, json(replay).payment.id]).toEqual([200, true, json(first).payment.id]);
    await monthly(admin, storeId, 25000);
    expect(json(await implementation(admin, lonely, { amountCents: 99900 })).payment.commissionCents).toBeNull();
    await monthly(admin, lonely);

    const rows = await prisma.partnerCommission.findMany({ orderBy: { createdAt: "asc" } });
    expect(rows.map((r) => [r.kind, r.baseCents, r.rateBps, r.amountCents, r.storeId])).toEqual([
      ["IMPLEMENTATION", 150000, 3000, 45000, storeId],
      ["MONTHLY", 25000, 500, 1250, storeId],
    ]);
    // Trocar o parceiro depois não muda comissão já gerada.
    expect((await link(admin, storeId, null)).statusCode).toBe(200);
    await monthly(admin, storeId, 25000);
    expect(await prisma.partnerCommission.count()).toBe(2);

    const view = await detail(admin, partner.id);
    expect(view.totals).toEqual({ pendingCents: 46250, paidCents: 0 });
    expect(view.commissions.map((c: { status: string }) => c.status)).toEqual(["pending", "pending"]);
    const panel = json(await get(`/api/platform/stores/${storeId}/partner`, admin.cookie));
    expect(panel.implementationPayments).toHaveLength(1);
    expect(panel.commissions).toHaveLength(2);
    const audit = await prisma.platformAuditLog.findFirstOrThrow({ where: { action: "store.implementation_payment" } });
    expect(audit.metadata).toMatchObject({ amountCents: 150000, partnerId: partner.id, partnerCommissionCents: 45000 });

    expect(json(await implementation(admin, storeId, { paidAt: new Date(Date.now() + 2 * DAY).toISOString() })).code).toBe("PAID_AT_INVALID");
  });

  it("parceiro desativado: o link fecha, mas as lojas dele continuam gerando comissão (enquanto pagarem)", async () => {
    const admin = await staff("ADMIN");
    const partner = await createPartner(admin);
    const storeId = await store();
    await link(admin, storeId, partner.id);
    await post(`/api/platform/partners/${partner.id}/disable`, admin.cookie, { reason: "saiu do programa", password: admin.password }, await proof(admin));
    expect(json(await post(`/api/platform/partners/${partner.id}/disable`, admin.cookie, { reason: "de novo", password: admin.password }, await proof(admin))).code).toBe("PARTNER_ALREADY_DISABLED");
    await monthly(admin, storeId, 30000);
    expect((await detail(admin, partner.id)).totals.pendingCents).toBe(1500);
  });

  it("pagamento ao parceiro: confere o total revisado, quita só até a data, não paga duas vezes e repete pela mesma chave", async () => {
    const admin = await staff("ADMIN");
    const partner = await createPartner(admin);
    const storeId = await store();
    await link(admin, storeId, partner.id);
    await implementation(admin, storeId, { amountCents: 100000, paidAt: new Date(Date.now() - 10 * DAY).toISOString() }); // 30000
    await monthly(admin, storeId, 20000); // 1000, pago ontem

    const stale = await payout(admin, partner.id, 30000);
    expect([stale.statusCode, json(stale).code, json(stale).details]).toEqual([409, "PARTNER_PAYOUT_CHANGED", { currentCents: 31000 }]);
    // Só até 5 dias atrás: entra a implementação, a mensalidade de ontem fica para o próximo.
    const until = new Date(Date.now() - 5 * DAY).toISOString();
    const idempotencyKey = key();
    const paid = await payout(admin, partner.id, 30000, { until, idempotencyKey, reference: "PIX-PARCEIRO-1" });
    expect(paid.statusCode, paid.body).toBe(201);
    expect(json(paid).payout).toMatchObject({ amountCents: 30000, commissionCount: 1, reference: "PIX-PARCEIRO-1", recordedBy: admin.email });
    const replay = await payout(admin, partner.id, 30000, { until, idempotencyKey });
    expect([replay.statusCode, json(replay).idempotent, json(replay).payout.id]).toEqual([200, true, json(paid).payout.id]);
    expect(json(await payout(admin, partner.id, 1, { until })).code).toBe("PARTNER_NOTHING_TO_PAY");

    const view = await detail(admin, partner.id);
    expect(view.totals).toEqual({ pendingCents: 1000, paidCents: 30000 });
    expect(view.payouts).toHaveLength(1);
    expect(view.commissions.map((c: { kind: string; status: string }) => `${c.kind}:${c.status}`)).toEqual(["MONTHLY:pending", "IMPLEMENTATION:paid"]);
    expect((await payout(admin, partner.id, 1000)).statusCode).toBe(201);
    const audit = await prisma.platformAuditLog.findMany({ where: { action: "partner.payout" } });
    expect(audit.map((row) => (row.metadata as { amountCents: number }).amountCents).sort()).toEqual([1000, 30000]);
  });

  it("dois pagamentos ao parceiro ao mesmo tempo (chaves diferentes): só um quita, o outro é recusado", async () => {
    const admin = await staff("ADMIN");
    const partner = await createPartner(admin);
    const storeId = await store();
    await link(admin, storeId, partner.id);
    await implementation(admin, storeId, { amountCents: 50000 }); // 15000
    const [p1, p2] = [await proof(admin), await proof(admin)];
    const results = await Promise.all([payout(admin, partner.id, 15000, {}, p1), payout(admin, partner.id, 15000, {}, p2)]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect(await prisma.partnerPayout.count()).toBe(1);
    expect(await prisma.partnerCommission.count({ where: { payoutId: { not: null } } })).toBe(1);
  });
});
