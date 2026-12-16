import { randomBytes } from "node:crypto";
import type { FastifyPluginAsync, FastifyReply } from "fastify";
import { prisma, type PartnerCommission } from "@meucardapio/db";
import {
  brPhoneDigits,
  errorMessages,
  partnerForgotPasswordSchema,
  partnerLoginSchema,
  partnerPhoneSchema,
  partnerSetPasswordSchema,
  partnerVerifySchema,
  type BusinessSituation,
  type ManualPaymentMethod,
  type PartnerPortalCommission,
  type PartnerPortalSession,
  type PartnerPortalView,
  type PartnerStoreSituation,
} from "@meucardapio/shared-types";
import { PARTNER_COOKIE, partnerCookieOptions, partnerSessionSeconds } from "../plugins/partnerAuth";
import { classifyStore } from "../lib/business/platformBusiness";
import { clientIpOf } from "../lib/clientIp";
import { clientKey } from "../lib/clientKey";
import { sendMfaCodeEmail } from "../lib/email";
import { LoginThrottle } from "../lib/loginThrottle";
import { createChallenge, maskEmail, verifyChallenge } from "../lib/mfa";
import { issuePartnerLink, sendPartnerLink } from "../lib/partnerPortalAccess";
import { partnerReferralUrl } from "../lib/partnerReferral";
import { securityEvent } from "../lib/securityEvents";
import { revokeSession } from "../lib/session";
import { trialDays } from "../lib/subscription";
import { hashToken } from "../lib/tokenHash";
import { ServerBusyError, sendServerBusy } from "../shared/errors";
import { DUMMY_HASH, bcryptPasswordHasher as passwordHasher } from "../shared/passwordHasher";

// PORTAL DO PARCEIRO (/parceiro, 14/12/2026). O parceiro vê as lojas que trouxe (nome, plano e situação; nada de contato nem faturamento
// da loja), as comissões e os pagamentos, e muda só o próprio TELEFONE (a chave Pix só a equipe troca: senha roubada não desvia pagamento).
// Entrada: senha → código por e-mail (sem app autenticador). O acesso nasce do convite da equipe (ficha do parceiro) e o link cria a senha.
// Parceiro DESATIVADO continua entrando: as lojas dele seguem gerando comissão. Quem perde o acesso é quem a equipe tirou (senha apagada).

const LOGIN_PURPOSE = "partner_login";
const DUE_DAYS = 7; // "vence em breve" igual ao padrão da Gestão
const SETTLED_SHOWN = 100;
/** "Esqueci a senha" repetido: um link novo por parceiro a cada 2 minutos (o resto recebe a mesma resposta, sem e-mail). */
const FORGOT_COOLDOWN_MS = 2 * 60 * 1000;

const fail = (reply: FastifyReply, status: number, code: keyof typeof errorMessages) => reply.code(status).send({ error: errorMessages[code].message, code });

/** A situação da Gestão, resumida para quem está de fora da plataforma. */
const SITUATION: Record<BusinessSituation, PartnerStoreSituation> = {
  paying: "paying",
  due_soon: "due_soon",
  canceling: "canceling",
  overdue: "overdue",
  suspended: "overdue",
  trial: "trial",
  trial_ending: "trial",
  trial_expired: "trial_expired",
  churned: "churned",
  blocked: "off",
};

const commissionView = (row: PartnerCommission & { store: { name: string } | null }): PartnerPortalCommission => ({
  id: row.id,
  kind: row.kind,
  status: row.canceledAt ? "canceled" : row.payoutId ? "paid" : "pending",
  storeName: row.store?.name ?? null,
  baseCents: row.baseCents,
  rateBps: row.rateBps,
  amountCents: row.amountCents,
  earnedAt: row.earnedAt.toISOString(),
  cancelReason: row.cancelReason,
});

const partnerPortalRoutes: FastifyPluginAsync = async (app) => {
  const throttle = new LoginThrottle();
  const signedIn = { preHandler: app.requirePartner };
  app.addHook("onSend", (_request, reply, payload, done) => {
    reply.header("Cache-Control", "no-store");
    done(null, payload);
  });

  const sessionToken = (partner: { id: string; tokenVersion: number }) => {
    const now = Math.floor(Date.now() / 1000);
    const payload = { sub: partner.id, tv: partner.tokenVersion, auth_time: now, sid: randomBytes(16).toString("base64url"), typ: "partner" };
    return app.jwt.sign(payload as never, { expiresIn: partnerSessionSeconds() });
  };

  // ---------- Entrada: senha → código por e-mail. Só /auth/verify emite o cookie. ----------

  app.post("/api/partner/auth/login", { config: { rateLimit: { max: 8, timeWindow: "1 minute" } } }, async (request, reply) => {
    const parsed = partnerLoginSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const { email, password } = parsed.data;

    const slot = throttle.reserve(email, clientIpOf(request));
    if (!slot.allowed) {
      reply.header("Retry-After", String(slot.retryAfterSeconds));
      securityEvent(request, "partner_login_locked", { email });
      return reply.code(429).send({ error: "Acesso bloqueado por alguns minutos após várias tentativas. Tente de novo mais tarde.", code: "LOGIN_LOCKED" });
    }
    if (slot.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, slot.delayMs));

    const partner = await prisma.partner.findUnique({ where: { email }, select: { id: true, email: true, passwordHash: true } });
    let passwordOk: boolean;
    try {
      // Sem conta ou sem acesso: compara com o hash falso (mesmo tempo de resposta; ninguém descobre quem é parceiro).
      passwordOk = await passwordHasher.verify(password, partner?.passwordHash ?? DUMMY_HASH, clientKey(clientIpOf(request)));
    } catch (error) {
      if (error instanceof ServerBusyError) {
        throttle.refund(email, clientIpOf(request));
        return sendServerBusy(reply);
      }
      throw error;
    }
    if (!partner?.passwordHash || !passwordOk) {
      securityEvent(request, "partner_login_failed", { email });
      return reply.code(401).send({ error: "credenciais inválidas" });
    }
    throttle.succeed(email, clientIpOf(request));

    // Senha certa NÃO abre sessão: só gera o código. O cookie nasce em /auth/verify.
    const { challenge, code } = await createChallenge(partner.id, LOGIN_PURPOSE);
    // A34: e-mail que não saiu vira erro, não "código enviado".
    if ((await sendMfaCodeEmail({ to: partner.email, code, purposeLabel: "entrada no portal do parceiro" })) === false) return reply.code(503).send({ error: "Não conseguimos enviar o e-mail agora. Tente de novo em instantes.", code: "EMAIL_NOT_SENT" });
    return reply.code(202).send({ challengeId: challenge.id, maskedEmail: maskEmail(partner.email) });
  });

  app.post("/api/partner/auth/verify", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request, reply) => {
    const parsed = partnerVerifySchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const { challengeId, code } = parsed.data;

    const challenge = await prisma.mfaChallenge.findUnique({ where: { id: challengeId } });
    if (!challenge || challenge.purpose !== LOGIN_PURPOSE) {
      securityEvent(request, "partner_mfa_failed", { reason: "MFA_INVALID" });
      return reply.code(400).send({ error: "Código incorreto. Confira e tente de novo.", code: "MFA_INVALID" });
    }
    const outcome = await verifyChallenge(challenge.userId, challengeId, code);
    if (outcome === "locked") {
      securityEvent(request, "partner_mfa_failed", { reason: "MFA_LOCKED" });
      return reply.code(429).send({ error: "Código bloqueado após várias tentativas. Peça um código novo.", code: "MFA_LOCKED" });
    }
    if (outcome === "expired") {
      securityEvent(request, "partner_mfa_failed", { reason: "MFA_EXPIRED" });
      return reply.code(400).send({ error: "O código expirou. Peça um novo.", code: "MFA_EXPIRED" });
    }
    if (outcome !== "ok") {
      securityEvent(request, "partner_mfa_failed", { reason: "MFA_INVALID" });
      return reply.code(400).send({ error: "Código incorreto. Confira e tente de novo.", code: "MFA_INVALID" });
    }

    // A equipe pode ter tirado o acesso entre a senha e o código.
    const partner = await prisma.partner.findUnique({ where: { id: challenge.userId }, select: { id: true, tokenVersion: true, passwordHash: true } });
    if (!partner?.passwordHash) return reply.code(401).send({ error: "credenciais inválidas" });
    await prisma.partner.update({ where: { id: partner.id }, data: { lastLoginAt: new Date() } });
    securityEvent(request, "partner_login_ok", { userId: partner.id });
    reply.setCookie(PARTNER_COOKIE, sessionToken(partner), partnerCookieOptions());
    return { ok: true };
  });

  app.post("/api/partner/auth/logout", async (request, reply) => {
    const token = request.cookies?.[PARTNER_COOKIE];
    if (token) {
      try {
        const payload = app.jwt.verify<{ sid?: string; exp?: number; typ?: string }>(token);
        if (payload.typ === "partner" && typeof payload.sid === "string" && typeof payload.exp === "number") await revokeSession(payload.sid, payload.exp);
      } catch {
        // token inválido ou vencido: nada a revogar
      }
    }
    reply.clearCookie(PARTNER_COOKIE, { path: "/" });
    return { ok: true };
  });

  // ---------- /parceiro/senha: o link do convite ou de senha nova cria a senha. Não abre sessão (depois vem a entrada normal). ----------

  app.post("/api/partner/auth/password", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (request, reply) => {
    const parsed = partnerSetPasswordSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const { token, password } = parsed.data;
    const now = new Date();
    const link = await prisma.partnerPasswordLink.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!link || link.usedAt || link.expiresAt <= now) return fail(reply, 400, "PARTNER_LINK_INVALID");

    let passwordHash: string;
    try {
      passwordHash = await passwordHasher.hash(password, clientKey(clientIpOf(request)));
    } catch (error) {
      if (error instanceof ServerBusyError) return sendServerBusy(reply);
      throw error;
    }
    // Uso único: o UPDATE condicional é o portão (dois envios do mesmo link, só um grava). Senha nova derruba as sessões abertas.
    const done = await prisma.$transaction(async (tx) => {
      const used = await tx.partnerPasswordLink.updateMany({ where: { id: link.id, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });
      if (used.count !== 1) return false;
      await tx.partner.update({ where: { id: link.partnerId }, data: { passwordHash, tokenVersion: { increment: 1 } } });
      await tx.partnerPasswordLink.deleteMany({ where: { partnerId: link.partnerId, usedAt: null } });
      return true;
    });
    if (!done) return fail(reply, 400, "PARTNER_LINK_INVALID");
    return { ok: true };
  });

  // "Esqueci a senha": só quem JÁ TEM acesso recebe o link (quem a equipe tirou, ou nunca convidou, não volta por aqui). Mesma resposta para
  // qualquer e-mail, e o e-mail sai sem esperar (o tempo de resposta não conta quem é parceiro).
  app.post("/api/partner/auth/forgot", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (request, reply) => {
    const parsed = partnerForgotPasswordSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const { email } = parsed.data;
    securityEvent(request, "partner_password_reset_requested", { email });
    const now = new Date();
    const partner = await prisma.partner.findUnique({
      where: { email },
      select: { id: true, email: true, passwordHash: true, passwordLinks: { where: { usedAt: null, createdAt: { gt: new Date(now.getTime() - FORGOT_COOLDOWN_MS) } }, select: { id: true }, take: 1 } },
    });
    if (partner?.passwordHash && partner.passwordLinks.length === 0) {
      const { token } = await prisma.$transaction((tx) => issuePartnerLink(tx, partner.id, "reset", now));
      void sendPartnerLink(partner.email, token, "reset");
    }
    return reply.code(202).send({ ok: true });
  });

  // ---------- Portal (com sessão) ----------

  app.get("/api/partner/me", signedIn, async (request, reply) => {
    const partner = await prisma.partner.findUnique({ where: { id: request.partnerAccount!.id }, select: { name: true, email: true } });
    if (!partner) return reply.code(401).send({ error: "não autenticado", code: "SESSION_REVOKED" });
    const body: PartnerPortalSession = partner;
    return body;
  });

  app.get("/api/partner/portal", signedIn, async (request, reply) => {
    const id = request.partnerAccount!.id;
    const partner = await prisma.partner.findUnique({ where: { id } });
    if (!partner) return reply.code(401).send({ error: "não autenticado", code: "SESSION_REVOKED" });
    const commissionInclude = { store: { select: { name: true } } } as const;
    const [stores, pending, settled, payouts, paid] = await Promise.all([
      prisma.store.findMany({
        where: { partnerId: id },
        orderBy: { partnerLinkedAt: "desc" },
        select: {
          id: true, name: true, slug: true, createdAt: true, platformSuspendedAt: true, partnerLinkedAt: true,
          subscription: { select: { status: true, trialEndsAt: true, currentPeriodEnd: true, plan: { select: { code: true, name: true, priceCents: true } } } },
        },
      }),
      prisma.partnerCommission.findMany({ where: { partnerId: id, payoutId: null, canceledAt: null }, orderBy: [{ earnedAt: "desc" }, { id: "desc" }], include: commissionInclude }),
      prisma.partnerCommission.findMany({
        where: { partnerId: id, OR: [{ payoutId: { not: null } }, { canceledAt: { not: null } }] },
        orderBy: [{ earnedAt: "desc" }, { id: "desc" }],
        take: SETTLED_SHOWN,
        include: commissionInclude,
      }),
      // Sem a observação interna nem quem registrou: só o que o parceiro precisa para conferir o que recebeu.
      prisma.partnerPayout.findMany({ where: { partnerId: id }, orderBy: [{ paidAt: "desc" }, { id: "desc" }], include: { _count: { select: { commissions: true } } } }),
      prisma.partnerPayout.aggregate({ where: { partnerId: id }, _sum: { amountCents: true } }),
    ]);
    const now = new Date();
    const trial = trialDays();
    const body: PartnerPortalView = {
      partner: {
        name: partner.name,
        email: partner.email,
        phone: partner.phone,
        pixKey: partner.pixKey,
        code: partner.code,
        referralUrl: partnerReferralUrl(partner.code),
        since: partner.createdAt.toISOString(),
        disabled: Boolean(partner.disabledAt),
      },
      totals: { pendingCents: pending.reduce((total, c) => total + c.amountCents, 0), paidCents: paid._sum.amountCents ?? 0 },
      stores: stores.map((store) => {
        const { situation } = classifyStore(
          { id: store.id, name: store.name, slug: store.slug, createdAt: store.createdAt, whatsapp: null, ownerEmail: null, manualSuspended: Boolean(store.platformSuspendedAt), subscription: store.subscription },
          now,
          DUE_DAYS,
          trial,
        );
        return {
          name: store.name,
          planName: store.subscription && store.subscription.status !== "TRIAL" ? (store.subscription.plan?.name ?? null) : null,
          linkedAt: store.partnerLinkedAt?.toISOString() ?? null,
          situation: SITUATION[situation],
        };
      }),
      commissions: [...pending, ...settled].map(commissionView).sort((a, b) => b.earnedAt.localeCompare(a.earnedAt) || b.id.localeCompare(a.id)),
      payouts: payouts.map((row) => ({
        id: row.id,
        amountCents: row.amountCents,
        method: row.method as ManualPaymentMethod,
        paidAt: row.paidAt.toISOString(),
        reference: row.reference,
        commissionCount: row._count.commissions,
      })),
    };
    return body;
  });

  // O parceiro muda só o telefone ("" tira). A chave Pix fica com a equipe.
  app.post("/api/partner/phone", { preHandler: app.requirePartner, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request, reply) => {
    const parsed = partnerPhoneSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const phone = parsed.data.phone === null ? null : brPhoneDigits(parsed.data.phone);
    await prisma.partner.update({ where: { id: request.partnerAccount!.id }, data: { phone } });
    return { phone };
  });
};

export default partnerPortalRoutes;
