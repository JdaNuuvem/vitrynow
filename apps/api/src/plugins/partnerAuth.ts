import fp from "fastify-plugin";
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { prisma } from "@meucardapio/db";
import { allowedOrigin, cookieSecure, sessionAbsoluteSeconds, sessionTtlSeconds } from "../lib/securityConfig";

// PORTAL DO PARCEIRO (/parceiro, 14/12/2026): sessão do PARCEIRO, separada da do lojista e da equipe da plataforma. Cookie próprio, JWT com
// `typ: "partner"` e sem renovação deslizante (vida de PARTNER_SESSION_HOURS, padrão 12). Um cookie de loja ou da plataforma não abre o
// portal e vice-versa (o requirePanelAuth procura o `sub` em User; o da plataforma exige `typ: "platform"`).
export const PARTNER_COOKIE = "mc_partner_session";

export type PartnerAccountCtx = { id: string; sid: string };

declare module "fastify" {
  interface FastifyRequest {
    partnerAccount?: PartnerAccountCtx;
  }
  interface FastifyInstance {
    requirePartner: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

type PartnerPayload = { sub: string; tv: number; auth_time: number; sid: string; typ: string; exp: number };

export function partnerSessionSeconds(): number {
  const hours = Number(process.env.PARTNER_SESSION_HOURS);
  const wanted = Number.isFinite(hours) && hours > 0 ? hours * 3600 : 12 * 3600;
  return Math.min(wanted, sessionTtlSeconds(), sessionAbsoluteSeconds());
}

export function partnerCookieOptions() {
  return { path: "/", httpOnly: true, sameSite: "strict" as const, secure: cookieSecure(), maxAge: partnerSessionSeconds() };
}

const partnerAuthPlugin: FastifyPluginAsync = async (app) => {
  app.decorateRequest("partnerAccount", undefined);
  app.decorate("requirePartner", async (request: FastifyRequest, reply: FastifyReply) => {
    const deny = (code: string) => reply.code(401).send({ error: "não autenticado", code });

    const method = request.method;
    const origin = request.headers.origin;
    if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS" && origin && origin !== allowedOrigin()) {
      return reply.code(403).send({ error: "Não foi possível confirmar a origem do acesso. Atualize a página.", code: "ORIGIN_MISMATCH" });
    }

    const token = request.cookies?.[PARTNER_COOKIE];
    if (!token) return deny("SESSION_INVALID");
    let payload: PartnerPayload;
    try {
      payload = app.jwt.verify<PartnerPayload>(token);
    } catch {
      return deny("SESSION_INVALID");
    }
    if (payload.typ !== "partner" || typeof payload.sub !== "string" || typeof payload.tv !== "number" || typeof payload.sid !== "string") {
      return deny("SESSION_INVALID");
    }
    const [partner, revoked] = await Promise.all([
      prisma.partner.findUnique({ where: { id: payload.sub }, select: { id: true, tokenVersion: true, passwordHash: true } }),
      prisma.revokedSession.findUnique({ where: { sid: payload.sid }, select: { sid: true } }),
    ]);
    // Sem senha = a equipe tirou o acesso (o tokenVersion também sobe; os dois juntos fecham a porta).
    if (revoked || !partner || !partner.passwordHash || partner.tokenVersion !== payload.tv) return deny("SESSION_REVOKED");
    request.partnerAccount = { id: partner.id, sid: payload.sid };
  });
};

export default fp(partnerAuthPlugin, { name: "partner-auth-plugin", dependencies: ["auth-plugin"] });
