import {
  formatRateBps,
  PARTNER_COMMISSION_RATE_BPS,
  type PartnerCommissionKindName,
  type PartnerCommissionStatus,
  type PartnerLinkSource,
  type PlatformPartnerCommission,
  type PlatformPartnerPortal,
} from "@meucardapio/shared-types";
import { DEFAULT_STORE_TIMEZONE, zonedToUtc } from "@/shared/format/storeTime";
import { todayInput } from "../cobranca/billingModel";
import { formatClock, formatDay } from "../gestao/businessModel";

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
export function commissionNote(commission: Pick<PlatformPartnerCommission, "status" | "kind" | "cancelReason">): string | null {
  if (commission.status === "canceled") return commission.cancelReason;
  if (commission.kind === "REVERSAL") return "Descontado do próximo pagamento";
  return null;
}

const when = (iso: string) => `${formatDay(iso)} às ${formatClock(iso)}`;

/** Acesso ao portal do parceiro (/parceiro), na ficha: a frase da situação e o selo. */
export function portalSummary(portal: PlatformPartnerPortal): { label: string; tone: "success" | "warning" | "neutral"; detail: string } {
  if (portal.status === "active") {
    return { label: "Com acesso", tone: "success", detail: portal.lastLoginAt ? `Última entrada em ${when(portal.lastLoginAt)}.` : "Criou a senha e ainda não entrou." };
  }
  if (portal.status === "invited") {
    return { label: "Convite enviado", tone: "warning", detail: `O link para criar a senha vale até ${when(portal.linkExpiresAt!)}.` };
  }
  if (portal.status === "invite_expired") return { label: "Convite vencido", tone: "neutral", detail: "O link venceu antes de a senha ser criada. Mande outro." };
  return { label: "Sem acesso", tone: "neutral", detail: "Mande o convite: o parceiro recebe um link por e-mail para criar a senha e acompanhar as comissões." };
}
