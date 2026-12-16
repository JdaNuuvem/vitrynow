import fp from "fastify-plugin";
import { panelRoleSchema, STAFF_AREAS, type PanelRole } from "@meucardapio/shared-types";
import type { FastifyPluginAsync, FastifyRequest, FastifyReply } from "fastify";
import fastifyJwt from "@fastify/jwt";
import fastifyCookie from "@fastify/cookie";
import { prisma } from "@meucardapio/db";
import { allowedOrigin, getJwtSecret, getMfaKey } from "../lib/securityConfig";
import { hashToken } from "../lib/tokenHash";
import { sessionAbsoluteLimit, sessionCookieOptions, signSession, sessionNeedsRenewal, SESSION_COOKIE } from "../lib/session";
import { securityEvent } from "../lib/securityEvents";

// O token carrega só identidade e versão (ADR-0008); `storeId`/`role` vêm SEMPRE do banco,
// reescritos em request.user por requirePanelAuth.

// A33: escritas liberadas para loja suspensa pela plataforma (o resto do painel fica só leitura).
export const SUSPENDED_STORE_ALLOWED_WRITES: ReadonlySet<string> = new Set([
  "/api/store/subscription/checkout",
  "/auth/change-password",
  "/auth/logout-all",
  "/api/mfa/challenge",
  "/api/mfa/verify",
]);

export interface PanelJwtPayload {
  sub: string; // userId
  tv: number; // User.tokenVersion no momento da emissão
  auth_time: number; // epoch s do login (teto absoluto da sessão)
  sid: string; // id aleatório da sessão (128 bits, sem tabela): auditoria e state de OAuth
  iat?: number;
  exp?: number;
}

export interface PanelUser {
  userId: string;
  storeId: string;
  role: PanelRole;
  sid?: string;
  /** Áreas que o funcionário usa (EQUIPE-FUNCOES). O dono ignora; relido do banco a cada requisição, como o papel. */
  areas?: string[];
  staffFunction?: string | null;
}

declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: PanelJwtPayload;
    user: PanelUser;
  }
}

declare module "fastify" {
  interface FastifyRequest {
    deviceStoreId?: string;
    deviceTokenId?: string;
  }
  interface FastifyInstance {
    requirePanelAuth: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireOwner: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireDeviceAuth: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

const authPlugin: FastifyPluginAsync = async (app) => {
  await app.register(fastifyCookie);
  // Falha o boot (fora de NODE_ENV=test) se algum segredo faltar ou for fraco/de exemplo.
  const jwtSecret = getJwtSecret();
  getMfaKey();
  await app.register(fastifyJwt, {
    secret: jwtSecret,
    cookie: { cookieName: SESSION_COOKIE, signed: false },
    sign: { algorithm: "HS256" },
    verify: { algorithms: ["HS256"] },
  });

  // Painel: cookie httpOnly com JWT que carrega só {sub, tv, auth_time, exp}. A cada requisição
  // relê o usuário por PK: removido, senha trocada (tv) ou papel alterado valem na hora.
  app.decorate("requirePanelAuth", async (request: FastifyRequest, reply: FastifyReply) => {
    const deny = (code: string) => {
      securityEvent(request, "session_rejected", { reason: code });
      return reply.code(401).send({ error: "não autenticado", code });
    };

    // CSRF em profundidade: escrita autenticada por cookie só aceita Origin igual ao do painel.
    const method = request.method;
    const origin = request.headers.origin;
    if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS" && origin && origin !== allowedOrigin()) {
      securityEvent(request, "origin_mismatch");
      return reply.code(403).send({ error: "Não foi possível confirmar a origem do acesso. Atualize a página.", code: "ORIGIN_MISMATCH" });
    }

    let payload: PanelJwtPayload;
    try {
      payload = await request.jwtVerify<PanelJwtPayload>();
    } catch {
      return deny("SESSION_INVALID");
    }
    // Tokens sem exp/tv/sub/auth_time (formato antigo) são recusados: todos refazem login.
    if (
      typeof payload.exp !== "number" ||
      typeof payload.tv !== "number" ||
      typeof payload.sub !== "string" ||
      typeof payload.auth_time !== "number" ||
      typeof payload.sid !== "string"
    ) {
      return deny("SESSION_INVALID");
    }
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (nowSeconds - payload.auth_time > sessionAbsoluteLimit()) return deny("SESSION_EXPIRED");

    // Usuário e lista de revogação (logout deste aparelho) na mesma ida ao banco, ambos por chave primária.
    const [user, revoked] = await Promise.all([
      prisma.user.findUnique({ where: { id: payload.sub }, select: { id: true, storeId: true, role: true, tokenVersion: true, staffFunction: true, staffAreas: true, store: { select: { platformSuspendedAt: true } } } }),
      prisma.revokedSession.findUnique({ where: { sid: payload.sid }, select: { sid: true } }),
    ]);
    if (revoked) return deny("SESSION_REVOKED");
    if (!user) return deny("SESSION_REVOKED");
    if (user.tokenVersion !== payload.tv) return deny("SESSION_REVOKED");

    // API-25: loja suspensa pela plataforma fica SOMENTE LEITURA no painel (o dono ainda entra e vê). Escrita: 403 STORE_SUSPENDED.
    // A33: a suspensão não pode impedir a saída dela nem a segurança da conta: pagar o plano, trocar a senha (com o código) e sair de todas as sessões.
    if (user.store.platformSuspendedAt && method !== "GET" && method !== "HEAD" && method !== "OPTIONS" && !SUSPENDED_STORE_ALLOWED_WRITES.has(request.routeOptions?.url ?? "")) {
      return reply.code(403).send({ error: "A loja está suspensa pela plataforma. Fale com o suporte.", code: "STORE_SUSPENDED" });
    }

    // Funcionário sem função (criado ou rebaixado fora da tela Equipe) mantém o acesso de antes das funções: todas as áreas.
    const areas = user.staffFunction ? user.staffAreas : [...STAFF_AREAS];
    request.user = { userId: user.id, storeId: user.storeId, role: user.role, sid: payload.sid, areas, staffFunction: user.staffFunction };

    if (sessionNeedsRenewal(payload, nowSeconds)) {
      reply.setCookie(SESSION_COOKIE, signSession(app, user, { authTime: payload.auth_time, sid: payload.sid }), sessionCookieOptions());
    }
  });

  // Ações sensíveis da conta (configurações, chaves de impressora, equipe) — exige OWNER.
  // Encadear depois de requirePanelAuth: `{ preHandler: [app.requirePanelAuth, app.requireOwner] }`.
  app.decorate("requireOwner", async (request: FastifyRequest, reply: FastifyReply) => {
    if (request.user.role !== panelRoleSchema.enum.OWNER) {
      return reply.code(403).send({ error: "Só o dono da loja pode fazer isso.", code: "FORBIDDEN_ROLE" });
    }
  });

  // Print-client: token de dispositivo por loja (não é login humano).
  app.decorate("requireDeviceAuth", async (request: FastifyRequest, reply: FastifyReply) => {
    const header = request.headers.authorization;
    const token = header?.startsWith("Bearer ") ? header.slice("Bearer ".length) : undefined;
    if (!token) {
      securityEvent(request, "device_token_refused", { reason: "TOKEN_MISSING" });
      return reply.code(401).send({ error: "token de dispositivo ausente" });
    }
    // NG-06: o banco guarda só o hash; busca por índice único do hash do que chegou.
    // O modo de impressão da loja vem na MESMA consulta (sem ida extra ao banco) para o cabeçalho abaixo.
    const deviceToken = await prisma.deviceToken.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { store: { select: { printMode: true } } },
    });
    if (!deviceToken || deviceToken.revokedAt) {
      securityEvent(request, "device_token_refused", { reason: deviceToken ? "TOKEN_REVOKED" : "TOKEN_UNKNOWN" });
      return reply.code(401).send({ error: "token de dispositivo inválido" });
    }
    request.deviceStoreId = deviceToken.storeId;
    request.deviceTokenId = deviceToken.id;
    // Cinto barato (ADR-0004 §8.12): o modo da LOJA DO TOKEN vai em todas as respostas autenticadas de /api/device/*, inclusive 409.
    // Valor de lista fechada vindo do banco; cliente que não conhece o cabeçalho o ignora.
    reply.header("X-Print-Mode", deviceToken.store.printMode);

    // Heartbeat: não bloqueia a resposta — serve só pro painel saber se a impressora está
    // online (last seen), não é crítico se uma atualização ocasional se perder.
    prisma.deviceToken.update({ where: { id: deviceToken.id }, data: { lastSeenAt: new Date() } }).catch(() => {});
  });
};

export default fp(authPlugin, { name: "auth-plugin" });
