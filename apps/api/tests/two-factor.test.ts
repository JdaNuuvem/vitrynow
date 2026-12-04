// Verificação em duas etapas na entrada do painel (app autenticador ou e-mail) + e-mails da conta (boas-vindas, avisos).
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { FakeEmailSender, getEmailSender, setEmailSender } from "../src/lib/emailSender";
import { base32Decode, base32Encode, otpauthUrl, stepAt, totpCode, verifyTotp } from "../src/lib/totp";
import { emailLayout } from "../src/lib/emailLayout";
import { makeApp, registerStore, resetDb } from "./helpers";

const json = (r: { body: string }) => JSON.parse(r.body);
const cookieOf = (r: { headers: Record<string, unknown> }) => String(r.headers["set-cookie"] ?? "").split(";")[0];

describe("código do app (TOTP, RFC 6238)", () => {
  const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890", "ascii"));
  it("bate com os vetores oficiais da RFC (SHA-1, 8 dígitos)", () => {
    expect(RFC_SECRET).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(totpCode(RFC_SECRET, stepAt(59_000), 8)).toBe("94287082");
    expect(totpCode(RFC_SECRET, stepAt(1_111_111_109_000), 8)).toBe("07081804");
    expect(totpCode(RFC_SECRET, stepAt(1_234_567_890_000), 8)).toBe("89005924");
    expect(totpCode(RFC_SECRET, stepAt(20_000_000_000_000), 8)).toBe("65353130");
  });
  it("base32 vai e volta; aceita o intervalo vizinho; recusa o já usado", () => {
    expect(base32Decode("gezd gnbv-gy3t qojq gezd gnbv gy3t qojq").toString("ascii")).toBe("12345678901234567890");
    const now = 1_700_000_000_000;
    const step = stepAt(now);
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step), now)).toBe(step);
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 1), now)).toBe(step - 1);
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step + 2), now)).toBeNull();
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step), now, step)).toBeNull(); // replay
    expect(verifyTotp(RFC_SECRET, "12345", now)).toBeNull();
  });
  it("o QR leva o nome Vitry e a conta", () => {
    expect(otpauthUrl("Vitry", "dono@loja.com", "ABC")).toBe("otpauth://totp/Vitry%3Adono%40loja.com?secret=ABC&issuer=Vitry&algorithm=SHA1&digits=6&period=30");
  });
  it("e-mail na moldura Vitry, sem embrulhar duas vezes", () => {
    const html = emailLayout("<p>oi</p>");
    expect(html).toContain("Vitry");
    expect(emailLayout(html)).toBe(html);
  });
});

describe("verificação em duas etapas: rotas", () => {
  let app: ReturnType<typeof makeApp>;
  let fake: FakeEmailSender;
  beforeEach(async () => {
    fake = new FakeEmailSender();
    setEmailSender(fake);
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

  const codeIn = (to: string) => /<b>(\d{6})<\/b>/.exec(fake.last(to)?.html ?? "")?.[1] ?? "";
  const login = (email: string, password: string) => app.inject({ method: "POST", url: "/auth/login", payload: { email, password } });
  const second = (payload: object) => app.inject({ method: "POST", url: "/auth/login/2fa", payload });
  const post = (cookie: string, url: string, payload: object = {}) => app.inject({ method: "POST", url, headers: { cookie }, payload });

  async function withApp() {
    const r = await registerStore(app);
    const { email, password } = r.credentials;
    let cookie = r.cookie!;
    const start = await post(cookie, "/api/account/2fa/app/start", { password });
    expect(start.statusCode).toBe(200);
    const { secret, otpauthUrl: url } = json(start);
    expect(url).toContain("issuer=Vitry");
    const step = stepAt(Date.now());
    const confirm = await post(cookie, "/api/account/2fa/app/confirm", { code: totpCode(secret, step) });
    expect(confirm.statusCode).toBe(200);
    cookie = cookieOf(confirm);
    return { email, password, secret, step, cookie, recoveryCodes: json(confirm).recoveryCodes as string[], storeId: json(r.response).store.id as string };
  }

  it("cadastro manda as boas-vindas; o dono sem verificação recebe o convite no Início", async () => {
    const r = await registerStore(app);
    const welcome = fake.last(r.credentials.email);
    expect(fake.outbox.some((m) => m.to === r.credentials.email && m.subject === "Sua loja foi criada — Vitry")).toBe(true);
    expect(welcome).toBeTruthy();
    const check = json(await app.inject({ method: "GET", url: "/api/setup-check", headers: { cookie: r.cookie! } }));
    expect(check.issues.map((i: { id: string }) => i.id)).toContain("TWO_FACTOR_OFF");
  });

  it("app: liga com senha + código, mostra 10 códigos, avisa por e-mail; entrar pede o código; replay recusado", async () => {
    const r = await registerStore(app);
    const wrong = await post(r.cookie!, "/api/account/2fa/app/start", { password: "errada-errada" });
    expect(wrong.statusCode).toBe(403);
    expect(json(wrong).code).toBe("REAUTH_FAILED");
    await resetDb();

    const { email, password, secret, step, cookie, recoveryCodes } = await withApp();
    expect(recoveryCodes).toHaveLength(10);
    expect(recoveryCodes[0]).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(fake.outbox.some((m) => m.to === email && m.subject.startsWith("Verificação em duas etapas ligada"))).toBe(true);
    const status = json(await app.inject({ method: "GET", url: "/api/account/2fa", headers: { cookie } }));
    expect(status).toMatchObject({ method: "APP", recoveryCodesLeft: 10 });
    const check = json(await app.inject({ method: "GET", url: "/api/setup-check", headers: { cookie } }));
    expect(check.issues.map((i: { id: string }) => i.id)).not.toContain("TWO_FACTOR_OFF");

    const first = await login(email, password);
    expect(first.statusCode).toBe(200);
    expect(first.headers["set-cookie"]).toBeUndefined(); // a senha sozinha não abre sessão
    const pending = json(first);
    expect(pending).toMatchObject({ twoFactorRequired: true, method: "APP", emailSent: false });
    // o código usado para ligar não serve de novo
    expect((await second({ kind: "code", ticket: pending.ticket, code: totpCode(secret, step) })).statusCode).toBe(401);
    const ok = await second({ kind: "code", ticket: pending.ticket, code: totpCode(secret, step + 1) });
    expect(ok.statusCode).toBe(200);
    const me = await app.inject({ method: "GET", url: "/auth/me", headers: { cookie: cookieOf(ok) } });
    expect(me.statusCode).toBe(200);
    // ticket é de uso único
    expect((await second({ kind: "code", ticket: pending.ticket, code: totpCode(secret, step + 1) })).statusCode).toBe(401);
  });

  it("código de recuperação entra uma vez e avisa por e-mail; reserva por e-mail com espera de 1 minuto", async () => {
    const { email, password, recoveryCodes } = await withApp();
    const t1 = json(await login(email, password)).ticket;
    const rec = await second({ kind: "recovery", ticket: t1, code: recoveryCodes[0].toLowerCase().replace("-", " ") });
    expect(rec.statusCode).toBe(200);
    expect(fake.last(email)?.subject).toBe("Código de recuperação usado — Vitry");
    const t2 = json(await login(email, password)).ticket;
    expect((await second({ kind: "recovery", ticket: t2, code: recoveryCodes[0] })).statusCode).toBe(401);

    const sent = await app.inject({ method: "POST", url: "/auth/login/2fa/email", payload: { ticket: t2 } });
    expect(sent.statusCode).toBe(200);
    expect(json(sent).sent).toBe(true);
    const again = await app.inject({ method: "POST", url: "/auth/login/2fa/email", payload: { ticket: t2 } });
    expect(again.statusCode).toBe(429);
    expect(json(again).code).toBe("TWO_FACTOR_EMAIL_WAIT");
    expect((await second({ kind: "code", ticket: t2, code: codeIn(email) })).statusCode).toBe(200);
  });

  it("5 códigos errados trancam o ticket; 10 na conta trancam a segunda etapa (mesmo com ticket novo)", async () => {
    const { email, password } = await withApp();
    const t1 = json(await login(email, password)).ticket;
    const codes: number[] = [];
    for (let i = 0; i < 5; i += 1) codes.push((await second({ kind: "code", ticket: t1, code: "000000" })).statusCode);
    expect(codes).toEqual([401, 401, 401, 401, 429]);
    const t2 = json(await login(email, password)).ticket;
    for (let i = 0; i < 5; i += 1) await second({ kind: "code", ticket: t2, code: "000000" });
    const t3 = json(await login(email, password)).ticket;
    const locked = await app.inject({ method: "POST", url: "/auth/login/2fa/email", payload: { ticket: t3 } });
    expect(locked.statusCode).toBe(429);
    expect(json(locked).code).toBe("TWO_FACTOR_LOCKED");
  });

  it("e-mail: liga com o código do e-mail; a entrada já manda o código; desligar pede a senha e avisa", async () => {
    const r = await registerStore(app);
    const { email, password } = r.credentials;
    const start = await post(r.cookie!, "/api/account/2fa/email/start", { password });
    expect(start.statusCode).toBe(200);
    expect((await post(r.cookie!, "/api/account/2fa/email/confirm", { challengeId: json(start).challengeId, code: "000000" })).statusCode).toBe(400);
    const on = await post(r.cookie!, "/api/account/2fa/email/confirm", { challengeId: json(start).challengeId, code: codeIn(email) });
    expect(on.statusCode).toBe(200);
    expect(json(on).status.method).toBe("EMAIL");
    const cookie = cookieOf(on);
    // a sessão antiga caiu (outros aparelhos entram de novo, com o código)
    expect((await app.inject({ method: "GET", url: "/auth/me", headers: { cookie: r.cookie! } })).statusCode).toBe(401);

    const pending = json(await login(email, password));
    expect(pending).toMatchObject({ twoFactorRequired: true, method: "EMAIL", emailSent: true });
    expect((await second({ kind: "code", ticket: pending.ticket, code: codeIn(email) })).statusCode).toBe(200);

    expect((await post(cookie, "/api/account/2fa/disable", { password: "errada-errada" })).statusCode).toBe(403);
    const off = await post(cookie, "/api/account/2fa/disable", { password });
    expect(json(off)).toMatchObject({ method: null, recoveryCodesLeft: 0 });
    expect(fake.last(email)?.subject).toBe("Verificação em duas etapas desligada — Vitry");
    expect(json(await login(email, password))).toEqual({ ok: true });
    const audit = await prisma.auditLog.findMany({ where: { action: { startsWith: "user.two_factor" } }, select: { action: true } });
    expect(audit.map((a) => a.action).sort()).toEqual(["user.two_factor_off", "user.two_factor_on"]);
  });

  it("segredo do app fica cifrado no banco; códigos novos invalidam os antigos", async () => {
    const { email, password, secret, cookie, recoveryCodes } = await withApp();
    const row = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(row.totpSecret).toMatch(/^v1\./);
    expect(row.totpSecret).not.toContain(secret);
    const fresh = await post(cookie, "/api/account/2fa/recovery-codes", { password });
    expect(fresh.statusCode).toBe(200);
    expect(json(fresh).recoveryCodes).toHaveLength(10);
    const t = json(await login(email, password)).ticket;
    expect((await second({ kind: "recovery", ticket: t, code: recoveryCodes[1] })).statusCode).toBe(401);
    expect((await second({ kind: "recovery", ticket: t, code: json(fresh).recoveryCodes[0] })).statusCode).toBe(200);
  });
});
