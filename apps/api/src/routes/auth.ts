import { panelRoleSchema } from "@meucardapio/shared-types";
import type { FastifyPluginAsync } from "fastify";
import { nanoid } from "nanoid";
import { prisma } from "@meucardapio/db";
import { isReservedSlug, loginSchema, registerStoreSchema, forgotPasswordSchema,
  inspectResetTokenSchema, resetPasswordSchema } from "@meucardapio/shared-types";
import { maskEmail, sendLoginAlertEmail, sendPasswordResetEmail } from "../lib/email";
import { newTrialEndsAt } from "../lib/subscription";
import { sendVerificationEmail } from "../lib/emailVerification";
import { generateStoreCode } from "../lib/storeCode";
import { SESSION_COOKIE, revokeSession, sessionCookieOptions, signSession } from "../lib/session";
import { disconnectSession, disconnectUser } from "../realtime/hub";
import { hashToken } from "../lib/tokenHash";
import { LoginThrottle } from "../lib/loginThrottle";
import { clientKey } from "../lib/clientKey";
import { ServerBusyError, sendServerBusy } from "../shared/errors";
import { DUMMY_HASH, bcryptPasswordHasher as passwordHasher } from "../shared/passwordHasher";
import { RESET_FAIL_MIN_DURATION_MS, RESET_MAX_EMAIL_FAILURES, constantTimeEqual, issueResetToken, markResetSendFailed, padToMinimum, runBeforeClaimHook } from "../lib/passwordReset";
import { NOW_UTC as NOW } from "../lib/sqlTime";
import { clientIpOf } from "../lib/clientIp";
import { securityEvent } from "../lib/securityEvents";
import { logAudit } from "../lib/audit";
import { sendWelcomeEmail } from "../lib/accountEmails";
import { startTwoFactorLogin } from "./twoFactor";
import { partnerFromReferral } from "../lib/partnerReferral";

// Sentinela interno (não vira resposta): desfaz a transação da redefinição quando o claim passou sem hash pronto (ver o comentário no uso).
class ResetHashNotReady extends Error {}

type PrismaKnownError = { code?: string; meta?: { target?: string[] | string } };
function uniqueTarget(error: unknown): string | null {
  const e = error as PrismaKnownError;
  if (e?.code !== "P2002") return null;
  const t = e.meta?.target;
  return Array.isArray(t) ? t.join(",") : (t ?? "");
}

const authRoutes: FastifyPluginAsync = async (app) => {
  // Uma instância por app: cada teste (e cada processo) tem os seus contadores.
  const throttle = new LoginThrottle();

  // Bootstrap de uma loja nova + usuário dono. Em produção isso vira o fluxo de
  // cadastro self-service da plataforma.
  app.post("/auth/register", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (request, reply) => {
    const parsed = registerStoreSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const { storeName, slug, email, password, partnerCode } = parsed.data;
    // RN-ONB-02: endereço reservado da plataforma. RN-ONB-01: o código da loja não é pedido; o servidor gera.
    if (isReservedSlug(slug)) return reply.code(400).send({ error: "Este endereço não pode ser usado. Escolha outro.", code: "SLUG_RESERVED" });
    const code = parsed.data.code ?? (await generateStoreCode());

    const existing = await prisma.store.findFirst({ where: { OR: [{ slug }, { code }] } });
    if (existing) {
      return reply.code(409).send({ error: "Este endereço de loja já está em uso. Escolha outro.", code: "STORE_IN_USE" });
    }
    if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
      return reply.code(409).send({ error: "Este e-mail já tem cadastro. Entre com ele ou use outro.", code: "EMAIL_IN_USE" });
    }

    // SEC-34 (R7): o hash vem ANTES de qualquer escrita; se a faixa estiver cheia, 503 e nenhuma loja nem usuário fica pela metade.
    let passwordHash: string;
    try {
      passwordHash = await passwordHasher.hash(password, clientKey(clientIpOf(request)));
    } catch (error) {
      if (error instanceof ServerBusyError) return sendServerBusy(reply);
      throw error;
    }
    // PARCEIROS: veio pelo link de um parceiro ativo ⇒ a loja já nasce vinculada a ele (código inválido é ignorado, sem aviso).
    const partnerId = await partnerFromReferral(partnerCode);
    let store;
    try {
      store = await prisma.store.create({
        data: {
          name: storeName,
          slug,
          code,
          ...(partnerId ? { partnerId, partnerLinkedAt: new Date(), partnerSource: "SIGNUP" } : {}),
          // D3 (decisão do dono, 15/12/2026): loja nova já nasce na fila de impressão. Sem pedido antigo não há o que reconciliar, e a
          // impressora que chegar depois só pega o que tem menos de 12 h (o resto vira Parado). Lojas antigas trocam pela tela Impressoras.
          printMode: "QUEUE",
          users: { create: { email, passwordHash, role: panelRoleSchema.enum.OWNER } },
          subscription: { create: { trialEndsAt: newTrialEndsAt() } },
        },
        include: { users: true },
      });
    } catch (error) {
      // Corrida: dois cadastros iguais passaram pelas checagens acima ao mesmo tempo (B21).
      const target = uniqueTarget(error);
      if (target === null) throw error;
      if (target.includes("email")) return reply.code(409).send({ error: "Este e-mail já tem cadastro. Entre com ele ou use outro.", code: "EMAIL_IN_USE" });
      return reply.code(409).send({ error: "Este endereço de loja já está em uso. Escolha outro.", code: "STORE_IN_USE" });
    }

    const user = store.users[0];
    await logAudit({ storeId: store.id, userId: user.id, action: "store.register", targetType: "Store", targetId: store.id, metadata: { slug: store.slug, viaPartner: Boolean(partnerId) } });
    reply.setCookie(SESSION_COOKIE, signSession(app, user), sessionCookieOptions());
    // RN-ONB-03: o cardápio já pode ser montado sem verificar; o e-mail de confirmação sai em segundo plano (falha não derruba o cadastro).
    void sendVerificationEmail({ id: user.id, email: user.email }).catch((error) => request.log.warn({ err: error }, "falha ao enviar o e-mail de verificação"));
    void sendWelcomeEmail({ to: user.email, storeName: store.name, slug: store.slug }).catch((error) => request.log.warn({ err: error }, "falha ao enviar as boas-vindas"));
    return reply.code(201).send({ store: { id: store.id, name: store.name, slug: store.slug } });
  });

  app.post("/auth/login", { config: { rateLimit: { max: 8, timeWindow: "1 minute" } } }, async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const { email, password } = parsed.data;

    // Reserva a tentativa ANTES de qualquer await (ST-32): uma rajada paralela não passa toda pela checagem.
    // Limite estrito por (conta, IP); o total da conta só atrasa e avisa o dono, nunca tranca (ST-33).
    const slot = throttle.reserve(email, clientIpOf(request));
    if (!slot.allowed) {
      reply.header("Retry-After", String(slot.retryAfterSeconds));
      securityEvent(request, "login_locked", { email });
      return reply.code(429).send({ error: "Acesso bloqueado por alguns minutos após várias tentativas. Tente de novo mais tarde.", code: "LOGIN_LOCKED" });
    }
    if (slot.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, slot.delayMs));

    const user = await prisma.user.findUnique({ where: { email } });
    // Muitos erros na conta (de vários IPs): avisa o dono UMA vez por janela. A resposta não muda. Sai ANTES do hash: a faixa cheia (503) não
    // pode engolir o aviso cuja janela a reserva já consumiu.
    if (slot.alertOwner && user) void sendLoginAlertEmail({ to: user.email }).catch(() => {});
    // Sempre compara com algum hash (o falso, se a conta não existe) e SEMPRE pela mesma faixa: mesmo tempo, mesma fila e mesmo 503 nos dois casos
    // (ST-05, R4). Faixa cheia ⇒ 503 SEM ter testado senha alguma: devolve a tentativa reservada (R5), igual para conta existente e inexistente.
    let passwordOk: boolean;
    try {
      passwordOk = await passwordHasher.verify(password, user?.passwordHash ?? DUMMY_HASH, clientKey(clientIpOf(request)));
    } catch (error) {
      if (error instanceof ServerBusyError) {
        throttle.refund(email, clientIpOf(request));
        return sendServerBusy(reply);
      }
      throw error;
    }
    if (!user || !passwordOk) {
      securityEvent(request, "login_failed", { email });
      return reply.code(401).send({ error: "credenciais inválidas" });
    }
    throttle.succeed(email, clientIpOf(request));
    // Verificação em duas etapas ligada: a senha conferiu, mas a sessão só sai depois do código (POST /auth/login/2fa).
    if (user.twoFactorMethod) {
      securityEvent(request, "login_2fa_required", { email, userId: user.id });
      return startTwoFactorLogin({ id: user.id, email: user.email, twoFactorMethod: user.twoFactorMethod });
    }
    securityEvent(request, "login_ok", { email, userId: user.id });
    await logAudit({ storeId: user.storeId, userId: user.id, action: "auth.login", targetType: "User", targetId: user.id });

    reply.setCookie(SESSION_COOKIE, signSession(app, user), sessionCookieOptions());
    return { ok: true };
  });

  // Sair deste aparelho: o cookie copiado deixa de valer (ST-30) sem derrubar os outros aparelhos do mesmo
  // usuário. Sem cookie, ou com cookie inválido/vencido, só limpa e responde ok (idempotente).
  app.post("/auth/logout", async (request, reply) => {
    const token = request.cookies?.[SESSION_COOKIE];
    if (token) {
      try {
        const payload = await app.jwt.verify<{ sid?: string; exp?: number; sub?: string }>(token);
        if (typeof payload.sid === "string" && typeof payload.exp === "number") {
          await revokeSession(payload.sid, payload.exp);
          disconnectSession(payload.sid);
          // A23: saída registrada na auditoria da loja (só quando o cookie era válido: sabemos quem saiu).
          const owner = typeof payload.sub === "string" ? await prisma.user.findUnique({ where: { id: payload.sub }, select: { storeId: true } }) : null;
          if (owner) await logAudit({ storeId: owner.storeId, userId: payload.sub, action: "auth.logout", targetType: "User", targetId: payload.sub });
        }
      } catch {
        // token inválido ou vencido: nada a revogar
      }
    }
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true };
  });

  // "Sair de todos os dispositivos": incrementa tokenVersion (derruba todos os JWTs e sockets do
  // usuário) e entrega um cookie novo só para este dispositivo continuar logado.
  app.post("/auth/logout-all", { preHandler: app.requirePanelAuth }, async (request, reply) => {
    const user = await prisma.user.update({
      where: { id: request.user.userId },
      data: { tokenVersion: { increment: 1 } },
      select: { id: true, tokenVersion: true },
    });
    disconnectUser(user.id);
    securityEvent(request, "logout_all", { userId: user.id });
    await logAudit({ storeId: request.user.storeId, userId: user.id, action: "auth.logout_all", targetType: "User", targetId: user.id });
    reply.setCookie(SESSION_COOKIE, signSession(app, user), sessionCookieOptions());
    return { ok: true };
  });

  app.get("/auth/me", { preHandler: app.requirePanelAuth }, async (request) => {
    return { user: request.user };
  });

  // Resposta sempre genérica (não revela se o e-mail existe na base). Envio real via Resend
  // (RESEND_API_KEY) — sem a chave configurada, cai no modo dev: loga o link no console.
  app.post(
    "/auth/forgot-password",
    { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const startedAt = performance.now();
      const parsed = forgotPasswordSchema.safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
      securityEvent(request, "password_reset_requested", { email: parsed.data.email }); // NG-12: igual para conta existente, inexistente e limitada (sem oráculo)

      // SEC-28: a emissão do token (por conta: 3/hora, 60 s entre pedidos, um só token ativo) fica em `issueResetToken`; o envio NÃO é
      // esperado (ST-57: esperar o provedor de e-mail revelaria por tempo se a conta existe) e o piso de duração iguala os três caminhos
      // (existente, inexistente, limitado). A resposta é sempre a mesma.
      const issued = await issueResetToken(parsed.data.email);
      if (issued) {
        // O token vai no FRAGMENTO (#), que o navegador nunca envia ao servidor: não aparece em log de acesso, de erro do proxy,
        // nem no Referer. A página lê, apaga da barra de endereço e manda no corpo do POST.
        const resetUrl = `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}/reset-senha#token=${issued.token}`;
        // ST-65: o envio que não saiu (retorno `false`, ou exceção) devolve a tentativa: o token é marcado e deixa de gastar a cota de 3/hora.
        const giveBack = () => markResetSendFailed(issued.id).catch(() => console.error(`[email] não consegui devolver a tentativa de recuperação de ${maskEmail(issued.to)}`));
        void sendPasswordResetEmail({ to: issued.to, resetUrl })
          .then((sent) => (sent === false ? giveBack() : undefined))
          .catch((error: unknown) => {
            console.error(`[email] falha ao enviar recuperação de senha para ${maskEmail(issued.to)}: ${error instanceof Error ? error.name : "erro"}`);
            return giveBack();
          });
      }
      await padToMinimum(startedAt);

      return { ok: true };
    },
  );

  // SEC-29 (ST-63): quem abre o link vê DE QUAL CONTA é o token (e-mail mascarado) ANTES de digitar a senha nova. Sem isto, um atacante
  // pede a redefinição da conta DELE e manda à vítima o link; a vítima digita a senha que reutiliza e o atacante a lê ao entrar.
  // NÃO consome o token. Resposta idêntica para inválido, expirado, usado, inexistente e corpo malformado (nada de motivo).
  app.post(
    "/auth/reset-password/inspect",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      const parsed = inspectResetTokenSchema.safeParse(request.body);
      if (!parsed.success) return { valid: false };
      const resetToken = await prisma.passwordResetToken.findUnique({ where: { tokenHash: hashToken(parsed.data.token) } });
      if (!resetToken || resetToken.usedAt || resetToken.expiresAt < new Date()) return { valid: false };
      const user = await prisma.user.findUnique({ where: { id: resetToken.userId }, select: { email: true } });
      if (!user) return { valid: false };
      return { valid: true, email: maskEmail(user.email) };
    },
  );

  app.post(
    "/auth/reset-password",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const startedAt = performance.now();
      const parsed = resetPasswordSchema.safeParse(request.body);
      if (!parsed.success) {
        // Pedido SEM e-mail (ou com e-mail malformado) vindo de um bundle antigo em cache do navegador: a MESMA recusa genérica e o mesmo piso de
        // tempo das demais (o servidor nunca trata o e-mail como opcional). Qualquer outro problema do corpo (senha curta, token ausente) segue
        // com o erro de validação, que não depende do token e por isso não é oráculo.
        const onlyEmail = parsed.error.issues.length > 0 && parsed.error.issues.every((issue) => issue.path[0] === "email");
        if (onlyEmail) {
          securityEvent(request, "password_reset_refused", { reason: "EMAIL_MISSING" });
          await padToMinimum(startedAt, RESET_FAIL_MIN_DURATION_MS, "reset");
          return reply.code(400).send({ error: "token inválido ou expirado" });
        }
        return reply.code(400).send({ error: parsed.error.flatten() });
      }

      // SEC-29 (ST-67): além do token, quem redefine DIGITA o e-mail da conta, comparado AQUI com o da conta do token. Sem isto, o link da
      // conta de um atacante, mandado à vítima, redefinia a conta DELE com a senha que a vítima reutiliza.
      // Três recusas (token inexistente/usado/vencido, e-mail que não bate, token de outra conta) têm o MESMO status, o MESMO corpo e o
      // MESMO trabalho no banco (3 consultas, na mesma ordem) e o MESMO piso de tempo; o token NUNCA é gasto quando o e-mail não bate.
      const resetToken = await prisma.passwordResetToken.findUnique({ where: { tokenHash: hashToken(parsed.data.token) } });
      const owner = await prisma.user.findUnique({ where: { id: resetToken?.userId ?? "-" }, select: { email: true } });
      const sameEmail = constantTimeEqual(parsed.data.email, owner?.email ?? "");

      // SEC-34 (R1, R2): o hash da senha nova é calculado ANTES da transação e FORA dela. Só quem já provou token VIVO e e-mail CERTO paga bcrypt (as
      // recusas continuam sem pagar nada: nenhum oráculo novo). Se a faixa estiver cheia, 503 aqui: o token ainda NÃO foi tocado (nada de `usedAt`,
      // nem de `emailFailures`) e o mesmo link funciona na próxima tentativa. Nunca se espera a faixa com transação nem conexão do pool seguradas.
      // A DECISÃO continua sendo só a do UPDATE no banco (ST-68): esta leitura apenas escolhe se vale calcular o hash; se o claim perder a corrida,
      // o hash é descartado (1 hash a mais, só para quem tinha o token e o e-mail).
      let passwordHash: string | null = null;
      if (resetToken && sameEmail && !resetToken.usedAt && resetToken.expiresAt.getTime() >= Date.now() && resetToken.emailFailures < RESET_MAX_EMAIL_FAILURES) {
        try {
          passwordHash = await passwordHasher.hash(parsed.data.newPassword, clientKey(clientIpOf(request)));
        } catch (error) {
          if (error instanceof ServerBusyError) return sendServerBusy(reply);
          throw error;
        }
      }
      // Gancho só de TESTE (ST-69: honrado só com NODE_ENV=test, sem receber dado): deixa um teste atrasar o pedido entre a leitura de cima
      // e o UPDATE, para provar que a decisão não depende da leitura velha.
      await runBeforeClaimHook();

      // ST-68: a DECISÃO sai NO BANCO, numa instrução só, com o relógio do banco. Lê-la antes (live/sameEmail em memória) deixava uma rajada
      // paralela ver o token "vivo" antes de qualquer falha ser gravada: um palpite certo passava mesmo depois de 5 falhas, e duas
      // requisições certas simultâneas usavam o token 2×. O UPDATE trava a linha; quem chega depois reavalia o WHERE já com o resultado dos
      // anteriores. (a) e-mail certo: marca `usedAt` (consome o token); (b) e-mail errado: soma a falha e, na 5ª, invalida o token.
      // Para token que não existe, a mesma instrução roda sobre 0 linhas (mesmo trabalho em todos os ramos).
      const outcome = await prisma.$transaction(async (tx) => {
        // SEC-38 (mesma ideia do SEC-35): só o ramo "e-mail errado" GRAVA (soma `emailFailures`) e por isso espera o fsync do commit, o que o torna mais lento que as
        // outras recusas quando o disco está disputado. Na RECUSA (e-mail que não bate ou token que não existe) o commit não espera o disco (`set_config(..., true)` =
        // SET LOCAL, só nesta transação; perder a contagem de uma falha num crash de ~200 ms é aceitável). Com o e-mail CERTO a troca de senha e o consumo do token
        // seguem DURÁVEIS (`on`): nunca se confirma ao dono uma senha nova que um crash desfaria. É a 1ª instrução em TODOS os ramos que chegam ao banco.
        await tx.$executeRaw`SELECT set_config('synchronous_commit', ${sameEmail ? "on" : "off"}, true)`;
        const claimed = await tx.$queryRaw<{ id: string }[]>`
          UPDATE "PasswordResetToken"
             SET "usedAt" = CASE WHEN ${sameEmail}::boolean THEN ${NOW} ELSE "usedAt" END,
                 "emailFailures" = CASE WHEN ${sameEmail}::boolean THEN "emailFailures" ELSE "emailFailures" + 1 END,
                 "expiresAt" = CASE WHEN NOT ${sameEmail}::boolean AND "emailFailures" + 1 >= ${RESET_MAX_EMAIL_FAILURES} THEN ${NOW} ELSE "expiresAt" END
           WHERE "id" = ${resetToken?.id ?? "-"} AND "usedAt" IS NULL AND "expiresAt" >= ${NOW} AND "emailFailures" < ${RESET_MAX_EMAIL_FAILURES}
          RETURNING "id"`;
        if (claimed.length !== 1 || !sameEmail || !resetToken) return null;
        // Defensivo: o banco deu o token mas a leitura de cima não o achou vivo (relógio do app e do banco discordando no limite do vencimento),
        // então NÃO há hash pronto. Hash aqui dentro não pode (R2); desfaz o claim (o token volta a valer) e responde a recusa genérica.
        if (!passwordHash) throw new ResetHashNotReady();
        // Na MESMA transação do consumo do token: se a troca da senha falhar, o token volta a valer (nada de token queimado sem senha nova).
        // tokenVersion+1: redefinir a senha derruba todas as sessões abertas (token roubado inclusive).
        await tx.user.update({ where: { id: resetToken.userId }, data: { passwordHash, tokenVersion: { increment: 1 } } });
        return resetToken.userId;
      }).catch((error: unknown) => {
        if (error instanceof ResetHashNotReady) return null; // o claim foi desfeito junto com a transação: o token continua valendo
        throw error;
      });
      if (!outcome || !resetToken) {
        securityEvent(request, "password_reset_refused", { email: parsed.data.email, reason: "TOKEN_REFUSED" }); // o mesmo evento para token morto, e-mail errado ou inexistente
        await padToMinimum(startedAt, RESET_FAIL_MIN_DURATION_MS, "reset");
        return reply.code(400).send({ error: "token inválido ou expirado" });
      }

      disconnectUser(outcome);
      securityEvent(request, "password_reset_done", { userId: outcome });
      return { ok: true };
    },
  );
};

export default authRoutes;
