import type { Prisma } from "@meucardapio/db";
import { PARTNER_PASSWORD_LINK_HOURS, PARTNER_PORTAL_PATH, type PlatformPartnerPortal } from "@meucardapio/shared-types";
import { sendPartnerPasswordLinkEmail } from "./email";
import { hashToken, newSecretToken } from "./tokenHash";

// ACESSO AO PORTAL DO PARCEIRO (14/12/2026): links de convite e de senha nova (uso único, só o hash no banco) e a situação do acesso
// mostrada na ficha do parceiro no back-office. Quem cria o link: a equipe (ficha do parceiro) ou o próprio parceiro ("Esqueci a senha").

const LINK_MS = PARTNER_PASSWORD_LINK_HOURS * 60 * 60 * 1000;
export type PartnerLinkPurpose = "invite" | "reset";

/** Um link válido por vez: o novo apaga os que ainda não foram usados. */
export async function issuePartnerLink(tx: Prisma.TransactionClient, partnerId: string, purpose: PartnerLinkPurpose, now: Date) {
  await tx.partnerPasswordLink.deleteMany({ where: { partnerId, usedAt: null } });
  const token = newSecretToken("pp_");
  const expiresAt = new Date(now.getTime() + LINK_MS);
  await tx.partnerPasswordLink.create({ data: { partnerId, purpose, tokenHash: hashToken(token), expiresAt } });
  return { token, expiresAt };
}

/** O token vai no fragmento (#): não chega ao servidor web nem aos logs, e a página o tira da barra de endereço ao ler. */
export const partnerLinkUrl = (token: string) =>
  `${(process.env.WEB_ORIGIN ?? "http://localhost:3000").replace(/\/+$/, "")}${PARTNER_PORTAL_PATH}/senha#token=${token}`;

export function sendPartnerLink(email: string, token: string, purpose: PartnerLinkPurpose): Promise<boolean> {
  return sendPartnerPasswordLinkEmail({ to: email, url: partnerLinkUrl(token), purpose, hours: PARTNER_PASSWORD_LINK_HOURS }).catch(() => false);
}

type AccessRow = {
  passwordHash: string | null;
  lastLoginAt: Date | null;
  passwordLinks: { expiresAt: Date; usedAt: Date | null; purpose: string }[];
};

/** Situação do acesso (só o link mais novo conta). `passwordLinks` vem ordenado do mais novo para o mais antigo. */
export function partnerPortalView(row: AccessRow, now: Date): PlatformPartnerPortal {
  const link = row.passwordLinks.find((l) => !l.usedAt);
  const linkValid = link && link.expiresAt > now ? link : undefined;
  if (row.passwordHash) return { status: "active", linkExpiresAt: linkValid?.expiresAt.toISOString() ?? null, lastLoginAt: row.lastLoginAt?.toISOString() ?? null };
  if (linkValid) return { status: "invited", linkExpiresAt: linkValid.expiresAt.toISOString(), lastLoginAt: row.lastLoginAt?.toISOString() ?? null };
  return { status: link ? "invite_expired" : "none", linkExpiresAt: null, lastLoginAt: row.lastLoginAt?.toISOString() ?? null };
}
