import type { PlanStatus } from "@/core/domain/store";

export type PlanBannerView = {
  tone: "info" | "warning" | "error";
  message: string;
};

const days = (n: number) => `${n} ${n === 1 ? "dia" : "dias"}`;

// A20: a faixa olhava só o estado resumido (/api/store/plan), e assinatura PAGA vencida aparecia como "teste grátis terminou";
// cancelada dentro do período não avisava. Com o detalhe da assinatura (/api/store/subscription) a frase diz o que é.
export function shouldShowPlanBanner(plan: PlanStatus | null): plan is PlanStatus {
  if (!plan) return false;
  const detail = plan.subscription?.state;
  return plan.state !== "active" || detail === "canceled" || detail === "past_due" || plan.subscription?.platformSuspended === true;
}

// A33: a suspensão pela plataforma (suporte) não tinha aviso no painel: o dono só via "Fale com o suporte" ao tentar salvar algo.
// Ela vem antes das frases do plano, porque é ela que trava o painel; o que a API ainda libera vai escrito na faixa.
export const PLATFORM_SUSPENDED_MESSAGE =
  "A loja foi suspensa pela plataforma e está só para consulta. Fale com o suporte. Você ainda pode pagar o plano, trocar a senha e sair de todos os aparelhos";

// BUG-051: o funcionário não paga o plano nem fala com o suporte em nome da loja; quem resolve é o dono.
export const STAFF_SUSPENDED_MESSAGE = "A loja foi suspensa pela plataforma e está só para consulta. Avise o dono da loja";

function phaseNote(plan: PlanStatus): string {
  const phase = plan.subscription?.phase;
  if (phase === "READ_ONLY") return ". A loja está só para consulta";
  if (phase === "SUSPENDED") return ". A loja está suspensa";
  return "";
}

export function describePlanBanner(plan: PlanStatus): PlanBannerView {
  const detail = plan.subscription;
  if (detail?.platformSuspended) return { tone: "error", message: PLATFORM_SUSPENDED_MESSAGE };
  if (detail?.state === "past_due") return { tone: "error", message: `Sua assinatura venceu${phaseNote(plan)}` };
  if (detail?.state === "canceled") return { tone: "warning", message: `Sua assinatura foi cancelada e termina em ${days(detail.daysLeft)}` };
  if (plan.state === "expired") {
    if (detail?.state === "expired" && detail.currentPeriodEnd) return { tone: "error", message: `Sua assinatura terminou${phaseNote(plan)}` };
    if (detail?.state === "trial" || detail?.state === "expired") return { tone: "error", message: `Seu teste grátis terminou${phaseNote(plan)}` };
    return { tone: "error", message: "Seu plano venceu" }; // sem o detalhe não dá para dizer se era teste ou plano pago
  }
  return {
    tone: plan.state === "warning" ? "warning" : "info",
    message: `Seu teste grátis acaba em ${days(plan.daysLeft)}`,
  };
}
