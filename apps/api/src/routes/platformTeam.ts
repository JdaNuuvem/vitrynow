import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { Prisma, prisma } from "@meucardapio/db";
import {
  errorMessages,
  PLATFORM_PASSWORD_LINK_HOURS,
  platformSetPasswordSchema,
  platformTeamConfirmSchema,
  platformTeamInviteSchema,
  platformTeamReasonSchema,
  platformTeamRoleSchema,
  type PlatformRoleName,
  type PlatformTeamLinkResult,
  type PlatformTeamList,
  type PlatformTeamMember,
  type PlatformTeamStatus,
} from "@meucardapio/shared-types";
import { requirePlatformRole } from "../plugins/platformAuth";
import { platformAudit } from "../lib/platformAudit";
import { spendProof } from "../lib/mfa";
import { clientIpOf } from "../lib/clientIp";
import { clientKey } from "../lib/clientKey";
import { hashToken, newSecretToken } from "../lib/tokenHash";
import { sendPlatformAppResetEmail, sendPlatformPasswordLinkEmail } from "../lib/email";
import { ServerBusyError, sendServerBusy } from "../shared/errors";
import { DUMMY_HASH, bcryptPasswordHasher as passwordHasher } from "../shared/passwordHasher";

// EQUIPE DA PLATAFORMA (/plataforma/equipe, só ADMIN, 14/12/2026). Antes só o script create-platform-admin.ts mexia na equipe.
// - Convite: a conta nasce SEM senha e a pessoa cria a dela pelo link do e-mail (/plataforma/senha). Ninguém escolhe a senha de outro.
// - Trocar o papel, tirar/devolver o acesso, zerar o app autenticador (celular perdido) e mandar link de senha nova.
// - Toda mudança pede a senha de quem faz + código por e-mail (propósito "platform_team") e fica na auditoria, na MESMA transação.
// - Ninguém muda a própria conta por aqui, e a plataforma nunca fica sem um ADMIN com acesso: a equipe é travada (FOR UPDATE) na mudança.
// - Tirar o acesso, zerar o app e criar senha pelo link derrubam as sessões da pessoa (tokenVersion).

const LINK_MS = PLATFORM_PASSWORD_LINK_HOURS * 60 * 60 * 1000;
const TOTP_OFF = { totpSecret: null, totpPendingSecret: null, totpLastStep: null, totpEnabledAt: null };
type ErrorCode = keyof typeof errorMessages;

const fail = (reply: FastifyReply, status: number, code: ErrorCode) => reply.code(status).send({ error: errorMessages[code].message, code });

/** Recusa decidida DENTRO da transação (depois de travar a equipe): desfaz tudo e vira a resposta. */
class TeamRefusal extends Error {
  constructor(readonly status: number, readonly code: ErrorCode) {
    super(code);
  }
}

type Locked = { id: string; email: string; role: PlatformRoleName; disabledAt: Date | null; hasPassword: boolean; hasApp: boolean };

/**
 * Trava quem faz, a pessoa afetada e todos os ADMIN com acesso, sempre na mesma ordem (por id). Dois ADMIN tirando o acesso um do outro
 * ao mesmo tempo: o segundo espera, relê e é recusado porque já não tem acesso.
 */
async function lockTeam(tx: Prisma.TransactionClient, actorId: string, targetId: string | null) {
  const rows = await tx.$queryRaw<Locked[]>`
    SELECT "id", "email", "role"::text AS "role", "disabledAt",
           ("passwordHash" IS NOT NULL) AS "hasPassword",
           ("totpSecret" IS NOT NULL OR "totpPendingSecret" IS NOT NULL) AS "hasApp"
    FROM "PlatformAdmin"
    WHERE ("role" = 'ADMIN' AND "disabledAt" IS NULL) OR "id" = ${actorId} OR "id" = ${targetId ?? actorId}
    ORDER BY "id" FOR UPDATE`;
  const actor = rows.find((row) => row.id === actorId);
  if (!actor || actor.role !== "ADMIN" || actor.disabledAt) throw new TeamRefusal(403, "PLATFORM_ROLE_REQUIRED");
  const target = targetId ? rows.find((row) => row.id === targetId) : undefined;
  if (targetId && !target) throw new TeamRefusal(404, "TEAM_MEMBER_NOT_FOUND");
  return { target: target as Locked, activeAdmins: rows.filter((row) => row.role === "ADMIN" && !row.disabledAt).length };
}

async function issueLink(tx: Prisma.TransactionClient, adminId: string, purpose: "invite" | "reset", now: Date) {
  await tx.platformPasswordLink.deleteMany({ where: { adminId, usedAt: null } });
  const token = newSecretToken("pl_");
  const expiresAt = new Date(now.getTime() + LINK_MS);
  await tx.platformPasswordLink.create({ data: { adminId, purpose, tokenHash: hashToken(token), expiresAt } });
  return { token, expiresAt };
}

const linkUrl = (token: string) => `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}/plataforma/senha#token=${token}`;

function sendLink(email: string, token: string, purpose: "invite" | "reset"): Promise<boolean> {
  return sendPlatformPasswordLinkEmail({ to: email, url: linkUrl(token), purpose, hours: PLATFORM_PASSWORD_LINK_HOURS }).catch(() => false);
}

type MemberRow = {
  id: string;
  email: string;
  role: PlatformRoleName;
  passwordHash: string | null;
  disabledAt: Date | null;
  totpEnabledAt: Date | null;
  createdAt: Date;
  passwordLinks: { purpose: string; expiresAt: Date }[];
};
const memberSelect = (now: Date) => ({
  id: true, email: true, role: true, passwordHash: true, disabledAt: true, totpEnabledAt: true, createdAt: true,
  passwordLinks: { where: { usedAt: null, expiresAt: { gt: now } }, orderBy: { createdAt: "desc" as const }, take: 1, select: { purpose: true, expiresAt: true } },
});

function statusOf(row: MemberRow): PlatformTeamStatus {
  if (row.disabledAt) return "disabled";
  if (!row.passwordHash) return row.passwordLinks.length ? "invited" : "invite_expired";
  return row.totpEnabledAt ? "active" : "needs_app";
}

function memberView(row: MemberRow, viewerId: string, lastLoginAt: Date | null): PlatformTeamMember {
  const link = row.disabledAt ? undefined : row.passwordLinks[0];
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    status: statusOf(row),
    createdAt: row.createdAt.toISOString(),
    lastLoginAt: lastLoginAt?.toISOString() ?? null,
    pendingLink: link ? { purpose: link.purpose === "reset" ? "reset" : "invite", expiresAt: link.expiresAt.toISOString() } : null,
    you: row.id === viewerId,
  };
}

const lastLogin = async (adminId: string) =>
  (await prisma.platformAuditLog.findFirst({ where: { adminId, action: "platform.login" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }))?.createdAt ?? null;

/** Quem vem depois de quem: com acesso antes de sem acesso; dentro de cada grupo, ADMIN antes de SUPPORT e por e-mail. */
const byStanding = (a: PlatformTeamMember, b: PlatformTeamMember) =>
  Number(a.status === "disabled") - Number(b.status === "disabled") || Number(a.role !== "ADMIN") - Number(b.role !== "ADMIN") || a.email.localeCompare(b.email);

const platformTeamRoutes: FastifyPluginAsync = async (app) => {
  const adminOnly = { preHandler: [app.requirePlatformAdmin, requirePlatformRole("ADMIN")] };
  const write = { ...adminOnly, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } };
  app.addHook("onSend", (_request, reply, payload, done) => {
    reply.header("Cache-Control", "no-store");
    done(null, payload);
  });

  /** Reautenticação de quem faz: a senha de novo + comprovante de uso único do código por e-mail. Responde e devolve `false` se faltar. */
  async function confirmIdentity(request: FastifyRequest, reply: FastifyReply, password: string): Promise<boolean> {
    const actorId = request.platformAdmin!.id;
    const row = await prisma.platformAdmin.findUnique({ where: { id: actorId }, select: { passwordHash: true } });
    let passwordOk: boolean;
    try {
      passwordOk = await passwordHasher.verify(password, row?.passwordHash ?? DUMMY_HASH, clientKey(clientIpOf(request)));
    } catch (error) {
      if (error instanceof ServerBusyError) {
        sendServerBusy(reply);
        return false;
      }
      throw error;
    }
    if (!passwordOk) {
      reply.code(403).send({ error: "Senha incorreta.", code: "REAUTH_FAILED" });
      return false;
    }
    const challengeId = request.headers["x-mfa-challenge"];
    if (typeof challengeId !== "string" || !(await spendProof(actorId, challengeId, "platform_team"))) {
      reply.code(403).send({ error: "Confirmação de segurança necessária.", code: "MFA_REQUIRED", purpose: "platform_team" });
      return false;
    }
    return true;
  }

  /** Mudança numa pessoa da equipe: confere o básico antes de gastar o código, reautentica e faz tudo com a equipe travada. */
  async function changeMember(
    request: FastifyRequest,
    reply: FastifyReply,
    password: string,
    work: (tx: Prisma.TransactionClient, team: { target: Locked; activeAdmins: number }, now: Date) => Promise<unknown>,
  ) {
    const actorId = request.platformAdmin!.id;
    const { id } = request.params as { id: string };
    if (id === actorId) return fail(reply, 409, "TEAM_SELF");
    if (!(await prisma.platformAdmin.findUnique({ where: { id }, select: { id: true } }))) return fail(reply, 404, "TEAM_MEMBER_NOT_FOUND");
    if (!(await confirmIdentity(request, reply, password))) return reply;
    const now = new Date();
    try {
      return await prisma.$transaction(async (tx) => work(tx, await lockTeam(tx, actorId, id), now));
    } catch (error) {
      if (error instanceof TeamRefusal) return fail(reply, error.status, error.code);
      throw error;
    }
  }

  app.get("/api/platform/team", adminOnly, async (request) => {
    const viewerId = request.platformAdmin!.id;
    await platformAudit({ adminId: viewerId, action: "team.view" });
    const rows = await prisma.platformAdmin.findMany({ select: memberSelect(new Date()) });
    const logins = await Promise.all(rows.map((row) => lastLogin(row.id)));
    const body: PlatformTeamList = { members: rows.map((row, index) => memberView(row, viewerId, logins[index])).sort(byStanding) };
    return body;
  });

  // Convite: conta nova SEM senha + link por e-mail. O e-mail que não saiu não desfaz o convite: a tela avisa para reenviar.
  app.post("/api/platform/team", write, async (request, reply) => {
    const parsed = platformTeamInviteSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const { email, role, password } = parsed.data;
    const actorId = request.platformAdmin!.id;
    if (await prisma.platformAdmin.findUnique({ where: { email }, select: { id: true } })) return fail(reply, 409, "TEAM_EMAIL_TAKEN");
    if (!(await confirmIdentity(request, reply, password))) return reply;

    const now = new Date();
    let created: { member: MemberRow; token: string };
    try {
      created = await prisma.$transaction(async (tx) => {
        await lockTeam(tx, actorId, null);
        const admin = await tx.platformAdmin.create({ data: { email, role, passwordHash: null } });
        const { token, expiresAt } = await issueLink(tx, admin.id, "invite", now);
        await platformAudit({ adminId: actorId, action: "team.invite", metadata: { memberId: admin.id, email, role } }, tx);
        return { token, member: { ...admin, passwordLinks: [{ purpose: "invite", expiresAt }] } };
      });
    } catch (error) {
      if (error instanceof TeamRefusal) return fail(reply, error.status, error.code);
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return fail(reply, 409, "TEAM_EMAIL_TAKEN");
      throw error;
    }
    const emailSent = await sendLink(email, created.token, "invite");
    const body: PlatformTeamLinkResult = { member: memberView(created.member, actorId, null), emailSent };
    return reply.code(201).send(body);
  });

  app.post("/api/platform/team/:id/role", write, async (request, reply) => {
    const parsed = platformTeamRoleSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const { role, password } = parsed.data;
    return changeMember(request, reply, password, async (tx, { target, activeAdmins }) => {
      if (target.role === role) throw new TeamRefusal(409, "TEAM_SAME_ROLE");
      if (target.role === "ADMIN" && !target.disabledAt && activeAdmins <= 1) throw new TeamRefusal(409, "TEAM_LAST_ADMIN");
      await tx.platformAdmin.update({ where: { id: target.id }, data: { role } });
      await platformAudit(
        { adminId: request.platformAdmin!.id, action: "team.change_role", metadata: { memberId: target.id, email: target.email, from: target.role, to: role } },
        tx,
      );
      return { ok: true };
    });
  });

  app.post("/api/platform/team/:id/disable", write, async (request, reply) => {
    const parsed = platformTeamReasonSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const { reason, password } = parsed.data;
    return changeMember(request, reply, password, async (tx, { target, activeAdmins }, now) => {
      if (target.disabledAt) throw new TeamRefusal(409, "TEAM_ALREADY_DISABLED");
      if (target.role === "ADMIN" && activeAdmins <= 1) throw new TeamRefusal(409, "TEAM_LAST_ADMIN");
      await tx.platformAdmin.update({ where: { id: target.id }, data: { disabledAt: now, tokenVersion: { increment: 1 } } });
      await tx.platformPasswordLink.deleteMany({ where: { adminId: target.id, usedAt: null } });
      await platformAudit(
        { adminId: request.platformAdmin!.id, action: "team.disable", reason, metadata: { memberId: target.id, email: target.email, role: target.role } },
        tx,
      );
      return { ok: true };
    });
  });

  app.post("/api/platform/team/:id/enable", write, async (request, reply) => {
    const parsed = platformTeamReasonSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const { reason, password } = parsed.data;
    return changeMember(request, reply, password, async (tx, { target }) => {
      if (!target.disabledAt) throw new TeamRefusal(409, "TEAM_NOT_DISABLED");
      await tx.platformAdmin.update({ where: { id: target.id }, data: { disabledAt: null, tokenVersion: { increment: 1 } } });
      await platformAudit(
        { adminId: request.platformAdmin!.id, action: "team.enable", reason, metadata: { memberId: target.id, email: target.email, role: target.role } },
        tx,
      );
      // Convidada que perdeu o acesso antes de criar a senha: o link foi apagado; a tela oferece "Reenviar convite".
      return { ok: true, needsLink: !target.hasPassword };
    });
  });

  // Celular perdido: desliga o app da pessoa e derruba as sessões. Na próxima entrada (senha + e-mail) ela lê um QR novo.
  app.post("/api/platform/team/:id/reset-2fa", write, async (request, reply) => {
    const parsed = platformTeamReasonSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const { reason, password } = parsed.data;
    const notify: { email?: string } = {};
    const result = await changeMember(request, reply, password, async (tx, { target }) => {
      if (!target.hasApp) throw new TeamRefusal(409, "TEAM_NO_APP");
      await tx.platformAdmin.update({ where: { id: target.id }, data: { ...TOTP_OFF, tokenVersion: { increment: 1 } } });
      await platformAudit({ adminId: request.platformAdmin!.id, action: "team.reset_2fa", reason, metadata: { memberId: target.id, email: target.email } }, tx);
      notify.email = target.email;
      return { ok: true };
    });
    if (notify.email) void sendPlatformAppResetEmail({ to: notify.email }).catch(() => false);
    return result;
  });

  // Link para criar a senha: convite de novo (quem ainda não criou) ou senha nova (quem esqueceu). O link novo apaga os anteriores.
  app.post("/api/platform/team/:id/password-link", write, async (request, reply) => {
    const parsed = platformTeamConfirmSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const sent: { link?: { email: string; token: string; purpose: "invite" | "reset" } } = {};
    const result = await changeMember(request, reply, parsed.data.password, async (tx, { target }, now) => {
      if (target.disabledAt) throw new TeamRefusal(409, "TEAM_MEMBER_DISABLED");
      const purpose = target.hasPassword ? "reset" : "invite";
      const { token, expiresAt } = await issueLink(tx, target.id, purpose, now);
      await platformAudit({ adminId: request.platformAdmin!.id, action: "team.password_link", metadata: { memberId: target.id, email: target.email, purpose } }, tx);
      sent.link = { email: target.email, token, purpose };
      return { purpose, expiresAt: expiresAt.toISOString() };
    });
    if (!sent.link) return result;
    const { email, token, purpose } = sent.link;
    return { ...(result as object), emailSent: await sendLink(email, token, purpose) };
  });

  // ---------- Página pública /plataforma/senha: a pessoa cria a senha com o link do e-mail ----------
  // Não abre sessão: depois vem a entrada normal (senha → código do e-mail → app autenticador).
  app.post("/api/platform/auth/password", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (request, reply) => {
    const parsed = platformSetPasswordSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const { token, password } = parsed.data;
    const now = new Date();
    const link = await prisma.platformPasswordLink.findUnique({ where: { tokenHash: hashToken(token) }, include: { admin: { select: { disabledAt: true } } } });
    if (!link || link.usedAt || link.expiresAt <= now || link.admin.disabledAt) return fail(reply, 400, "PLATFORM_LINK_INVALID");

    let passwordHash: string;
    try {
      passwordHash = await passwordHasher.hash(password, clientKey(clientIpOf(request)));
    } catch (error) {
      if (error instanceof ServerBusyError) return sendServerBusy(reply);
      throw error;
    }
    // Uso único: o UPDATE condicional é o portão (dois envios do mesmo link, só um grava).
    const done = await prisma.$transaction(async (tx) => {
      const used = await tx.platformPasswordLink.updateMany({ where: { id: link.id, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });
      if (used.count !== 1) return false;
      await tx.platformAdmin.update({ where: { id: link.adminId }, data: { passwordHash, tokenVersion: { increment: 1 } } });
      await tx.platformPasswordLink.deleteMany({ where: { adminId: link.adminId, usedAt: null } });
      await platformAudit({ adminId: link.adminId, action: "platform.password_set", metadata: { purpose: link.purpose } }, tx);
      return true;
    });
    if (!done) return fail(reply, 400, "PLATFORM_LINK_INVALID");
    return { ok: true };
  });
};

export default platformTeamRoutes;
