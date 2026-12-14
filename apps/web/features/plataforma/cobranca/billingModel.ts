import type { ManualPaymentMethod, PlatformPlanOption, PlatformSubscriptionPayment } from "@meucardapio/shared-types";
import { DEFAULT_STORE_TIMEZONE } from "@/shared/format/storeTime";

// COBRANÇA DA LOJA (back-office): rótulos e contas de TELA. Quem decide se a ação vale é a API (routes/platformBilling.ts);
// aqui só se escolhe quais botões mostrar.

export const METHOD_LABEL: Record<ManualPaymentMethod, string> = {
  PIX: "Pix direto",
  TRANSFERENCIA: "Transferência",
  DINHEIRO: "Dinheiro",
  BOLETO: "Boleto",
  CARTAO: "Cartão",
  OUTRO: "Outra forma",
};

export const PAYMENT_STATUS_LABEL: Record<string, string> = {
  PENDENTE: "Pendente",
  APROVADO: "Aprovado",
  REJEITADO: "Rejeitado",
  EXPIRADO: "Expirado",
  REEMBOLSADO: "Reembolsado",
  EM_ANALISE: "Em análise",
  CANCELADO: "Cancelado",
  ESTORNO_PENDENTE: "Estorno pendente",
  CONTESTADO: "Contestado",
};

export function paymentSource(payment: Pick<PlatformSubscriptionPayment, "manual" | "method">): string {
  if (!payment.manual) return "Mercado Pago";
  return payment.method ? `${METHOD_LABEL[payment.method]} (manual)` : "Manual";
}

type SubscriptionLike = { status: string; currentPeriodEnd: string | null } | null;

/** Quais ações de cobrança fazem sentido agora (a API confere de novo). */
export function billingActions(subscription: SubscriptionLike, now: number = Date.now()) {
  const paidRunning = Boolean(subscription && subscription.status !== "TRIAL" && subscription.currentPeriodEnd && Date.parse(subscription.currentPeriodEnd) > now);
  return {
    changePlan: paidRunning,
    cancel: subscription?.status === "ACTIVE",
    resume: subscription?.status === "CANCELED" && paidRunning,
  };
}

/** Planos que o formulário oferece: os à venda e, se a loja estiver num plano fora da venda, também ele. */
export function planChoices(plans: PlatformPlanOption[], currentPlanCode: string | null): PlatformPlanOption[] {
  return plans.filter((plan) => plan.active || plan.code === currentPlanCode);
}

/** Hoje ("AAAA-MM-DD") no fuso da operação, para o campo de data. */
export function todayInput(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: DEFAULT_STORE_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/**
 * Data do campo → instante do pagamento. Hoje vira "agora" (a API recusa data no futuro); outro dia vira o meio do dia (15h UTC = 12h em
 * Brasília), que cai no mesmo dia em qualquer fuso do Brasil.
 */
export function paidAtFromInput(day: string, now: Date = new Date()): string {
  if (day === todayInput(now)) return now.toISOString();
  return `${day}T15:00:00.000Z`;
}
