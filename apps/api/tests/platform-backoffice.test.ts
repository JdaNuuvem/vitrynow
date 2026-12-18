import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@meucardapio/db";
import { sendCreditChangeEmail, sendMfaCodeEmail } from "../src/lib/email";
import { openPlatformTotp, sealPlatformTotp } from "../src/lib/platformTwoFactor";
import { stepAt, totpCode } from "../src/lib/totp";
import { createPlatformAdmin, makeApp, platformCreditProof, platformLogin, platformTotpCode, registerStore, resetDb } from "./helpers";

vi.mock("../src/lib/email", () => ({
  sendPasswordResetEmail: vi.fn(),
  sendMfaCodeEmail: vi.fn(),
  sendLoginAlertEmail: vi.fn(),
  sendPaymentReconnectEmail: vi.fn(),
  sendCreditChangeEmail: vi.fn(async () => {}),
}));

// Cada teste faz vários hashes bcrypt (cadastro, login da equipe, reautenticação): em máquina carregada passa de 15 s.
vi.setConfig({ testTimeout: 40_000 });

// API-25: back-office da plataforma (RN-BKO-01..04, CA-BKO-01..08) e concessão manual de créditos (ADR-0015 §3D, RN-CRE-02/06/09).
describe("back-office da plataforma", () => {
  let app: ReturnType<typeof makeApp>;

  beforeEach(async () => {
    vi.mocked(sendMfaCodeEmail).mockClear();
    vi.mocked(sendCreditChangeEmail).mockClear();
    app = makeApp();
    await app.ready();
  });
  afterEach(async () => {
    delete process.env.PLATFORM_ALERT_EMAIL;
    delete process.env.CREDIT_GRANT_MAX;
    await app.close();
    await resetDb();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  const json = (response: { body: string }) => JSON.parse(response.body);
  const get = (url: string, cookie: string) => app.inject({ method: "GET", url, headers: { cookie } });
  const post = (url: string, cookie: string, payload: unknown, headers: Record<string, string> = {}) =>
    app.inject({ method: "POST", url, headers: { cookie, ...headers }, payload: payload as never });

  async function staff(role: "ADMIN" | "SUPPORT" = "ADMIN") {
    const created = await createPlatformAdmin(role);
    const { cookie } = await platformLogin(app, created.email, created.password);
    return { ...created, cookie: cookie! };
  }
  async function newStore() {
    const { cookie, response } = await registerStore(app, { plan: "BASICO" });
    const storeId = json(response).store.id as string;
    return { cookie: cookie!, storeId, slug: json(response).store.slug as string };
  }

  describe("acesso (RN-BKO-01, CA-BKO-01)", () => {
    it("senha certa não abre sessão, nem o código do e-mail sozinho (falta o app); o código do e-mail é de uso único", async () => {
      const { email, password } = await createPlatformAdmin("SUPPORT");
      const step1 = await app.inject({ method: "POST", url: "/api/platform/auth/login", payload: { email, password } });
      expect(step1.statusCode).toBe(202);
      expect(step1.headers["set-cookie"]).toBeUndefined();
      const { challengeId } = json(step1);
      const sent = vi.mocked(sendMfaCodeEmail).mock.calls.at(-1)![0];
      expect(step1.body).not.toContain(sent.code);

      const wrong = sent.code === "000000" ? "111111" : "000000";
      const bad = await app.inject({ method: "POST", url: "/api/platform/auth/verify", payload: { challengeId, code: wrong } });
      expect(bad.statusCode).toBe(400);
      expect(bad.headers["set-cookie"]).toBeUndefined();

      const ok = await app.inject({ method: "POST", url: "/api/platform/auth/verify", payload: { challengeId, code: sent.code } });
      expect(ok.statusCode).toBe(200);
      expect(ok.headers["set-cookie"]).toBeUndefined();
      expect(json(ok).step).toBe("totp_setup");
      // o código é de uso único
      const again = await app.inject({ method: "POST", url: "/api/platform/auth/verify", payload: { challengeId, code: sent.code } });
      expect(again.statusCode).toBe(400);
    });

    it("senha errada, conta inexistente e conta desativada recebem a mesma resposta 401", async () => {
      const a = await createPlatformAdmin("SUPPORT");
      const off = await createPlatformAdmin("SUPPORT");
      await prisma.platformAdmin.update({ where: { id: off.admin.id }, data: { disabledAt: new Date() } });
      const attempts = [
        { email: a.email, password: "errada-errada-123" },
        { email: "naoexiste@plataforma.teste", password: a.password },
        { email: off.email, password: off.password },
      ];
      for (const payload of attempts) {
        const response = await app.inject({ method: "POST", url: "/api/platform/auth/login", payload });
        expect(response.statusCode).toBe(401);
        expect(json(response)).toEqual({ error: "credenciais inválidas" });
      }
      expect(sendMfaCodeEmail).not.toHaveBeenCalled();
    });

    it("usuário de loja não entra no back-office e a sessão da equipe não abre o painel da loja", async () => {
      const store = await newStore();
      const { cookie: staffCookie } = await staff("ADMIN");
      expect((await get("/api/platform/stores", store.cookie)).statusCode).toBe(401);
      expect((await app.inject({ method: "GET", url: "/api/platform/stores" })).statusCode).toBe(401);
      expect((await get("/api/notices", staffCookie.replace("mc_platform_session", "mc_session"))).statusCode).toBe(401);
      // login de loja com credencial de equipe também não existe
      const crossLogin = await app.inject({ method: "POST", url: "/auth/login", payload: { email: "equipe1@plataforma.teste", password: "senha-da-equipe-12345" } });
      expect(crossLogin.statusCode).toBe(401);
      // cookie de loja colocado no cookie da equipe: recusado
      const forged = store.cookie.replace("mc_session", "mc_platform_session");
      expect((await get("/api/platform/me", forged)).statusCode).toBe(401);
    });

    it("sair encerra a sessão: o cookie copiado deixa de valer", async () => {
      const { cookie } = await staff("SUPPORT");
      expect((await get("/api/platform/me", cookie)).statusCode).toBe(200);
      await post("/api/platform/auth/logout", cookie, {});
      expect((await get("/api/platform/me", cookie)).statusCode).toBe(401);
    });

    it("conta desativada perde a sessão na hora", async () => {
      const { cookie, admin } = await staff("SUPPORT");
      await prisma.platformAdmin.update({ where: { id: admin.id }, data: { disabledAt: new Date() } });
      expect((await get("/api/platform/me", cookie)).statusCode).toBe(401);
    });
  });

  // 13/12/2026: o back-office ficou aberto à internet; o app autenticador (TOTP) virou a terceira etapa OBRIGATÓRIA da entrada.
  describe("app autenticador da equipe (obrigatório)", () => {
    // IPs de origem diferentes: o limite por IP da rota (10/min) não interfere na contagem por conta.
    const LOCAL = "127.0.0.1";
    const OUTRA_ORIGEM = "10.9.0.2";
    const TERCEIRA_ORIGEM = "10.9.0.3";
    async function untilTotp(email: string, password: string, remoteAddress = LOCAL) {
      const step1 = await app.inject({ method: "POST", url: "/api/platform/auth/login", remoteAddress, payload: { email, password } });
      const code = vi.mocked(sendMfaCodeEmail).mock.calls.at(-1)![0].code;
      const step2 = await app.inject({ method: "POST", url: "/api/platform/auth/verify", remoteAddress, payload: { challengeId: json(step1).challengeId, code } });
      expect(step2.statusCode).toBe(200);
      expect(step2.headers["set-cookie"]).toBeUndefined();
      return json(step2) as { step: "totp" | "totp_setup"; ticket: string; secret?: string; otpauthUrl?: string };
    }
    const totp = (ticket: string, code: string, remoteAddress = LOCAL) =>
      app.inject({ method: "POST", url: "/api/platform/auth/totp", remoteAddress, payload: { ticket, code } });
    const wrongCode = (secret: string) => {
      const now = stepAt(Date.now());
      const valid = new Set([now - 1, now, now + 1].map((step) => totpCode(secret, step)));
      return ["000000", "111111", "222222", "333333"].find((code) => !valid.has(code))!;
    };

    it("primeira entrada mostra o QR (segredo cifrado no banco); código errado não entra; o primeiro código certo liga o app e abre a sessão", async () => {
      const { admin, email, password } = await createPlatformAdmin("SUPPORT");
      const setup = await untilTotp(email, password);
      expect(setup.step).toBe("totp_setup");
      expect(setup.secret).toMatch(/^[A-Z2-7]{32}$/);
      expect(decodeURIComponent(setup.otpauthUrl!)).toContain("totp/Vitry Plataforma:");
      let row = await prisma.platformAdmin.findUniqueOrThrow({ where: { id: admin.id } });
      expect(row.totpEnabledAt).toBeNull();
      expect(row.totpPendingSecret).not.toContain(setup.secret!);
      expect(openPlatformTotp(admin.id, row.totpPendingSecret!)).toBe(setup.secret);

      const bad = await totp(setup.ticket, wrongCode(setup.secret!));
      expect(bad.statusCode).toBe(401);
      expect(json(bad).code).toBe("PLATFORM_TOTP_INVALID");
      expect(bad.headers["set-cookie"]).toBeUndefined();

      const ok = await totp(setup.ticket, totpCode(setup.secret!, stepAt(Date.now())));
      expect(ok.statusCode).toBe(200);
      expect(json(ok)).toEqual({ ok: true, role: "SUPPORT" });
      expect(String(ok.headers["set-cookie"])).toContain("mc_platform_session");
      row = await prisma.platformAdmin.findUniqueOrThrow({ where: { id: admin.id } });
      expect(row.totpEnabledAt).not.toBeNull();
      expect(row.totpPendingSecret).toBeNull();
      expect(openPlatformTotp(admin.id, row.totpSecret!)).toBe(setup.secret);
      const actions = (await prisma.platformAuditLog.findMany({ where: { adminId: admin.id }, orderBy: { createdAt: "asc" } })).map((log) => log.action);
      expect(actions).toEqual(["platform.totp_enabled", "platform.login"]);

      // o ticket é de uso único
      const again = await totp(setup.ticket, totpCode(setup.secret!, stepAt(Date.now()) + 1));
      expect(again.statusCode).toBe(401);
      expect(json(again).code).toBe("TWO_FACTOR_TICKET_EXPIRED");
    });

    it("com o app ligado, a entrada seguinte não mostra QR e recusa o código já usado (replay)", async () => {
      const { admin, email, password } = await createPlatformAdmin("ADMIN");
      const first = await platformLogin(app, email, password);
      expect(first.step3!.statusCode).toBe(200);
      const next = await untilTotp(email, password);
      expect(next).toEqual({ step: "totp", ticket: expect.any(String) });

      const row = await prisma.platformAdmin.findUniqueOrThrow({ where: { id: admin.id } });
      const replay = await totp(next.ticket, totpCode(first.secret!, row.totpLastStep!));
      expect(replay.statusCode).toBe(401);
      expect(json(replay).code).toBe("PLATFORM_TOTP_INVALID");
      const ok = await totp(next.ticket, await platformTotpCode(admin.id, first.secret!));
      expect(ok.statusCode).toBe(200);
      expect(json(ok).role).toBe("ADMIN");
    });

    it("QR lido e não confirmado: a entrada seguinte devolve o MESMO segredo (não obriga a ler outro QR)", async () => {
      const { email, password } = await createPlatformAdmin("SUPPORT");
      const a = await untilTotp(email, password);
      const b = await untilTotp(email, password);
      expect(b.step).toBe("totp_setup");
      expect(b.secret).toBe(a.secret);
      expect(b.ticket).not.toBe(a.ticket);
    });

    it("5 códigos errados trancam o ticket; 10 na conta em 15 min trancam até um ticket novo", async () => {
      const { email, password } = await createPlatformAdmin("SUPPORT");
      const setup = await untilTotp(email, password);
      const wrong = wrongCode(setup.secret!);
      for (let i = 1; i <= 4; i += 1) expect((await totp(setup.ticket, wrong)).statusCode).toBe(401);
      const fifth = await totp(setup.ticket, wrong);
      expect(fifth.statusCode).toBe(429);
      expect(json(fifth).code).toBe("TWO_FACTOR_LOCKED");
      expect((await totp(setup.ticket, totpCode(setup.secret!, stepAt(Date.now())))).statusCode).toBe(429);

      // mais 5 errados num ticket novo somam 10 na conta
      const second = await untilTotp(email, password, OUTRA_ORIGEM);
      for (let i = 1; i <= 5; i += 1) await totp(second.ticket, wrong, OUTRA_ORIGEM);
      const third = await untilTotp(email, password, TERCEIRA_ORIGEM);
      const locked = await totp(third.ticket, totpCode(setup.secret!, stepAt(Date.now())), TERCEIRA_ORIGEM);
      expect(locked.statusCode).toBe(429);
      expect(json(locked).code).toBe("TWO_FACTOR_LOCKED");
      expect(locked.headers["set-cookie"]).toBeUndefined();
    });

    it("ticket inventado, ticket de conta desativada e app zerado no meio da entrada não abrem sessão", async () => {
      const invented = await totp("pt_" + "x".repeat(43), "123456");
      expect(invented.statusCode).toBe(401);
      expect(json(invented).code).toBe("TWO_FACTOR_TICKET_EXPIRED");

      const { admin, email, password } = await createPlatformAdmin("SUPPORT");
      const setup = await untilTotp(email, password);
      await prisma.platformAdmin.update({ where: { id: admin.id }, data: { totpPendingSecret: null } });
      expect((await totp(setup.ticket, totpCode(setup.secret!, stepAt(Date.now())))).statusCode).toBe(401);

      const again = await untilTotp(email, password);
      await prisma.platformAdmin.update({ where: { id: admin.id }, data: { disabledAt: new Date() } });
      const off = await totp(again.ticket, totpCode(again.secret!, stepAt(Date.now())));
      expect(off.statusCode).toBe(401);
      expect(off.headers["set-cookie"]).toBeUndefined();
    });

    it("o segredo cifrado de uma conta não decifra em outra (AAD por conta)", async () => {
      const a = await createPlatformAdmin("SUPPORT");
      const b = await createPlatformAdmin("SUPPORT");
      const plain = "ABCD".repeat(8);
      const sealed = sealPlatformTotp(a.admin.id, plain);
      expect(openPlatformTotp(a.admin.id, sealed)).toBe(plain);
      expect(() => openPlatformTotp(b.admin.id, sealed)).toThrow();
    });
  });

  describe("lojas (RN-BKO-02/03/04, CA-BKO-04/08)", () => {
    it("lista com busca, plano/assinatura e sem segredo nem dado de cliente; a leitura fica auditada", async () => {
      const a = await newStore();
      const b = await newStore();
      await prisma.store.update({ where: { id: a.storeId }, data: { name: "Pizzaria do Zé" } });
      const { cookie, admin } = await staff("SUPPORT");

      const all = json(await get("/api/platform/stores", cookie));
      expect(all.total).toBe(2);
      const found = json(await get("/api/platform/stores?q=pizzaria", cookie));
      expect(found.stores.map((s: { id: string }) => s.id)).toEqual([a.storeId]);
      expect(found.stores[0]).toMatchObject({ ownerEmail: expect.stringContaining("@teste.com"), suspended: false, paymentConnected: true, printerOnline: false, lastOrderAt: null });
      expect(found.stores[0].subscription.state).toBe("trial");
      const byEmail = json(await get(`/api/platform/stores?q=${encodeURIComponent(all.stores.find((s: { id: string }) => s.id === b.storeId).ownerEmail)}`, cookie));
      expect(byEmail.stores.map((s: { id: string }) => s.id)).toEqual([b.storeId]);

      const raw = JSON.stringify(all);
      for (const forbidden of ["passwordHash", "accessToken", "refreshToken", "tokenHash", "secret", "$2b$"]) expect(raw).not.toContain(forbidden);
      const rows = await prisma.platformAuditLog.findMany({ where: { adminId: admin.id, action: "stores.list" } });
      expect(rows.length).toBe(3);
      expect(JSON.stringify(rows)).not.toContain("pizzaria"); // a busca em si não vai para o rastro
    });

    it("detalhe: assinatura, pagamentos da assinatura e saldo; 404 para loja inexistente; auditoria da leitura", async () => {
      const s = await newStore();
      const { cookie, admin } = await staff("SUPPORT");
      const detail = await get(`/api/platform/stores/${s.storeId}`, cookie);
      expect(detail.statusCode).toBe(200);
      const body = json(detail);
      expect(body.store).toMatchObject({ id: s.storeId, suspended: false, paymentStatus: "CONNECTED" });
      expect(body.subscription.status).toBe("TRIAL");
      expect(body.creditBalance).toBe(0);
      for (const forbidden of ["passwordHash", "accessToken", "refreshToken", "pixQrCode", "tokenHash"]) expect(detail.body).not.toContain(forbidden);
      expect((await prisma.platformAuditLog.findMany({ where: { adminId: admin.id, storeId: s.storeId, action: "store.view" } })).length).toBe(1);
      expect((await get("/api/platform/stores/inexistente", cookie)).statusCode).toBe(404);
    });
  });

  describe("suspender e reativar (CA-BKO-05)", () => {
    it("exige motivo; suspensa fica somente leitura no painel, recusa pedidos e a reativação volta na hora", async () => {
      const s = await newStore();
      const { cookie, admin } = await staff("SUPPORT");

      expect((await post(`/api/platform/stores/${s.storeId}/suspend`, cookie, {})).statusCode).toBe(400);
      expect((await post(`/api/platform/stores/${s.storeId}/suspend`, cookie, { reason: "abc" })).statusCode).toBe(400);
      expect((await post(`/api/platform/stores/${s.storeId}/suspend`, cookie, { reason: "fraude confirmada" })).statusCode).toBe(200);
      expect((await post(`/api/platform/stores/${s.storeId}/suspend`, cookie, { reason: "fraude confirmada" })).statusCode).toBe(409);

      // painel: leitura continua, escrita é recusada
      expect((await get("/api/notices", s.cookie)).statusCode).toBe(200);
      const write = await post("/api/store/settings", s.cookie, {});
      expect(write.statusCode).toBe(403);
      expect(json(write).code).toBe("STORE_SUSPENDED");
      // cardápio público: não aceita pedido
      const menu = json(await app.inject({ method: "GET", url: `/stores/${s.slug}/menu` }));
      expect(menu.store.acceptingOrders).toBe(false);
      const order = await app.inject({ method: "POST", url: `/stores/${s.slug}/orders`, payload: {} });
      expect(order.statusCode).toBe(409);
      expect(json(order).code).toBe("STORE_SUSPENDED");

      expect((await post(`/api/platform/stores/${s.storeId}/reactivate`, cookie, { reason: "regularizado" })).statusCode).toBe(200);
      expect((await post(`/api/platform/stores/${s.storeId}/reactivate`, cookie, { reason: "regularizado" })).statusCode).toBe(409);
      expect((await post("/auth/logout-all", s.cookie, {})).statusCode).toBe(200);

      const actions = (await prisma.platformAuditLog.findMany({ where: { adminId: admin.id, storeId: s.storeId }, orderBy: { createdAt: "asc" } })).map((r) => [r.action, r.reason]);
      expect(actions).toEqual([["store.suspend", "fraude confirmada"], ["store.reactivate", "regularizado"]]);
    });

    it("suspender uma loja não afeta a outra (isolamento)", async () => {
      const a = await newStore();
      const b = await newStore();
      const { cookie } = await staff("SUPPORT");
      await post(`/api/platform/stores/${a.storeId}/suspend`, cookie, { reason: "motivo válido" });
      expect(json(await get("/api/platform/stores?availability=suspended", cookie)).stores.map((store: { id: string }) => store.id)).toEqual([a.storeId]);
      expect(json(await get("/api/platform/stores?availability=available", cookie)).stores.map((store: { id: string }) => store.id)).toEqual([b.storeId]);
      expect((await post("/auth/logout-all", b.cookie, {})).statusCode).toBe(200);
      const menuB = json(await app.inject({ method: "GET", url: `/stores/${b.slug}/menu` }));
      expect(menuB.store.acceptingOrders).toBe(true);
    });
  });

  describe("estender o trial (CA-BKO-02)", () => {
    it("acumula dias quando duas solicitações são confirmadas em paralelo", async () => {
      const store = await newStore();
      const { cookie } = await staff("SUPPORT");
      const before = await prisma.subscription.findUniqueOrThrow({ where: { storeId: store.storeId } });
      const responses = await Promise.all([2, 3].map((days) => post(`/api/platform/stores/${store.storeId}/extend-trial`, cookie, { days, reason: "pedido do lojista" })));
      expect(responses.map((response) => response.statusCode)).toEqual([200, 200]);
      const after = await prisma.subscription.findUniqueOrThrow({ where: { storeId: store.storeId } });
      expect(after.trialEndsAt.getTime() - before.trialEndsAt.getTime()).toBe(5 * 24 * 60 * 60 * 1000);
    });

    it("sem motivo é recusado; com motivo muda o fim do trial e grava auditoria; fora do trial é 409", async () => {
      const s = await newStore();
      const { cookie, admin } = await staff("SUPPORT");
      const before = (await prisma.subscription.findUniqueOrThrow({ where: { storeId: s.storeId } })).trialEndsAt;

      expect((await post(`/api/platform/stores/${s.storeId}/extend-trial`, cookie, { days: 7 })).statusCode).toBe(400);
      expect((await post(`/api/platform/stores/${s.storeId}/extend-trial`, cookie, { days: 0, reason: "cliente pediu" })).statusCode).toBe(400);
      const ok = await post(`/api/platform/stores/${s.storeId}/extend-trial`, cookie, { days: 7, reason: "cliente pediu mais tempo" });
      expect(ok.statusCode).toBe(200);
      const after = (await prisma.subscription.findUniqueOrThrow({ where: { storeId: s.storeId } })).trialEndsAt;
      expect(after.getTime() - before.getTime()).toBe(7 * 24 * 3600 * 1000);
      const audit = await prisma.platformAuditLog.findFirstOrThrow({ where: { adminId: admin.id, action: "subscription.extend_trial" } });
      expect(audit.reason).toBe("cliente pediu mais tempo");
      expect(audit.storeId).toBe(s.storeId);

      await prisma.subscription.update({ where: { storeId: s.storeId }, data: { status: "ACTIVE" } });
      expect((await post(`/api/platform/stores/${s.storeId}/extend-trial`, cookie, { days: 7, reason: "cliente pediu mais tempo" })).statusCode).toBe(409);
    });
  });

  describe("créditos: concessão manual (ADR-0015 §3D)", () => {
    const grant = (storeId: string, cookie: string, proof: string | undefined, over: Record<string, unknown> = {}, password = "senha-da-equipe-12345") =>
      post(
        `/api/platform/stores/${storeId}/credits`,
        cookie,
        { reason: "PURCHASE", credits: 10, note: "Pix recebido do lojista", externalRef: "PIX-2026-0001", idempotencyKey: `k-${Math.random().toString(36).slice(2)}`, password, ...over },
        proof ? { "x-mfa-challenge": proof } : {},
      );

    it("só ADMIN concede; SUPPORT recebe 403 e nada é lançado", async () => {
      const s = await newStore();
      const { cookie } = await staff("SUPPORT");
      const response = await grant(s.storeId, cookie, undefined);
      expect(response.statusCode).toBe(403);
      expect(json(response).code).toBe("PLATFORM_ROLE_REQUIRED");
      expect((await post("/api/platform/mfa/challenge", cookie, { purpose: "platform_credit_grant" })).statusCode).toBe(403);
      expect(await prisma.aiCreditLedger.count()).toBe(0);
    });

    it("exige reautenticação: sem comprovante MFA → 403 MFA_REQUIRED; senha errada → 403 REAUTH_FAILED", async () => {
      const s = await newStore();
      const { cookie } = await staff("ADMIN");
      const noProof = await grant(s.storeId, cookie, undefined);
      expect(noProof.statusCode).toBe(403);
      expect(json(noProof).code).toBe("MFA_REQUIRED");
      const proof = await platformCreditProof(app, cookie);
      const badPass = await grant(s.storeId, cookie, proof, {}, "senha-errada-123456");
      expect(badPass.statusCode).toBe(403);
      expect(json(badPass).code).toBe("REAUTH_FAILED");
      expect(await prisma.aiCreditLedger.count()).toBe(0);
    });

    it("caminho feliz: grava quem, quanto, motivo e referência; saldo = soma; preço opcional; comprovante é de uso único; avisa o OWNER", async () => {
      process.env.PLATFORM_ALERT_EMAIL = "responsavel@plataforma.teste";
      const s = await newStore();
      const { cookie, admin } = await staff("ADMIN");
      const proof = await platformCreditProof(app, cookie);
      const first = await grant(s.storeId, cookie, proof, { priceCents: 1500 });
      expect(first.statusCode).toBe(201);
      expect(json(first).entry).toMatchObject({ delta: 10, reason: "PURCHASE", note: "Pix recebido do lojista", externalRef: "PIX-2026-0001", priceCents: 1500, actorAdminId: admin.id });
      expect(json(first).balance).toBe(10);
      expect(json(first).large).toBe(false);

      // o mesmo comprovante não vale duas vezes
      expect((await grant(s.storeId, cookie, proof)).statusCode).toBe(403);

      // sem preço: nulo (sem cobrança registrada); segundo lançamento soma
      const second = await grant(s.storeId, cookie, await platformCreditProof(app, cookie), { reason: "GRANT", credits: 5, note: "compensação por falha nossa", externalRef: undefined });
      expect(second.statusCode).toBe(201);
      expect(json(second).entry.priceCents).toBeNull();
      expect(json(second).balance).toBe(15);

      const ledger = json(await get(`/api/platform/stores/${s.storeId}/credits`, cookie));
      expect(ledger.balance).toBe(15);
      expect(ledger.entries).toHaveLength(2);
      expect(json(await get(`/api/platform/stores/${s.storeId}`, cookie)).creditBalance).toBe(15);

      const recipients = vi.mocked(sendCreditChangeEmail).mock.calls.map(([m]) => m.to).sort();
      expect(recipients).toEqual(["responsavel@plataforma.teste", "responsavel@plataforma.teste", expect.stringContaining("@teste.com"), expect.stringContaining("@teste.com")].sort());
      const audits = await prisma.platformAuditLog.findMany({ where: { action: "credits.change", storeId: s.storeId } });
      expect(audits).toHaveLength(2);
    });

    it("regras do tipo: compra exige referência; só o ajuste pode ser negativo; ajuste não leva preço; limite por operação; concessão grande é sinalizada", async () => {
      const s = await newStore();
      const { cookie } = await staff("ADMIN");
      const bad = async (over: Record<string, unknown>) => grant(s.storeId, cookie, undefined, over); // a validação vem ANTES de gastar o comprovante
      expect((await bad({ externalRef: undefined })).statusCode).toBe(400); // PURCHASE sem referência
      expect((await bad({ reason: "GRANT", credits: -1, externalRef: undefined })).statusCode).toBe(400); // negativo fora de ADJUST
      expect((await bad({ credits: 0 })).statusCode).toBe(400);
      expect((await bad({ note: "ok" })).statusCode).toBe(400); // motivo obrigatório (mín. 5)
      process.env.CREDIT_GRANT_MAX = "100";
      expect((await bad({ credits: 101 })).statusCode).toBe(422);
      expect(json(await get(`/api/platform/stores/${s.storeId}/credits`, cookie)).maxPerOperation).toBe(100);
      delete process.env.CREDIT_GRANT_MAX;
      expect((await bad({ credits: 300 })).statusCode).toBe(403); // BUG-057: um prato 3D cabe no limite padrão (só falta o comprovante)
      expect(json(await get(`/api/platform/stores/${s.storeId}/credits`, cookie)).maxPerOperation).toBe(20_000); // 18/12/2026: teto subiu de 1000
      process.env.CREDIT_GRANT_MAX = "50000"; // o ambiente não passa do teto da validação
      expect(json(await get(`/api/platform/stores/${s.storeId}/credits`, cookie)).maxPerOperation).toBe(20_000);
      expect((await bad({ credits: 20_001 })).statusCode).toBe(400);
      const large = await grant(s.storeId, cookie, await platformCreditProof(app, cookie), { credits: 60 });
      expect(large.statusCode).toBe(201);
      expect(json(large).large).toBe(true);
      expect((await prisma.platformAuditLog.findFirstOrThrow({ where: { action: "credits.change" } })).metadata).toMatchObject({ large: true });
    });

    it("teto do saldo: entrada que passaria de 20.000 créditos é recusada com quanto ainda cabe; o ajuste negativo passa", async () => {
      const s = await newStore();
      const { cookie } = await staff("ADMIN");
      await prisma.aiCreditLedger.create({ data: { storeId: s.storeId, delta: 19_900, reason: "GRANT", note: "saldo de teste", idempotencyKey: "base-saldo" } });
      const over = await grant(s.storeId, cookie, await platformCreditProof(app, cookie), { credits: 300 });
      expect(over.statusCode).toBe(409);
      expect(json(over)).toMatchObject({ code: "CREDIT_BALANCE_LIMIT", room: 100 });
      expect((await grant(s.storeId, cookie, await platformCreditProof(app, cookie), { credits: 100, idempotencyKey: "cabe-exato-100" })).statusCode).toBe(201);
      const down = await grant(s.storeId, cookie, await platformCreditProof(app, cookie), { reason: "ADJUST", credits: -500, externalRef: undefined, note: "correção de saldo" });
      expect(down.statusCode).toBe(201);
      expect(json(down).balance).toBe(19_500);
    });

    it("idempotência: a mesma chave não lança duas vezes e não gasta outro comprovante", async () => {
      const s = await newStore();
      const { cookie } = await staff("ADMIN");
      const key = "chave-idempotente-1";
      const first = await grant(s.storeId, cookie, await platformCreditProof(app, cookie), { idempotencyKey: key });
      expect(first.statusCode).toBe(201);
      const repeat = await grant(s.storeId, cookie, undefined, { idempotencyKey: key });
      expect(repeat.statusCode).toBe(200);
      expect(json(repeat)).toMatchObject({ idempotent: true, balance: 10 });
      expect(json(repeat).entry.id).toBe(json(first).entry.id);
      expect(await prisma.aiCreditLedger.count()).toBe(1);
    });

    it("ajuste negativo exige saldo suficiente; duas baixas simultâneas não deixam o saldo negativo", async () => {
      const s = await newStore();
      const { cookie } = await staff("ADMIN");
      await grant(s.storeId, cookie, await platformCreditProof(app, cookie), { credits: 100 });
      const adjust = { reason: "ADJUST", credits: -80, externalRef: undefined, note: "estorno de crédito não usado" };
      const [p1, p2] = [await platformCreditProof(app, cookie), await platformCreditProof(app, cookie)];
      const results = await Promise.all([grant(s.storeId, cookie, p1, adjust), grant(s.storeId, cookie, p2, adjust)]);
      expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409]);
      const conflict = results.find((r) => r.statusCode === 409)!;
      expect(json(conflict).code).toBe("CREDIT_NEGATIVE_BALANCE");
      expect(json(await get(`/api/platform/stores/${s.storeId}/credits`, cookie)).balance).toBe(20);
    });

    it("isolamento: o saldo de uma loja não aparece nem se mistura com o da outra", async () => {
      const a = await newStore();
      const b = await newStore();
      const { cookie } = await staff("ADMIN");
      await grant(a.storeId, cookie, await platformCreditProof(app, cookie), { credits: 7 });
      expect(json(await get(`/api/platform/stores/${a.storeId}/credits`, cookie)).balance).toBe(7);
      const other = json(await get(`/api/platform/stores/${b.storeId}/credits`, cookie));
      expect(other.balance).toBe(0);
      expect(other.entries).toEqual([]);
      // ajuste negativo em B não "usa" o saldo de A
      const negative = await grant(b.storeId, cookie, await platformCreditProof(app, cookie), { reason: "ADJUST", credits: -1, externalRef: undefined, note: "tentativa sem saldo" });
      expect(negative.statusCode).toBe(409);
      expect((await grant("loja-que-nao-existe", cookie, undefined)).statusCode).toBe(404);
    });

    it("o lojista (OWNER ou STAFF) não alcança a concessão", async () => {
      const s = await newStore();
      const response = await post(`/api/platform/stores/${s.storeId}/credits`, s.cookie, { reason: "GRANT", credits: 5, note: "me dê créditos", idempotencyKey: "tentativa-lojista", password: "senha12345" });
      expect(response.statusCode).toBe(401);
      expect(await prisma.aiCreditLedger.count()).toBe(0);
    });

    it("livro-razão e auditoria são imutáveis NO BANCO (UPDATE e DELETE recusados)", async () => {
      const s = await newStore();
      const { cookie } = await staff("ADMIN");
      await grant(s.storeId, cookie, await platformCreditProof(app, cookie), {});
      await expect(prisma.aiCreditLedger.updateMany({ data: { delta: 9999 } })).rejects.toThrow(/imutável/);
      await expect(prisma.aiCreditLedger.deleteMany({})).rejects.toThrow(/imutável/);
      await expect(prisma.platformAuditLog.updateMany({ data: { action: "x" } })).rejects.toThrow(/imutável/);
      await expect(prisma.platformAuditLog.deleteMany({})).rejects.toThrow(/imutável/);
      await expect(prisma.store.delete({ where: { id: s.storeId } })).rejects.toThrow(); // loja com livro-razão não some em silêncio
      expect(json(await get(`/api/platform/stores/${s.storeId}/credits`, cookie)).balance).toBe(10);
    });
  });
});
