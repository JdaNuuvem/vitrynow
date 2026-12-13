import { prisma } from "@meucardapio/db";
import { TWO_FACTOR_ISSUER } from "@meucardapio/shared-types";
import { decryptSecret, encryptSecret } from "./paymentCrypto";
import { hashToken, newSecretToken } from "./tokenHash";
import { newTotpSecret, otpauthUrl } from "./totp";
import { ACCOUNT_LOCK_FAILURES, ACCOUNT_LOCK_WINDOW_MS, LOGIN_TICKET_MAX_ATTEMPTS, LOGIN_TICKET_TTL_MS } from "./twoFactor";

// APP AUTENTICADOR DA EQUIPE DA PLATAFORMA: obrigatório desde 13/12/2026, quando o back-office abriu para a internet.
// A entrada tem TRÊS etapas: senha → código do e-mail → código do app. As duas primeiras abrem um ticket (PlatformLoginTicket);
// só o código do app fecha a entrada e emite o cookie. Na primeira entrada (conta sem app), o ticket vem com o QR e o primeiro
// código confirma o app. As regras de tentativa são as do LoginTicket das lojas: 10 min e 5 códigos errados por ticket; 10 errados
// por conta em 15 min trancam a etapa.
// O segredo fica CIFRADO (lib/paymentCrypto). A AAD é própria da equipe: o texto cifrado de uma conta não decifra em outra, e
// também não decifra como segredo de usuário de loja.

const context = (adminId: string) => ({ storeId: "platform", provider: "platform_totp", field: adminId });
export const sealPlatformTotp = (adminId: string, secret: string) => encryptSecret(secret, context(adminId));
export const openPlatformTotp = (adminId: string, sealed: string) => decryptSecret(sealed, context(adminId));

/** Nome que aparece no app: separa a conta da equipe de uma conta de loja com o mesmo e-mail. */
export const PLATFORM_TOTP_ISSUER = `${TWO_FACTOR_ISSUER} Plataforma`;

/**
 * QR da primeira entrada. Reaproveita o pendente: quem leu o QR e errou o código não precisa ler outro.
 * Só chega aqui quem passou pela senha E pelo código do e-mail.
 */
export async function platformTotpSetup(admin: { id: string; email: string; totpPendingSecret: string | null }): Promise<{ secret: string; otpauthUrl: string }> {
  let secret = admin.totpPendingSecret ? openPlatformTotp(admin.id, admin.totpPendingSecret) : null;
  if (!secret) {
    secret = newTotpSecret();
    await prisma.platformAdmin.update({ where: { id: admin.id }, data: { totpPendingSecret: sealPlatformTotp(admin.id, secret) } });
  }
  return { secret, otpauthUrl: otpauthUrl(PLATFORM_TOTP_ISSUER, admin.email, secret) };
}

export async function openPlatformTicket(adminId: string, now = new Date()): Promise<string> {
  const ticket = newSecretToken("pt_");
  await prisma.platformLoginTicket.create({ data: { adminId, tokenHash: hashToken(ticket), expiresAt: new Date(now.getTime() + LOGIN_TICKET_TTL_MS) } });
  return ticket;
}

export type PlatformTicketLookup = { ok: true; ticket: { id: string; adminId: string } } | { ok: false; reason: "EXPIRED" | "LOCKED" };

export async function findPlatformTicket(ticket: string, now = new Date()): Promise<PlatformTicketLookup> {
  const row = await prisma.platformLoginTicket.findUnique({ where: { tokenHash: hashToken(ticket) } });
  if (!row || row.usedAt || row.expiresAt <= now) return { ok: false, reason: "EXPIRED" };
  if (row.attempts >= LOGIN_TICKET_MAX_ATTEMPTS || (await platformAccountLocked(row.adminId, now))) return { ok: false, reason: "LOCKED" };
  return { ok: true, ticket: { id: row.id, adminId: row.adminId } };
}

/** Códigos errados da conta na janela, somando todos os tickets: quem tem senha e e-mail não testa o milhão de códigos abrindo ticket novo. */
export async function platformAccountLocked(adminId: string, now = new Date()): Promise<boolean> {
  const { _sum } = await prisma.platformLoginTicket.aggregate({
    where: { adminId, createdAt: { gte: new Date(now.getTime() - ACCOUNT_LOCK_WINDOW_MS) } },
    _sum: { attempts: true },
  });
  return (_sum.attempts ?? 0) >= ACCOUNT_LOCK_FAILURES;
}

export async function failPlatformTicket(id: string): Promise<number> {
  const row = await prisma.platformLoginTicket.update({ where: { id }, data: { attempts: { increment: 1 } }, select: { attempts: true } });
  return row.attempts;
}

/** Uso único. `false` = outro pedido já usou o ticket (corrida): a sessão não nasce duas vezes. */
export async function closePlatformTicket(id: string, now = new Date()): Promise<boolean> {
  const result = await prisma.platformLoginTicket.updateMany({ where: { id, usedAt: null }, data: { usedAt: now } });
  return result.count === 1;
}
