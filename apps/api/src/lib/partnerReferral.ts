import { prisma } from "@meucardapio/db";
import { normalizePartnerCode, PARTNER_CODE_PATTERN, partnerReferralPath } from "@meucardapio/shared-types";

// LINK DE INDICAÇÃO DO PARCEIRO: `<WEB_ORIGIN>/cadastro?parceiro=CODIGO`. O cadastro manda o código; a loja nasce vinculada ao parceiro.

/** Link pronto para mandar ao parceiro (sempre pela origem do app). */
export const partnerReferralUrl = (code: string) => `${(process.env.WEB_ORIGIN ?? "http://localhost:3000").replace(/\/+$/, "")}${partnerReferralPath(code)}`;

/** Código do link no cadastro: válido e de parceiro ATIVO ⇒ id do parceiro; qualquer outra coisa ⇒ null (nunca impede o cadastro). */
export async function partnerFromReferral(raw: string | undefined): Promise<string | null> {
  if (!raw) return null;
  const code = normalizePartnerCode(raw);
  if (!PARTNER_CODE_PATTERN.test(code)) return null;
  const partner = await prisma.partner.findUnique({ where: { code }, select: { id: true, disabledAt: true } });
  return partner && !partner.disabledAt ? partner.id : null;
}
