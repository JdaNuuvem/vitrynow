import type { FastifyReply, FastifyRequest } from "fastify";
import { prisma } from "@meucardapio/db";
import type { PLATFORM_MFA_PURPOSES } from "@meucardapio/shared-types";
import { spendProof } from "./mfa";
import { clientIpOf } from "./clientIp";
import { clientKey } from "./clientKey";
import { ServerBusyError, sendServerBusy } from "../shared/errors";
import { DUMMY_HASH, bcryptPasswordHasher as passwordHasher } from "../shared/passwordHasher";

type Purpose = Exclude<(typeof PLATFORM_MFA_PURPOSES)[number], "platform_login">;

/**
 * Reautenticação da equipe da plataforma para mudança sensível: a senha de quem faz, de novo, + o comprovante de uso único do código por
 * e-mail (`x-mfa-challenge`, do /api/platform/mfa/verify com o MESMO propósito). Se faltar algo, já RESPONDE e devolve `false`.
 * Mesmas respostas da cobrança e da equipe: 403 REAUTH_FAILED (senha), 403 MFA_REQUIRED (código), 503 (faixa do hash cheia).
 */
export async function confirmPlatformIdentity(request: FastifyRequest, reply: FastifyReply, password: string, purpose: Purpose): Promise<boolean> {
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
  if (typeof challengeId !== "string" || !(await spendProof(actorId, challengeId, purpose))) {
    reply.code(403).send({ error: "Confirmação de segurança necessária.", code: "MFA_REQUIRED", purpose });
    return false;
  }
  return true;
}
