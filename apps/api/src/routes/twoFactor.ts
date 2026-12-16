import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { prisma } from "@meucardapio/db";
import {
  TWO_FACTOR_ISSUER, errorMessages, loginTwoFactorEmailSchema, loginTwoFactorSchema, twoFactorAppConfirmSchema,
  twoFactorEmailConfirmSchema, twoFactorPasswordSchema,
  type LoginResult, type TwoFactorAppSetupView, type TwoFactorEmailSetupView, type TwoFactorRecoveryCodesView,
} from "@meucardapio/shared-types";
import { sendLoginCodeEmail, sendTwoFactorNoticeEmail } from "../lib/accountEmails";
import { logAudit } from "../lib/audit";
import { clientIpOf } from "../lib/clientIp";
import { clientKey } from "../lib/clientKey";
import { createChallenge, maskEmail, verifyChallenge } from "../lib/mfa";
import { securityEvent } from "../lib/securityEvents";
import { SESSION_COOKIE, sessionCookieOptions, signSession } from "../lib/session";
import { newTotpSecret, otpauthUrl, verifyTotp } from "../lib/totp";
import {
  EMAIL_RESEND_COOLDOWN_MS, LOGIN_TICKET_MAX_ATTEMPTS, closeLoginTicket, failLoginTicket, findLoginTicket, openLoginTicket, openTotpSecret,
  replaceRecoveryCodes, sealTotpSecret, spendRecoveryCode, twoFactorStatus,
} from "../lib/twoFactor";
import { disconnectUser } from "../realtime/hub";
import { ServerBusyError, sendServerBusy } from "../shared/errors";
import { bcryptPasswordHasher as passwordHasher } from "../shared/passwordHasher";

type Code = keyof typeof errorMessages;
const fail = (reply: FastifyReply, status: number, code: Code) => reply.code(status).send({ error: errorMessages[code].message, code });

/**
 * Chamado pelo POST /auth/login quando a senha conferiu e a conta tem a verificação ligada: abre a entrada pela metade.
 * EMAIL: o código já vai para a caixa de entrada. APP: o código está no celular (e-mail só se a pessoa pedir).
 */
export async function startTwoFactorLogin(user: { id: string; email: string; twoFactorMethod: "APP" | "EMAIL" }): Promise<LoginResult> {
  const { id, ticket } = await openLoginTicket(user.id);
  let emailSent = false;
  if (user.twoFactorMethod === "EMAIL") emailSent = await sendTicketCode(id, user);
  return { twoFactorRequired: true, ticket, method: user.twoFactorMethod, maskedEmail: maskEmail(user.email), emailSent };
}

async function sendTicketCode(ticketId: string, user: { id: string; email: string }): Promise<boolean> {
  const { challenge, code } = await createChallenge(user.id, "login");
  await prisma.loginTicket.update({ where: { id: ticketId }, data: { emailChallengeId: challenge.id, emailSentAt: new Date() } });
  return sendLoginCodeEmail({ to: user.email, code }).catch(() => false);
}

/** Senha de novo antes de mexer na verificação (sessão esquecida aberta não basta). */
async function passwordConfirmed(request: FastifyRequest, reply: FastifyReply, password: string): Promise<boolean> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: request.user.userId }, select: { passwordHash: true } });
  try {
    if (await passwordHasher.verify(password, user.passwordHash, clientKey(clientIpOf(request)))) return true;
  } catch (error) {
    if (error instanceof ServerBusyError) { sendServerBusy(reply); return false; }
    throw error;
  }
  reply.code(403).send({ error: errorMessages.REAUTH_FAILED.message, code: "REAUTH_FAILED" });
  return false;
}

const twoFactorRoutes: FastifyPluginAsync = async (app) => {
  const panel = { preHandler: app.requirePanelAuth, config: { rateLimit: { max: 5, timeWindow: "1 minute" } } };

  // ---------- SEGUNDA ETAPA DA ENTRADA ----------

  app.post("/auth/login/2fa", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request, reply) => {
    const parsed = loginTwoFactorSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const found = await findLoginTicket(parsed.data.ticket);
    if (!found.ok) return found.reason === "LOCKED" ? fail(reply, 429, "TWO_FACTOR_LOCKED") : fail(reply, 401, "TWO_FACTOR_TICKET_EXPIRED");
    const { ticket } = found;
    const user = await prisma.user.findUniqueOrThrow({ where: { id: ticket.userId } });

    let accepted = false;
    let totpStep: number | null = null;
    if (parsed.data.kind === "recovery") {
      accepted = await spendRecoveryCode(user.id, parsed.data.code);
    } else {
      // código do e-mail desta entrada (método EMAIL, ou reserva de quem usa o app)...
      if (ticket.emailChallengeId) accepted = (await verifyChallenge(user.id, ticket.emailChallengeId, parsed.data.code)) === "ok";
      // ...ou o do app
      if (!accepted && user.twoFactorMethod === "APP" && user.totpSecret) {
        totpStep = verifyTotp(openTotpSecret(user, user.totpSecret), parsed.data.code, Date.now(), user.totpLastStep);
        accepted = totpStep !== null;
      }
    }
    if (!accepted) {
      const attempts = await failLoginTicket(ticket.id);
      securityEvent(request, "login_2fa_failed", { userId: user.id });
      return attempts >= LOGIN_TICKET_MAX_ATTEMPTS ? fail(reply, 429, "TWO_FACTOR_LOCKED") : fail(reply, 401, "TWO_FACTOR_CODE_INVALID");
    }
    if (!(await closeLoginTicket(ticket.id))) return fail(reply, 401, "TWO_FACTOR_TICKET_EXPIRED");
    // replay: o mesmo código do app não entra de novo (condicional: dois pedidos com o mesmo código, um só grava)
    if (totpStep !== null) {
      const moved = await prisma.user.updateMany({ where: { id: user.id, OR: [{ totpLastStep: null }, { totpLastStep: { lt: totpStep } }] }, data: { totpLastStep: totpStep } });
      if (moved.count === 0) return fail(reply, 401, "TWO_FACTOR_CODE_INVALID");
    }
    if (parsed.data.kind === "recovery") {
      void sendTwoFactorNoticeEmail({ to: user.email, notice: "RECOVERY_USED" }).catch(() => {});
      logAudit({ storeId: user.storeId, userId: user.id, action: "user.two_factor_recovery_used", targetType: "User", targetId: user.id });
    }
    securityEvent(request, "login_ok", { email: user.email, userId: user.id });
    await logAudit({ storeId: user.storeId, userId: user.id, action: "auth.login", targetType: "User", targetId: user.id, metadata: { twoFactor: true } });
    reply.setCookie(SESSION_COOKIE, signSession(app, user), sessionCookieOptions());
    const result: LoginResult = { ok: true };
    return result;
  });

  // "Receber o código por e-mail" (quem usa o app e está sem o celular, ou o e-mail não chegou).
  app.post("/auth/login/2fa/email", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (request, reply) => {
    const parsed = loginTwoFactorEmailSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const found = await findLoginTicket(parsed.data.ticket);
    if (!found.ok) return found.reason === "LOCKED" ? fail(reply, 429, "TWO_FACTOR_LOCKED") : fail(reply, 401, "TWO_FACTOR_TICKET_EXPIRED");
    const sentAt = found.ticket.emailSentAt;
    if (sentAt && Date.now() - sentAt.getTime() < EMAIL_RESEND_COOLDOWN_MS) {
      reply.header("Retry-After", String(Math.ceil((EMAIL_RESEND_COOLDOWN_MS - (Date.now() - sentAt.getTime())) / 1000)));
      return fail(reply, 429, "TWO_FACTOR_EMAIL_WAIT");
    }
    const user = await prisma.user.findUniqueOrThrow({ where: { id: found.ticket.userId }, select: { id: true, email: true } });
    const sent = await sendTicketCode(found.ticket.id, user);
    return { sent, maskedEmail: maskEmail(user.email) };
  });

  // ---------- MINHA CONTA: LIGAR, DESLIGAR, CÓDIGOS ----------

  app.get("/api/account/2fa", { preHandler: app.requirePanelAuth }, async (request) => twoFactorStatus(request.user.userId));

  // App: 1) senha → QR (segredo guardado como "pendente"); 2) código do app → liga.
  app.post("/api/account/2fa/app/start", panel, async (request, reply) => {
    const parsed = twoFactorPasswordSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    if (!(await passwordConfirmed(request, reply, parsed.data.password))) return reply;
    const user = await prisma.user.findUniqueOrThrow({ where: { id: request.user.userId }, select: { id: true, storeId: true, email: true } });
    const secret = newTotpSecret();
    await prisma.user.update({ where: { id: user.id }, data: { totpPendingSecret: sealTotpSecret(user, secret) } });
    const view: TwoFactorAppSetupView = { otpauthUrl: otpauthUrl(TWO_FACTOR_ISSUER, user.email, secret), secret };
    return view;
  });

  app.post("/api/account/2fa/app/confirm", panel, async (request, reply) => {
    const parsed = twoFactorAppConfirmSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const user = await prisma.user.findUniqueOrThrow({ where: { id: request.user.userId } });
    if (!user.totpPendingSecret) return fail(reply, 409, "TWO_FACTOR_SETUP_MISSING");
    const step = verifyTotp(openTotpSecret(user, user.totpPendingSecret), parsed.data.code, Date.now());
    if (step === null) return fail(reply, 400, "TWO_FACTOR_CODE_INVALID");
    return enable(request, reply, user, "APP", { totpSecret: user.totpPendingSecret, totpPendingSecret: null, totpLastStep: step });
  });

  // E-mail: 1) senha → código no e-mail (prova de que a caixa é dela); 2) código → liga.
  app.post("/api/account/2fa/email/start", panel, async (request, reply) => {
    const parsed = twoFactorPasswordSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    if (!(await passwordConfirmed(request, reply, parsed.data.password))) return reply;
    const user = await prisma.user.findUniqueOrThrow({ where: { id: request.user.userId }, select: { id: true, email: true } });
    const { challenge, code } = await createChallenge(user.id, "two_factor_setup");
    await sendLoginCodeEmail({ to: user.email, code }).catch(() => false);
    const view: TwoFactorEmailSetupView = { challengeId: challenge.id, maskedEmail: maskEmail(user.email) };
    return view;
  });

  app.post("/api/account/2fa/email/confirm", panel, async (request, reply) => {
    const parsed = twoFactorEmailConfirmSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const user = await prisma.user.findUniqueOrThrow({ where: { id: request.user.userId } });
    const challenge = await prisma.mfaChallenge.findFirst({ where: { id: parsed.data.challengeId, userId: user.id, purpose: "two_factor_setup" }, select: { id: true } });
    if (!challenge || (await verifyChallenge(user.id, challenge.id, parsed.data.code)) !== "ok") return fail(reply, 400, "TWO_FACTOR_CODE_INVALID");
    return enable(request, reply, user, "EMAIL", { totpSecret: null, totpPendingSecret: null, totpLastStep: null });
  });

  app.post("/api/account/2fa/disable", panel, async (request, reply) => {
    const parsed = twoFactorPasswordSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    if (!(await passwordConfirmed(request, reply, parsed.data.password))) return reply;
    const user = await prisma.user.findUniqueOrThrow({ where: { id: request.user.userId }, select: { id: true, storeId: true, email: true, twoFactorMethod: true } });
    if (!user.twoFactorMethod) return fail(reply, 409, "TWO_FACTOR_OFF");
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { twoFactorMethod: null, twoFactorEnabledAt: null, totpSecret: null, totpPendingSecret: null, totpLastStep: null } }),
      prisma.twoFactorRecoveryCode.deleteMany({ where: { userId: user.id } }),
    ]);
    logAudit({ storeId: user.storeId, userId: user.id, action: "user.two_factor_off", targetType: "User", targetId: user.id, metadata: { method: user.twoFactorMethod } });
    void sendTwoFactorNoticeEmail({ to: user.email, notice: "DISABLED" }).catch(() => {});
    return twoFactorStatus(user.id);
  });

  app.post("/api/account/2fa/recovery-codes", panel, async (request, reply) => {
    const parsed = twoFactorPasswordSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    if (!(await passwordConfirmed(request, reply, parsed.data.password))) return reply;
    const user = await prisma.user.findUniqueOrThrow({ where: { id: request.user.userId }, select: { id: true, storeId: true, email: true, twoFactorMethod: true } });
    if (!user.twoFactorMethod) return fail(reply, 409, "TWO_FACTOR_OFF");
    const recoveryCodes = await replaceRecoveryCodes(user.id);
    logAudit({ storeId: user.storeId, userId: user.id, action: "user.two_factor_codes", targetType: "User", targetId: user.id });
    void sendTwoFactorNoticeEmail({ to: user.email, notice: "CODES_REGENERATED" }).catch(() => {});
    const view: TwoFactorRecoveryCodesView = { status: await twoFactorStatus(user.id), recoveryCodes };
    return view;
  });

  /** Liga (ou troca de app para e-mail e vice-versa): códigos novos, outras sessões derrubadas, aviso por e-mail. */
  async function enable(
    request: FastifyRequest, reply: FastifyReply,
    user: { id: string; storeId: string; email: string },
    method: "APP" | "EMAIL",
    secrets: { totpSecret: string | null; totpPendingSecret: null; totpLastStep: number | null },
  ) {
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { twoFactorMethod: method, twoFactorEnabledAt: new Date(), ...secrets, tokenVersion: { increment: 1 } },
      select: { id: true, tokenVersion: true },
    });
    const recoveryCodes = await replaceRecoveryCodes(user.id);
    // quem estava logado em outro aparelho entra de novo, agora com o código; este aparelho segue logado
    disconnectUser(user.id);
    reply.setCookie(SESSION_COOKIE, signSession(app, updated), sessionCookieOptions());
    logAudit({ storeId: user.storeId, userId: user.id, action: "user.two_factor_on", targetType: "User", targetId: user.id, metadata: { method } });
    void sendTwoFactorNoticeEmail({ to: user.email, notice: method === "APP" ? "ENABLED_APP" : "ENABLED_EMAIL" }).catch(() => {});
    const view: TwoFactorRecoveryCodesView = { status: await twoFactorStatus(user.id), recoveryCodes };
    return view;
  }
};

export default twoFactorRoutes;
