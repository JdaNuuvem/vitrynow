import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@meucardapio/db";
import { sendMfaCodeEmail, sendPartnerPasswordLinkEmail } from "../src/lib/email";
import { createChallenge, verifyChallenge } from "../src/lib/mfa";
import { createPlatformAdmin, makeApp, platformLogin, registerStore, resetDb } from "./helpers";

vi.mock("../src/lib/email", () => ({
  sendPasswordResetEmail: vi.fn(),
  sendMfaCodeEmail: vi.fn(),
  sendLoginAlertEmail: vi.fn(),
  sendPaymentReconnectEmail: vi.fn(),
  sendCreditChangeEmail: vi.fn(async () => {}),
  sendPartnerPasswordLinkEmail: vi.fn(async () => true),
}));

vi.setConfig({ testTimeout: 60_000 });

const DAY = 24 * 60 * 60 * 1000;

// PORTAL DO PARCEIRO (/parceiro): convite pela ficha do parceiro, senha criada pelo link, entrada com senha + código por e-mail, o que o
// parceiro vê (só o que é dele, sem contato nem observação interna), telefone sim e Pix não, e a equipe tirando o acesso.
describe("portal do parceiro (rota)", () => {
  let app: ReturnType<typeof makeApp>;

  beforeEach(async () => {
    vi.mocked(sendMfaCodeEmail).mockClear();
    vi.mocked(sendPartnerPasswordLinkEmail).mockClear();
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
  async function proof(who: { admin: { id: string } }, purpose: "platform_partner" | "platform_billing" = "platform_partner") {
    const { challenge, code } = await createChallenge(who.admin.id, purpose);
    expect(await verifyChallenge(who.admin.id, challenge.id, code)).toBe("ok");
    return challenge.id;
  }
  const actions = async () => (await prisma.platformAuditLog.findMany({ orderBy: { createdAt: "asc" } })).map((row) => row.action);
  const key = () => `k-${Math.random().toString(36).slice(2)}`;

  async function staff() {
    const created = await createPlatformAdmin("ADMIN");
    const { cookie } = await platformLogin(app, created.email, created.password);
    return { ...created, cookie: cookie! };
  }
  type Staff = Awaited<ReturnType<typeof staff>>;

  async function createPartner(admin: Staff, over: Record<string, unknown> = {}) {
    const response = await post("/api/platform/partners", admin.cookie, { name: "Maria Souza", email: "maria@parceira.com", pixKey: "maria@pix.com", password: admin.password, ...over }, await proof(admin));
    expect(response.statusCode, response.body).toBe(201);
    return json(response).partner as { id: string; code: string; name: string; email: string };
  }
  const detail = async (admin: Staff, partnerId: string) => json(await get(`/api/platform/partners/${partnerId}`, admin.cookie));

  /** Convite (ou senha nova) pela ficha: devolve o token que foi no e-mail. */
  async function sendAccess(admin: Staff, partnerId: string) {
    vi.mocked(sendPartnerPasswordLinkEmail).mockClear();
    const response = await post(`/api/platform/partners/${partnerId}/portal-access`, admin.cookie, { password: admin.password }, await proof(admin));
    expect(response.statusCode, response.body).toBe(200);
    return { body: json(response), token: lastLinkToken() };
  }
  function lastLinkToken() {
    const url = vi.mocked(sendPartnerPasswordLinkEmail).mock.calls.at(-1)![0].url;
    expect(url).toMatch(/\/parceiro\/senha#token=pp_/);
    return new URL(url).hash.replace("#token=", "");
  }
  const setPassword = (token: string, password: string) => post("/api/partner/auth/password", undefined, { token, password });

  async function partnerLogin(email: string, password: string) {
    vi.mocked(sendMfaCodeEmail).mockClear();
    const step1 = await post("/api/partner/auth/login", undefined, { email, password });
    if (step1.statusCode !== 202) return { step1, cookie: undefined };
    const code = vi.mocked(sendMfaCodeEmail).mock.calls.at(-1)![0].code;
    const step2 = await post("/api/partner/auth/verify", undefined, { challengeId: json(step1).challengeId, code });
    const cookie = step2.cookies.find((c) => c.name === "mc_partner_session");
    return { step1, step2, cookie: cookie ? `mc_partner_session=${cookie.value}` : undefined };
  }
  /** Parceiro com acesso e sessão aberta. */
  async function activePartner(admin: Staff, over: Record<string, unknown> = {}) {
    const partner = await createPartner(admin, over);
    const { token } = await sendAccess(admin, partner.id);
    const secret = randomUUID();
    expect((await setPassword(token, secret)).statusCode).toBe(200);
    const { cookie } = await partnerLogin(partner.email, secret);
    expect(cookie).toBeDefined();
    return { partner, secret, cookie: cookie! };
  }

  it("convite pela ficha (senha + código), o link cria a senha uma vez só, entrada com senha + código e a ficha mostra o acesso", async () => {
    const admin = await staff();
    const partner = await createPartner(admin);
    expect((await detail(admin, partner.id)).portal).toEqual({ status: "none", linkExpiresAt: null, lastLoginAt: null });

    // Sem o código da equipe, nada sai.
    const noProof = await post(`/api/platform/partners/${partner.id}/portal-access`, admin.cookie, { password: admin.password });
    expect([noProof.statusCode, json(noProof).code]).toEqual([403, "MFA_REQUIRED"]);
    expect(sendPartnerPasswordLinkEmail).not.toHaveBeenCalled();

    const { body, token } = await sendAccess(admin, partner.id);
    expect(body).toMatchObject({ purpose: "invite", emailSent: true });
    expect(vi.mocked(sendPartnerPasswordLinkEmail).mock.calls[0][0]).toMatchObject({ to: "maria@parceira.com", purpose: "invite", hours: 24 });
    expect((await detail(admin, partner.id)).portal).toMatchObject({ status: "invited", lastLoginAt: null });
    expect(await actions()).toContain("partner.portal_access");
    // Só o hash do token fica no banco.
    const stored = await prisma.partnerPasswordLink.findFirstOrThrow({ where: { partnerId: partner.id } });
    expect(stored.tokenHash).not.toBe(token);

    // Convidado ainda sem senha não entra.
    expect((await post("/api/partner/auth/login", undefined, { email: partner.email, password: randomUUID() })).statusCode).toBe(401);

    expect((await setPassword(token, "curta")).statusCode).toBe(400);
    const secret = randomUUID();
    expect((await setPassword(token, secret)).statusCode).toBe(200);
    const again = await setPassword(token, randomUUID());
    expect([again.statusCode, json(again).code]).toEqual([400, "PARTNER_LINK_INVALID"]);
    expect((await setPassword("pp_link-que-nao-existe-de-jeito-nenhum", randomUUID())).statusCode).toBe(400);
    expect((await detail(admin, partner.id)).portal.status).toBe("active");

    // Senha errada: 401 sem dizer se a conta existe; código errado: MFA_INVALID.
    expect((await post("/api/partner/auth/login", undefined, { email: partner.email, password: `${secret}x` })).statusCode).toBe(401);
    expect((await post("/api/partner/auth/login", undefined, { email: "ninguem@parceira.com", password: secret })).statusCode).toBe(401);
    const step1 = await post("/api/partner/auth/login", undefined, { email: " Maria@Parceira.com ", password: secret });
    expect(step1.statusCode).toBe(202);
    expect(json(step1).maskedEmail).toBe("ma***@parceira.com");
    const wrong = await post("/api/partner/auth/verify", undefined, { challengeId: json(step1).challengeId, code: "000000" === vi.mocked(sendMfaCodeEmail).mock.calls.at(-1)![0].code ? "111111" : "000000" });
    expect([wrong.statusCode, json(wrong).code]).toEqual([400, "MFA_INVALID"]);
    expect(wrong.cookies.find((c) => c.name === "mc_partner_session")).toBeUndefined();

    const { cookie } = await partnerLogin(partner.email, secret);
    expect(json(await get("/api/partner/me", cookie))).toEqual({ name: "Maria Souza", email: "maria@parceira.com" });
    expect((await detail(admin, partner.id)).portal.lastLoginAt).not.toBeNull();
    // O código da entrada não serve para outra coisa (propósito próprio).
    expect((await prisma.mfaChallenge.findMany({ where: { userId: partner.id } })).every((c) => c.purpose === "partner_login")).toBe(true);
  });

  it("o portal mostra só o que é do parceiro: lojas (nome, plano, situação), comissões e pagamentos, sem contato da loja nem observação interna", async () => {
    const admin = await staff();
    const maria = await activePartner(admin);
    const rafael = await createPartner(admin, { name: "Rafael Lima", email: "rafael@parceiro.com" });
    const { response: r1 } = await registerStore(app, { plan: "PRO", storeName: "Pizzaria da Maria", slug: "pizzaria-da-maria" });
    const { response: r2 } = await registerStore(app, { plan: "PRO", storeName: "Lanches do Rafael", slug: "lanches-do-rafael" });
    const [mine, other] = [json(r1).store.id as string, json(r2).store.id as string];
    for (const [storeId, partnerId] of [[mine, maria.partner.id], [other, rafael.id]]) {
      const linked = await post(`/api/platform/stores/${storeId}/partner`, admin.cookie, { partnerId, reason: "parceiro trouxe a loja", password: admin.password }, await proof(admin));
      expect(linked.statusCode, linked.body).toBe(200);
    }
    for (const storeId of [mine, other]) {
      const body = { planCode: "PRO", periods: 1, amountCents: 25000, method: "PIX", paidAt: new Date(Date.now() - DAY).toISOString(), note: "PIX recebido direto", idempotencyKey: key(), password: admin.password };
      expect((await post(`/api/platform/stores/${storeId}/subscription/payments`, admin.cookie, body, await proof(admin, "platform_billing"))).statusCode).toBe(201);
    }
    const paid = await post(`/api/platform/partners/${maria.partner.id}/payouts`, admin.cookie,
      { until: new Date().toISOString(), expectedCents: 1250, method: "PIX", paidAt: new Date().toISOString(), reference: "E2026121400001", note: "anotação interna da equipe", idempotencyKey: key(), password: admin.password },
      await proof(admin));
    expect(paid.statusCode, paid.body).toBe(201);

    const response = await get("/api/partner/portal", maria.cookie);
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    const view = json(response);
    expect(view.partner).toMatchObject({ name: "Maria Souza", email: "maria@parceira.com", pixKey: "maria@pix.com", code: maria.partner.code, disabled: false });
    expect(view.partner.referralUrl).toContain(`/cadastro?parceiro=${maria.partner.code}`);
    const plan = await prisma.plan.findUniqueOrThrow({ where: { code: "PRO" }, select: { name: true } });
    expect(view.stores).toEqual([{ name: "Pizzaria da Maria", planName: plan.name, linkedAt: expect.any(String), situation: "paying" }]);
    expect(view.commissions).toEqual([expect.objectContaining({ kind: "MONTHLY", status: "paid", storeName: "Pizzaria da Maria", baseCents: 25000, rateBps: 500, amountCents: 1250 })]);
    expect(view.payouts).toEqual([{ id: expect.any(String), amountCents: 1250, method: "PIX", paidAt: expect.any(String), reference: "E2026121400001", commissionCount: 1 }]);
    expect(view.totals).toEqual({ pendingCents: 0, paidCents: 1250 });
    // Nada do outro parceiro, nem contato/observação.
    expect(response.body).not.toContain("Lanches do Rafael");
    expect(response.body).not.toContain("anotação interna");
    expect(response.body).not.toMatch(/ownerEmail|whatsapp|recordedBy|"note"|passwordHash/);

    // Telefone sim (só dígitos); a chave Pix no corpo é ignorada.
    const phone = await post("/api/partner/phone", maria.cookie, { phone: "(11) 98765-4321", pixKey: "golpe@pix.com" });
    expect([phone.statusCode, json(phone)]).toEqual([200, { phone: "11987654321" }]);
    expect(await prisma.partner.findUniqueOrThrow({ where: { id: maria.partner.id }, select: { phone: true, pixKey: true } })).toEqual({ phone: "11987654321", pixKey: "maria@pix.com" });
    expect((await post("/api/partner/phone", maria.cookie, { phone: "123" })).statusCode).toBe(400);
    expect(json(await post("/api/partner/phone", maria.cookie, { phone: "" }))).toEqual({ phone: null });
  });

  it("sessões separadas: o cookie do parceiro não abre a plataforma nem o painel da loja, e o deles não abre o portal", async () => {
    const admin = await staff();
    const { cookie } = await activePartner(admin);
    const { cookie: ownerCookie } = await registerStore(app);
    const partnerJwt = cookie.split("=")[1];

    expect((await get("/api/partner/me")).statusCode).toBe(401);
    expect((await get("/api/partner/portal")).statusCode).toBe(401);
    expect((await get("/api/partner/me", admin.cookie)).statusCode).toBe(401);
    expect((await get("/api/partner/me", ownerCookie)).statusCode).toBe(401);
    expect((await get("/api/platform/me", cookie)).statusCode).toBe(401);
    expect((await get("/auth/me", cookie)).statusCode).toBe(401);
    // O mesmo JWT no cookie da plataforma ou do painel também não entra (tipo e conta diferentes).
    expect((await get("/api/platform/me", `mc_platform_session=${partnerJwt}`)).statusCode).toBe(401);
    expect((await get("/auth/me", `mc_session=${partnerJwt}`)).statusCode).toBe(401);
    // E o da plataforma no cookie do parceiro, idem.
    expect((await get("/api/partner/me", `mc_partner_session=${admin.cookie.split("=")[1]}`)).statusCode).toBe(401);

    // Sair encerra ESTA sessão.
    expect((await post("/api/partner/auth/logout", cookie, {})).statusCode).toBe(200);
    expect((await get("/api/partner/me", cookie)).statusCode).toBe(401);
  });

  it("desativado continua entrando; esqueci a senha só para quem tem acesso; senha nova e e-mail novo derrubam a sessão; a equipe tira o acesso", async () => {
    const admin = await staff();
    const maria = await activePartner(admin);

    // Desativar fecha o link de indicação, não o portal.
    const disabled = await post(`/api/platform/partners/${maria.partner.id}/disable`, admin.cookie, { reason: "pausa combinada", password: admin.password }, await proof(admin));
    expect(disabled.statusCode, disabled.body).toBe(200);
    expect((await get("/api/partner/me", maria.cookie)).statusCode).toBe(200);
    expect(json(await get("/api/partner/portal", maria.cookie)).partner.disabled).toBe(true);

    // Esqueci a senha: mesma resposta para qualquer e-mail; só quem tem acesso recebe; repetido logo depois não manda outro.
    vi.mocked(sendPartnerPasswordLinkEmail).mockClear();
    expect((await post("/api/partner/auth/forgot", undefined, { email: "ninguem@parceira.com" })).statusCode).toBe(202);
    expect(sendPartnerPasswordLinkEmail).not.toHaveBeenCalled();
    expect((await post("/api/partner/auth/forgot", undefined, { email: "maria@parceira.com" })).statusCode).toBe(202);
    await vi.waitFor(() => expect(sendPartnerPasswordLinkEmail).toHaveBeenCalledTimes(1));
    expect(vi.mocked(sendPartnerPasswordLinkEmail).mock.calls[0][0]).toMatchObject({ purpose: "reset" });
    const resetToken = lastLinkToken();
    expect((await post("/api/partner/auth/forgot", undefined, { email: "maria@parceira.com" })).statusCode).toBe(202);
    expect(sendPartnerPasswordLinkEmail).toHaveBeenCalledTimes(1);

    // Senha nova pelo link: a sessão aberta cai; a senha antiga não entra mais.
    const fresh = randomUUID();
    expect((await setPassword(resetToken, fresh)).statusCode).toBe(200);
    expect((await get("/api/partner/me", maria.cookie)).statusCode).toBe(401);
    expect((await post("/api/partner/auth/login", undefined, { email: "maria@parceira.com", password: maria.secret })).statusCode).toBe(401);
    const { cookie } = await partnerLogin("maria@parceira.com", fresh);
    expect((await get("/api/partner/me", cookie)).statusCode).toBe(200);

    // E-mail trocado pela equipe: login novo, sessão antiga cai.
    const edited = await post(`/api/platform/partners/${maria.partner.id}/update`, admin.cookie, { name: "Maria Souza", email: "maria.nova@parceira.com", pixKey: "maria@pix.com", password: admin.password }, await proof(admin));
    expect(edited.statusCode, edited.body).toBe(200);
    expect((await get("/api/partner/me", cookie)).statusCode).toBe(401);
    const { cookie: again } = await partnerLogin("maria.nova@parceira.com", fresh);
    expect((await get("/api/partner/me", again)).statusCode).toBe(200);

    // A equipe tira o acesso: sessão cai, não entra, "esqueci a senha" não devolve o acesso, e tirar de novo é 409.
    const revoke = () => post(`/api/platform/partners/${maria.partner.id}/portal-revoke`, admin.cookie, { reason: "parceria encerrada", password: admin.password }, undefined);
    const noProof = await revoke();
    expect([noProof.statusCode, json(noProof).code]).toEqual([403, "MFA_REQUIRED"]);
    const revoked = await post(`/api/platform/partners/${maria.partner.id}/portal-revoke`, admin.cookie, { reason: "parceria encerrada", password: admin.password }, await proof(admin));
    expect(revoked.statusCode, revoked.body).toBe(200);
    expect((await get("/api/partner/me", again)).statusCode).toBe(401);
    expect((await post("/api/partner/auth/login", undefined, { email: "maria.nova@parceira.com", password: fresh })).statusCode).toBe(401);
    vi.mocked(sendPartnerPasswordLinkEmail).mockClear();
    expect((await post("/api/partner/auth/forgot", undefined, { email: "maria.nova@parceira.com" })).statusCode).toBe(202);
    expect(sendPartnerPasswordLinkEmail).not.toHaveBeenCalled();
    expect((await detail(admin, maria.partner.id)).portal.status).toBe("none");
    const twice = await post(`/api/platform/partners/${maria.partner.id}/portal-revoke`, admin.cookie, { reason: "parceria encerrada", password: admin.password }, await proof(admin));
    expect([twice.statusCode, json(twice).code]).toEqual([409, "PARTNER_PORTAL_NO_ACCESS"]);
    const audit = await prisma.platformAuditLog.findFirstOrThrow({ where: { action: "partner.portal_revoke" } });
    expect(audit).toMatchObject({ reason: "parceria encerrada", metadata: { partnerId: maria.partner.id, name: "Maria Souza" } });
  });
});
