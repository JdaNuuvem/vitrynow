import type { PartnerCommissionStatus, PartnerStoreSituation } from "@meucardapio/shared-types";

// PORTAL DO PARCEIRO: rótulos do ponto de vista de quem RECEBE a comissão. Os da regra e dos tipos de comissão vêm do back-office
// (plataforma/parceiros/partnersModel), para as duas telas dizerem o mesmo.

type Tone = "success" | "warning" | "danger" | "info" | "neutral";

/** Situação da loja indicada, resumida (o portal não mostra detalhe interno da cobrança). Rótulos curtos: cabem no celular. */
export const STORE_SITUATION: Record<PartnerStoreSituation, { label: string; tone: Tone }> = {
  paying: { label: "Em dia", tone: "success" },
  due_soon: { label: "Vence logo", tone: "info" },
  canceling: { label: "Cancelando", tone: "warning" },
  overdue: { label: "Atrasada", tone: "danger" },
  trial: { label: "Em teste", tone: "info" },
  trial_expired: { label: "Teste acabou", tone: "warning" },
  churned: { label: "Cancelada", tone: "neutral" },
  off: { label: "Desligada", tone: "neutral" },
};

/** "Plano Pro · desde 30/10/2026" (sem plano: em teste ou sem assinatura). */
export function storeDetail(planName: string | null, situation: PartnerStoreSituation, since: string): string {
  const plan = planName ? `Plano ${planName}` : situation === "trial" ? "Em teste" : "Sem plano";
  return `${plan} · desde ${since}`;
}

export const PORTAL_COMMISSION_STATUS: Record<PartnerCommissionStatus, { label: string; tone: Tone }> = {
  pending: { label: "A receber", tone: "warning" },
  paid: { label: "Recebida", tone: "success" },
  canceled: { label: "Cancelada", tone: "neutral" },
};
