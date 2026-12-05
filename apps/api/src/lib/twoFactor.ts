import { randomInt } from "node:crypto";
import { prisma } from "@meucardapio/db";
import { RECOVERY_CODE_COUNT, normalizeRecoveryCode, type TwoFactorStatusView } from "@meucardapio/shared-types";
import { decryptSecret, encryptSecret } from "./paymentCrypto";
import { mfaHmac } from "./securityConfig";
import { hashToken, newSecretToken } from "./tokenHash";

// VERIFICAÇÃO EM DUAS ETAPAS: regras do servidor (as rotas ficam em routes/twoFactor.ts).
// - O segredo do app fica CIFRADO (AES-GCM da lib/paymentCrypto, AAD própria por usuário: copiar o texto cifrado para outra conta não decifra).
// - Códigos de recuperação: só o HMAC fica no banco (chave do MFA, fora do banco), uso único.
// - Entrada pela metade (LoginTicket): a senha conferiu; vale 10 min e 5 códigos errados. Por CONTA, 10 errados em 15 min trancam a
//   segunda etapa por 15 min (quem tem a senha não testa o milhão de códigos abrindo ticket novo).

export const LOGIN_TICKET_TTL_MS = 10 * 60 * 1000;
export const LOGIN_TICKET_MAX_ATTEMPTS = 5;
export const ACCOUNT_LOCK_WINDOW_MS = 15 * 60 * 1000;
export const ACCOUNT_LOCK_FAILURES = 10;
export const EMAIL_RESEND_COOLDOWN_MS = 60 * 1000;

const totpContext = (user: { id: string; storeId: string }) => ({ storeId: user.storeId, provider: "totp", field: user.id });
export const sealTotpSecret = (user: { id: string; storeId: string }, secret: string) => encryptSecret(secret, totpContext(user));
export const openTotpSecret = (user: { id: string; storeId: string }, sealed: string) => decryptSecret(sealed, totpContext(user));

// Sem 0/O, 1/I/L: o código é lido no papel e digitado à mão.
const RECOVERY_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const recoveryHash = (userId: string, code: string) => mfaHmac(`recovery:${userId}:${normalizeRecoveryCode(code)}`);

function newRecoveryCode(): string {
  const chars = Array.from({ length: 8 }, () => RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)]).join("");
  return `${chars.slice(0, 4)}-${chars.slice(4)}`;
}

/** Troca TODOS os códigos de recuperação e devolve os novos (a única vez que aparecem). */
export async function replaceRecoveryCodes(userId: string): Promise<string[]> {
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, newRecoveryCode);
  await prisma.$transaction([
    prisma.twoFactorRecoveryCode.deleteMany({ where: { userId } }),
    prisma.twoFactorRecoveryCode.createMany({ data: codes.map((code) => ({ userId, codeHash: recoveryHash(userId, code) })) }),
  ]);
  return codes;
}

/** Gasta um código de recuperação (uso único, à prova de corrida: o updateMany condicional é o portão). */
export async function spendRecoveryCode(userId: string, code: string, now = new Date()): Promise<boolean> {
  const result = await prisma.twoFactorRecoveryCode.updateMany({ where: { userId, codeHash: recoveryHash(userId, code), usedAt: null }, data: { usedAt: now } });
  return result.count === 1;
}

export async function twoFactorStatus(userId: string): Promise<TwoFactorStatusView> {
  const [user, left] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { twoFactorMethod: true, twoFactorEnabledAt: true } }),
    prisma.twoFactorRecoveryCode.count({ where: { userId, usedAt: null } }),
  ]);
  return { method: user.twoFactorMethod, enabledAt: user.twoFactorEnabledAt?.toISOString() ?? null, recoveryCodesLeft: user.twoFactorMethod ? left : 0 };
}

/** Abre a entrada pela metade e devolve o ticket (só existe na resposta; no banco, o resumo). */
export async function openLoginTicket(userId: string, now = new Date()): Promise<{ id: string; ticket: string }> {
  const ticket = newSecretToken("lt_");
  const row = await prisma.loginTicket.create({ data: { userId, tokenHash: hashToken(ticket), expiresAt: new Date(now.getTime() + LOGIN_TICKET_TTL_MS) } });
  return { id: row.id, ticket };
}

export type TicketLookup =
  | { ok: true; ticket: { id: string; userId: string; attempts: number; emailChallengeId: string | null; emailSentAt: Date | null } }
  | { ok: false; reason: "EXPIRED" | "LOCKED" };

export async function findLoginTicket(ticket: string, now = new Date()): Promise<TicketLookup> {
  const row = await prisma.loginTicket.findUnique({ where: { tokenHash: hashToken(ticket) } });
  if (!row || row.usedAt || row.expiresAt <= now) return { ok: false, reason: "EXPIRED" };
  if (row.attempts >= LOGIN_TICKET_MAX_ATTEMPTS || (await accountLocked(row.userId, now))) return { ok: false, reason: "LOCKED" };
  return { ok: true, ticket: row };
}

/** Códigos errados da conta na janela (somando todos os tickets): passou do teto, tranca. */
export async function accountLocked(userId: string, now = new Date()): Promise<boolean> {
  const { _sum } = await prisma.loginTicket.aggregate({
    where: { userId, createdAt: { gte: new Date(now.getTime() - ACCOUNT_LOCK_WINDOW_MS) } },
    _sum: { attempts: true },
  });
  return (_sum.attempts ?? 0) >= ACCOUNT_LOCK_FAILURES;
}

export async function failLoginTicket(id: string): Promise<number> {
  const row = await prisma.loginTicket.update({ where: { id }, data: { attempts: { increment: 1 } }, select: { attempts: true } });
  return row.attempts;
}

/** Fecha o ticket (uso único). `false` = outro pedido já usou (corrida): não entra duas vezes. */
export async function closeLoginTicket(id: string, now = new Date()): Promise<boolean> {
  const result = await prisma.loginTicket.updateMany({ where: { id, usedAt: null }, data: { usedAt: now } });
  return result.count === 1;
}
