import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@meucardapio/db";
import { sendMfaCodeEmail, sendPlatformAppResetEmail, sendPlatformPasswordLinkEmail } from "../src/lib/email";
import { createPlatformAdmin, makeApp, platformCreditProof, platformLogin, resetDb } from "./helpers";

vi.mock("../src/lib/email", () => ({
  sendPasswordResetEmail: vi.fn(),
  sendMfaCodeEmail: vi.fn(),
  sendLoginAlertEmail: vi.fn(),
  sendPaymentReconnectEmail: vi.fn(),
  sendCreditChangeEmail: vi.fn(async () => {}),
  sendPlatformPasswordLinkEmail: vi.fn(async () => true),
  sendPlatformAppResetEmail: vi.fn(async () => true),
}));

vi.setConfig({ testTimeout: 60_000 });

type Member = { id: string; email: string; role: string; status: string; pendingLink: { purpose: string } | null; you: boolean; lastLoginAt: string | null };

// EQUIPE DA PLATAFORMA (/plataforma/equipe): convite com link de senha, papel, acesso, app autenticador e link de senha nova.
describe("equipe da plataforma (rota)", () => {
  let app: ReturnType<typeof makeApp>;

  beforeEach(async () => {
    vi.mocked(sendMfaCodeEmail).mockClear();
    vi.mocked(sendPlatformPasswordLinkEmail).mockClear();
    vi.mocked(sendPlatformAppResetEmail).mockClear();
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
  const proof = (cookie: string) => platformCreditProof(app, cookie, "platform_team");
  const lastLinkToken = () => vi.mocked(sendPlatformPasswordLinkEmail).mock.calls.at(-1)![0].url.split("#token=")[1];
  const team = async (cookie: string) => json(await get("/api/platform/team", cookie)).members as Member[];
  const actions = async () => (await prisma.platformAuditLog.findMany({ orderBy: { createdAt: "asc" } })).map((row) => row.action);

  async function staff(role: "ADMIN" | "SUPPORT") {
    const created = await createPlatformAdmin(role);
    const { cookie } = await platformLogin(app, created.email, created.password);
    return { ...created, id: created.admin.id, cookie: cookie! };
  }

  it("só ADMIN: sem sessão 401, SUPPORT 403 (ler e mudar)", async () => {
    const support = await staff("SUPPORT");
    expect((await get("/api/platform/team")).statusCode).toBe(401);
    expect((await get("/api/platform/team", support.cookie)).statusCode).toBe(403);
    expect((await post("/api/platform/team", support.cookie, { email: "x@y.com", role: "SUPPORT", password: support.password })).statusCode).toBe(403);
    expect((await post("/api/platform/mfa/challenge", support.cookie, { purpose: "platform_team" })).statusCode).toBe(403);
  });

  it("convite: senha + código, conta sem senha, link cria a senha (uso único) e a entrada liga o app", async () => {
    const admin = await staff("ADMIN");
    const invite = { email: "  Nova@Equipe.com ", role: "SUPPORT", password: admin.password };

    const noProof = await post("/api/platform/team", admin.cookie, invite);
    expect(json(noProof)).toMatchObject({ code: "MFA_REQUIRED", purpose: "platform_team" });
    const wrong = await post("/api/platform/team", admin.cookie, { ...invite, password: "senha-errada-123" }, await proof(admin.cookie));
    expect(json(wrong).code).toBe("REAUTH_FAILED");

    const created = await post("/api/platform/team", admin.cookie, invite, await proof(admin.cookie));
    expect(created.statusCode).toBe(201);
    expect(json(created)).toMatchObject({ emailSent: true, member: { email: "nova@equipe.com", role: "SUPPORT", status: "invited", pendingLink: { purpose: "invite" } } });
    const sentTo = vi.mocked(sendPlatformPasswordLinkEmail).mock.calls.at(-1)![0];
    expect(sentTo).toMatchObject({ to: "nova@equipe.com", purpose: "invite", hours: 24 });
    expect(sentTo.url).toMatch(/\/plataforma\/senha#token=pl_/);
    const token = lastLinkToken();
    const row = await prisma.platformAdmin.findUniqueOrThrow({ where: { email: "nova@equipe.com" } });
    expect(row.passwordHash).toBeNull();
    expect(await prisma.platformPasswordLink.count({ where: { tokenHash: token } })).toBe(0); // só o hash fica gravado

    // Mesmo e-mail de novo: recusa ANTES de gastar o código.
    expect(json(await post("/api/platform/team", admin.cookie, invite)).code).toBe("TEAM_EMAIL_TAKEN");
    // Sem senha não entra (nem com senha nenhuma).
    expect((await app.inject({ method: "POST", url: "/api/platform/auth/login", payload: { email: "nova@equipe.com", password: "qualquer-coisa-123" } })).statusCode).toBe(401);

    expect(json(await post("/api/platform/auth/password", undefined, { token, password: "curta" })).error.fieldErrors.password[0]).toMatch(/12 caracteres/);
    expect((await post("/api/platform/auth/password", undefined, { token, password: "frase-longa-da-nova-pessoa" })).statusCode).toBe(200);
    expect(json(await post("/api/platform/auth/password", undefined, { token, password: "outra-frase-longa-aqui" })).code).toBe("PLATFORM_LINK_INVALID");

    let members = await team(admin.cookie);
    expect(members.find((member) => member.email === "nova@equipe.com")).toMatchObject({ status: "needs_app", pendingLink: null, lastLoginAt: null });
    const login = await platformLogin(app, "nova@equipe.com", "frase-longa-da-nova-pessoa");
    expect(login.cookie).toBeTruthy();
    members = await team(admin.cookie);
    expect(members.find((member) => member.email === "nova@equipe.com")).toMatchObject({ status: "active", lastLoginAt: expect.any(String), you: false });
    expect(members.find((member) => member.id === admin.id)).toMatchObject({ you: true, role: "ADMIN", status: "active" });

    const log = await actions();
    expect(log).toEqual(expect.arrayContaining(["team.invite", "platform.password_set", "team.view"]));
    const invited = await prisma.platformAuditLog.findFirstOrThrow({ where: { action: "team.invite" } });
    expect(invited).toMatchObject({ adminId: admin.id, metadata: { memberId: row.id, email: "nova@equipe.com", role: "SUPPORT" } });
    expect(await prisma.platformAuditLog.findFirstOrThrow({ where: { action: "platform.password_set" } })).toMatchObject({ adminId: row.id, metadata: { purpose: "invite" } });
  });

  it("trocar o papel vale na hora; mesmo papel e a própria conta são recusados", async () => {
    const admin = await staff("ADMIN");
    const support = await staff("SUPPORT");
    expect(json(await post(`/api/platform/team/${admin.id}/role`, admin.cookie, { role: "SUPPORT", password: admin.password })).code).toBe("TEAM_SELF");
    expect(json(await post(`/api/platform/team/nao-existe/role`, admin.cookie, { role: "ADMIN", password: admin.password })).code).toBe("TEAM_MEMBER_NOT_FOUND");

    expect((await get("/api/platform/team", support.cookie)).statusCode).toBe(403);
    const promoted = await post(`/api/platform/team/${support.id}/role`, admin.cookie, { role: "ADMIN", password: admin.password }, await proof(admin.cookie));
    expect(promoted.statusCode).toBe(200);
    expect((await get("/api/platform/team", support.cookie)).statusCode).toBe(200); // a mesma sessão já é ADMIN
    expect(json(await post(`/api/platform/team/${support.id}/role`, admin.cookie, { role: "ADMIN", password: admin.password }, await proof(admin.cookie))).code)
      .toBe("TEAM_SAME_ROLE");
    expect(await prisma.platformAuditLog.findFirstOrThrow({ where: { action: "team.change_role" } }))
      .toMatchObject({ adminId: admin.id, metadata: { memberId: support.id, email: support.email, from: "SUPPORT", to: "ADMIN" } });
  });

  it("tirar o acesso derruba a sessão e a entrada; devolver exige motivo e volta a entrar", async () => {
    const admin = await staff("ADMIN");
    const support = await staff("SUPPORT");
    expect((await get("/api/platform/me", support.cookie)).statusCode).toBe(200);
    expect((await post(`/api/platform/team/${support.id}/disable`, admin.cookie, { password: admin.password })).statusCode).toBe(400); // sem motivo

    const off = await post(`/api/platform/team/${support.id}/disable`, admin.cookie, { reason: "saiu da empresa", password: admin.password }, await proof(admin.cookie));
    expect(off.statusCode).toBe(200);
    expect((await get("/api/platform/me", support.cookie)).statusCode).toBe(401);
    expect((await platformLogin(app, support.email, support.password)).cookie).toBeUndefined();
    expect((await team(admin.cookie)).at(-1)).toMatchObject({ id: support.id, status: "disabled" }); // sem acesso vai para o fim
    expect(json(await post(`/api/platform/team/${support.id}/disable`, admin.cookie, { reason: "de novo", password: admin.password }, await proof(admin.cookie))).code)
      .toBe("TEAM_ALREADY_DISABLED");
    expect(json(await post(`/api/platform/team/${support.id}/password-link`, admin.cookie, { password: admin.password }, await proof(admin.cookie))).code)
      .toBe("TEAM_MEMBER_DISABLED");

    const on = await post(`/api/platform/team/${support.id}/enable`, admin.cookie, { reason: "voltou ao time", password: admin.password }, await proof(admin.cookie));
    expect(json(on)).toEqual({ ok: true, needsLink: false });
    expect((await platformLogin(app, support.email, support.password)).cookie).toBeTruthy();
    expect((await prisma.platformAuditLog.findMany({ where: { action: { in: ["team.disable", "team.enable"] } }, orderBy: { createdAt: "asc" } })).map((row) => row.reason))
      .toEqual(["saiu da empresa", "voltou ao time"]);
  });

  it("dois ADMIN tirando o acesso um do outro ao mesmo tempo: só um consegue, a plataforma nunca fica sem ADMIN", async () => {
    const a = await staff("ADMIN");
    const b = await staff("ADMIN");
    const [proofA, proofB] = [await proof(a.cookie), await proof(b.cookie)];
    const results = await Promise.all([
      post(`/api/platform/team/${b.id}/disable`, a.cookie, { reason: "teste de corrida", password: a.password }, proofA),
      post(`/api/platform/team/${a.id}/disable`, b.cookie, { reason: "teste de corrida", password: b.password }, proofB),
    ]);
    expect(results.map((result) => result.statusCode).filter((status) => status === 200)).toHaveLength(1);
    expect(await prisma.platformAdmin.count({ where: { role: "ADMIN", disabledAt: null } })).toBe(1);
  });

  it("zerar o app: desliga, derruba a sessão, avisa a pessoa e a próxima entrada mostra QR novo", async () => {
    const admin = await staff("ADMIN");
    const support = await staff("SUPPORT");
    const reset = await post(`/api/platform/team/${support.id}/reset-2fa`, admin.cookie, { reason: "perdeu o celular", password: admin.password }, await proof(admin.cookie));
    expect(reset.statusCode).toBe(200);
    expect(await prisma.platformAdmin.findUniqueOrThrow({ where: { id: support.id } })).toMatchObject({ totpSecret: null, totpPendingSecret: null, totpEnabledAt: null });
    expect((await get("/api/platform/me", support.cookie)).statusCode).toBe(401);
    expect(sendPlatformAppResetEmail).toHaveBeenCalledWith({ to: support.email });
    expect(json(await post(`/api/platform/team/${support.id}/reset-2fa`, admin.cookie, { reason: "de novo", password: admin.password }, await proof(admin.cookie))).code)
      .toBe("TEAM_NO_APP");
    const again = await platformLogin(app, support.email, support.password);
    expect(json(again.step2!).step).toBe("totp_setup");
    expect(again.cookie).toBeTruthy();
  });

  it("link de senha nova: o novo mata o anterior, a senha antiga para de valer e as sessões caem", async () => {
    const admin = await staff("ADMIN");
    const support = await staff("SUPPORT");
    const first = await post(`/api/platform/team/${support.id}/password-link`, admin.cookie, { password: admin.password }, await proof(admin.cookie));
    expect(json(first)).toMatchObject({ purpose: "reset", emailSent: true, expiresAt: expect.any(String) });
    const oldToken = lastLinkToken();
    await post(`/api/platform/team/${support.id}/password-link`, admin.cookie, { password: admin.password }, await proof(admin.cookie));
    const newToken = lastLinkToken();
    expect(newToken).not.toBe(oldToken);
    expect((await team(admin.cookie)).find((member) => member.id === support.id)).toMatchObject({ status: "active", pendingLink: { purpose: "reset" } });

    expect(json(await post("/api/platform/auth/password", undefined, { token: oldToken, password: "senha-nova-da-equipe-1" })).code).toBe("PLATFORM_LINK_INVALID");
    expect((await post("/api/platform/auth/password", undefined, { token: newToken, password: "senha-nova-da-equipe-1" })).statusCode).toBe(200);
    expect((await get("/api/platform/me", support.cookie)).statusCode).toBe(401);
    expect((await platformLogin(app, support.email, support.password)).cookie).toBeUndefined();
    expect((await platformLogin(app, support.email, "senha-nova-da-equipe-1")).cookie).toBeTruthy();
  });

  it("link vencido ou de conta sem acesso não vale; convite vencido aparece para reenviar", async () => {
    const admin = await staff("ADMIN");
    await post("/api/platform/team", admin.cookie, { email: "convite@equipe.com", role: "SUPPORT", password: admin.password }, await proof(admin.cookie));
    const token = lastLinkToken();
    await prisma.platformPasswordLink.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(json(await post("/api/platform/auth/password", undefined, { token, password: "frase-longa-qualquer" })).code).toBe("PLATFORM_LINK_INVALID");
    const invited = (await team(admin.cookie)).find((member) => member.email === "convite@equipe.com")!;
    expect(invited).toMatchObject({ status: "invite_expired", pendingLink: null });

    const resent = await post(`/api/platform/team/${invited.id}/password-link`, admin.cookie, { password: admin.password }, await proof(admin.cookie));
    expect(json(resent)).toMatchObject({ purpose: "invite", emailSent: true });
    const fresh = lastLinkToken();
    await post(`/api/platform/team/${invited.id}/disable`, admin.cookie, { reason: "convite errado", password: admin.password }, await proof(admin.cookie));
    expect(json(await post("/api/platform/auth/password", undefined, { token: fresh, password: "frase-longa-qualquer" })).code).toBe("PLATFORM_LINK_INVALID");
    const back = await post(`/api/platform/team/${invited.id}/enable`, admin.cookie, { reason: "era o certo", password: admin.password }, await proof(admin.cookie));
    expect(json(back)).toEqual({ ok: true, needsLink: true });
  });
});
