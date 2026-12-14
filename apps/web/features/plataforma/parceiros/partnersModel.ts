import {
  formatRateBps,
  PARTNER_COMMISSION_RATE_BPS,
  type PartnerCommissionKindName,
  type PartnerCommissionStatus,
  type PartnerLinkSource,
  type PlatformPartnerCommission,
} from "@meucardapio/shared-types";
import { DEFAULT_STORE_TIMEZONE, zonedToUtc } from "@/shared/format/storeTime";
import { todayInput } from "../cobranca/billingModel";

// PARCEIROS (back-office): rótulos e contas de TELA. Quem decide e calcula a comissão é a API (lib/partnerCommission.ts); aqui só se
// mostra e se prevê o total que a pessoa vai confirmar (o servidor confere de novo e recusa se mudou).

export const KIND_LABEL: Record<PartnerCommissionKindName, string> = {
  IMPLEMENTATION: "Implementação",
  MONTHLY: "Mensalidade",
  REVERSAL: "Estorno",
};

export const COMMISSION_STATUS_LABEL: Record<PartnerCommissionStatus, string> = { pending: "A pagar", paid: "Paga", canceled: "Cancelada" };
export const COMMISSION_STATUS_TONE = { pending: "warning", paid: "success", canceled: "neutral" } as const satisfies Record<PartnerCommissionStatus, string>;

export const SOURCE_LABEL: Record<PartnerLinkSource, string> = { SIGNUP: "Link de indicação", PLATFORM: "Vinculada pela equipe" };

/** "30% da implementação e 5% de cada mensalidade" (dos percentuais de shared-types, nunca digitados aqui). */
export const RATE_SUMMARY = `${formatRateBps(PARTNER_COMMISSION_RATE_BPS.IMPLEMENTATION)} da implementação e ${formatRateBps(PARTNER_COMMISSION_RATE_BPS.MONTHLY)} de cada mensalidade`;

/** O que entra no "Pagar até": fim do dia escolhido no fuso da operação; hoje = agora. */
export function untilFromInput(day: string, now: Date = new Date()): string {
  if (day === todayInput(now)) return now.toISOString();
  const [y, m, d] = day.split("-").map(Number);
  return new Date(zonedToUtc(y, m, d, 23, 59, DEFAULT_STORE_TIMEZONE).getTime() + 59_999).toISOString();
}

/** Comissões em aberto ganhas até `untilIso` e a soma delas (estornos entram negativos). */
export function pendingUntil(commissions: PlatformPartnerCommission[], untilIso: string) {
  const items = commissions.filter((c) => c.status === "pending" && c.earnedAt <= untilIso);
  return { items, totalCents: items.reduce((sum, c) => sum + c.amountCents, 0) };
}

/** Texto da coluna "Situação" de uma comissão. */
export function commissionNote(commission: PlatformPartnerCommission): string | null {
  if (commission.status === "canceled") return commission.cancelReason;
  if (commission.kind === "REVERSAL") return "Descontado do próximo pagamento";
  return null;
}
