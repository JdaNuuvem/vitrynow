import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@meucardapio/db";
import { sendMfaCodeEmail } from "../src/lib/email";
import { mfaEnforced } from "../src/lib/mfa";
import { resolveSubscription } from "../src/lib/subscription";
import { clearStoreOriginCache, publicStoreSlugOf, storeOriginAllowed } from "../src/lib/storeOrigins";
import { login, makeApp, registerStore, resetDb } from "./helpers";

vi.mock("../src/lib/email", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/lib/email")>()),
  sendMfaCodeEmail: vi.fn(async () => true),
}));

const DAY = 24 * 60 * 60 * 1000;

describe("A7: confirmação por código liga sozinha com e-mail configurado", () => {
  afterEach(() => vi.unstubAllEnvs());
  it.each([
    [undefined, "", false],
    [undefined, "re_chave", true],
    ["true", "", true],
    ["false", "re_chave", false],
  ])("MFA_ENFORCED=%s, RESEND_API_KEY=%s ⇒ %s", (flag, key, expected) => {
    if (flag === undefined) vi.stubEnv("MFA_ENFORCED", undefined as unknown as string);
    else vi.stubEnv("MFA_ENFORCED", flag);
    vi.stubEnv("RESEND_API_KEY", key);
    expect(mfaEnforced()).toBe(expected);
  });
});

describe("A20: motivo da faixa do plano", () => {
  const now = new Date("2026-12-15T12:00:00Z");
  const sub = (status: "TRIAL" | "ACTIVE" | "CANCELED", currentPeriodEnd: Date | null) =>
    ({ id: "s", storeId: "x", status, planId: null, plan: null, trialEndsAt: new Date(now.getTime() - DAY), currentPeriodEnd, canceledAt: null, createdAt: now, updatedAt: now }) as never;
  it.each([
    ["TRIAL", null, "trial_expired"],
    ["ACTIVE", new Date(now.getTime() - DAY), "paid_expired"],
    ["ACTIVE", new Date(now.getTime() + DAY), "active"],
    ["CANCELED", new Date(now.getTime() + 5 * DAY), "canceled_until"],
    ["CANCELED", new Date(now.getTime() - DAY), "paid_expired"],
    ["CANCELED", null, "trial_expired"],
  ] as const)("%s com período %s ⇒ %s", (status, end, reason) => {
    expect(resolveSubscription(sub(status, end), now).reason).toBe(reason);
  });
});

describe("A1: domínio próprio verificado fala com as rotas públicas da MESMA loja", () => {
  it("só /stores/:slug/... é rota pública", () => {
    expect(publicStoreSlugOf("/stores/ramen/orders")).toBe("ramen");
    expect(publicStoreSlugOf("/api/orders")).toBeNull();
  });
});

describe("A1/A23/A33/A34 pela API", () => {
  let app: ReturnType<typeof makeApp>;
  beforeEach(async () => {
    vi.mocked(sendMfaCodeEmail).mockClear();
    app = makeApp();
    await app.ready();
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    clearStoreOriginCache();
    await app.close();
    await resetDb();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("A1: CORS abre para domínio VERIFICADO da loja do slug; pendente, outra loja e rota de painel ficam fechados", async () => {
    const a = await registerStore(app);
    const b = await registerStore(app);
    const storeA = await prisma.store.findUniqueOrThrow({ where: { slug: a.credentials.slug } });
    await prisma.storeDomain.create({ data: { storeId: storeA.id, host: "cardapio.lojaa.com.br", token: "t1", status: "VERIFIED", verifiedAt: new Date() } });
    await prisma.storeDomain.create({ data: { storeId: storeA.id, host: "pendente.lojaa.com.br", token: "t2" } });
    const preflight = (origin: string, url: string) =>
      app.inject({ method: "OPTIONS", url, headers: { origin, "access-control-request-method": "POST", "access-control-request-headers": "content-type" } });

    const ok = await preflight("https://cardapio.lojaa.com.br", `/stores/${a.credentials.slug}/orders`);
    expect(ok.headers["access-control-allow-origin"]).toBe("https://cardapio.lojaa.com.br");
    for (const [origin, url] of [
      ["https://pendente.lojaa.com.br", `/stores/${a.credentials.slug}/orders`],
      ["https://cardapio.lojaa.com.br", `/stores/${b.credentials.slug}/orders`],
      ["https://cardapio.lojaa.com.br", "/api/orders"],
    ]) {
      const res = await preflight(origin, url);
      expect(res.headers["access-control-allow-origin"]).not.toBe(origin);
    }
    expect(await storeOriginAllowed("https://cardapio.lojaa.com.br:8443", `/stores/${a.credentials.slug}/menu`)).toBe(false);
  });

  it("A1: subdomínio da plataforma da própria loja também passa", async () => {
    vi.stubEnv("PLATFORM_SUBDOMAIN_BASE", "vitrynow.com.br");
    expect(await storeOriginAllowed("https://ramen.vitrynow.com.br", "/stores/ramen/menu")).toBe(true);
    expect(await storeOriginAllowed("https://sushi.vitrynow.com.br", "/stores/ramen/menu")).toBe(false);
  });

  it("A34: código que não saiu responde 503 EMAIL_NOT_SENT (loja e plataforma usam a mesma regra)", async () => {
    const { cookie } = await registerStore(app);
    vi.mocked(sendMfaCodeEmail).mockResolvedValueOnce(false);
    const res = await app.inject({ method: "POST", url: "/api/mfa/challenge", headers: { cookie: cookie! }, payload: { purpose: "change_password" } });
    expect(res.statusCode).toBe(503);
    expect(JSON.parse(res.body).code).toBe("EMAIL_NOT_SENT");
  });

  it("A23: cadastro, entrada, convite, troca de senha, sair de todas e sair entram na auditoria (esperando a gravação)", async () => {
    const { cookie, credentials } = await registerStore(app);
    const store = await prisma.store.findUniqueOrThrow({ where: { slug: credentials.slug } });
    const entered = await login(app, credentials.email, credentials.password);
    expect(entered.response.statusCode).toBe(200);
    const invite = await app.inject({ method: "POST", url: "/api/users", headers: { cookie: cookie! }, payload: { email: "func@teste.com", password: "senha12345" } });
    expect(invite.statusCode).toBe(201);
    const changed = await app.inject({ method: "POST", url: "/auth/change-password", headers: { cookie: cookie! }, payload: { currentPassword: credentials.password, newPassword: "novasenha456" } });
    expect(changed.statusCode).toBe(200);
    const fresh = (changed.headers["set-cookie"] as string).split(";")[0];
    const all = await app.inject({ method: "POST", url: "/auth/logout-all", headers: { cookie: fresh } });
    const last = (all.headers["set-cookie"] as string).split(";")[0];
    await app.inject({ method: "POST", url: "/auth/logout", headers: { cookie: last } });

    const actions = (await prisma.auditLog.findMany({ where: { storeId: store.id }, select: { action: true } })).map((r) => r.action);
    for (const action of ["store.register", "auth.login", "user.invite", "user.password_changed", "auth.logout_all", "auth.logout"]) expect(actions).toContain(action);
    const inviteRow = await prisma.auditLog.findFirstOrThrow({ where: { storeId: store.id, action: "user.invite" } });
    expect(JSON.stringify(inviteRow.metadata)).not.toContain("senha12345");
  });

  it("A33: loja suspensa pela plataforma ainda paga, troca senha e sai de todas; o resto segue só leitura", async () => {
    const { cookie, credentials } = await registerStore(app);
    await prisma.store.update({ where: { slug: credentials.slug }, data: { platformSuspendedAt: new Date() } });
    const blocked = await app.inject({ method: "POST", url: "/api/users", headers: { cookie: cookie! }, payload: { email: "x@teste.com", password: "senha12345" } });
    expect(JSON.parse(blocked.body).code).toBe("STORE_SUSPENDED");
    const checkout = await app.inject({ method: "POST", url: "/api/store/subscription/checkout", headers: { cookie: cookie! }, payload: { planCode: "PRO" } });
    expect(checkout.statusCode).not.toBe(403);
    const changed = await app.inject({ method: "POST", url: "/auth/change-password", headers: { cookie: cookie! }, payload: { currentPassword: credentials.password, newPassword: "novasenha456" } });
    expect(changed.statusCode).toBe(200);
    const fresh = (changed.headers["set-cookie"] as string).split(";")[0];
    const all = await app.inject({ method: "POST", url: "/auth/logout-all", headers: { cookie: fresh } });
    expect(all.statusCode).toBe(200);
    const last = (all.headers["set-cookie"] as string).split(";")[0];
    const view = await app.inject({ method: "GET", url: "/api/store/subscription", headers: { cookie: last } });
    expect(JSON.parse(view.body).subscription.platformSuspended).toBe(true);
  });
});
