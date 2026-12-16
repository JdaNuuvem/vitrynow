import { describe, expect, it } from "vitest";
import type { PlanStatus } from "@/core/domain/store";
import { PLATFORM_SUSPENDED_MESSAGE, describePlanBanner, shouldShowPlanBanner } from "./planBanner";

const base: PlanStatus = { trialEndsAt: "2026-01-01T00:00:00Z", daysLeft: 0, state: "expired" };

describe("faixa do plano (A20)", () => {
  it("teste grátis em andamento e terminado", () => {
    expect(describePlanBanner({ ...base, state: "warning", daysLeft: 1 }).message).toBe("Seu teste grátis acaba em 1 dia");
    expect(describePlanBanner({ ...base, subscription: { state: "expired", currentPeriodEnd: null, daysLeft: 0, phase: "READ_ONLY" } }).message)
      .toBe("Seu teste grátis terminou. A loja está só para consulta");
  });
  it("assinatura paga vencida não aparece como teste grátis", () => {
    const view = describePlanBanner({ ...base, subscription: { state: "past_due", currentPeriodEnd: "2026-11-01T00:00:00Z", daysLeft: 0, phase: "SUSPENDED" } });
    expect(view).toEqual({ tone: "error", message: "Sua assinatura venceu. A loja está suspensa" });
    expect(describePlanBanner({ ...base, subscription: { state: "expired", currentPeriodEnd: "2026-11-01T00:00:00Z", daysLeft: 0 } }).message).toBe("Sua assinatura terminou");
  });
  it("cancelada no período avisa (mesmo com o resumo 'active')", () => {
    const plan: PlanStatus = { ...base, state: "active", daysLeft: 12, subscription: { state: "canceled", currentPeriodEnd: "2026-12-27T00:00:00Z", daysLeft: 12 } };
    expect(shouldShowPlanBanner(plan)).toBe(true);
    expect(describePlanBanner(plan)).toEqual({ tone: "warning", message: "Sua assinatura foi cancelada e termina em 12 dias" });
  });
  it("em dia não mostra; sem detalhe, vencido fica neutro", () => {
    expect(shouldShowPlanBanner({ ...base, state: "active", subscription: { state: "active", currentPeriodEnd: null, daysLeft: 20 } })).toBe(false);
    expect(shouldShowPlanBanner(null)).toBe(false);
    expect(describePlanBanner(base).message).toBe("Seu plano venceu");
  });
});

describe("faixa da loja suspensa pela plataforma (A33)", () => {
  it("aparece mesmo com o plano em dia e diz o que ainda dá para fazer", () => {
    const plan: PlanStatus = { ...base, state: "active", daysLeft: 20, subscription: { state: "active", currentPeriodEnd: null, daysLeft: 20, platformSuspended: true } };
    expect(shouldShowPlanBanner(plan)).toBe(true);
    expect(describePlanBanner(plan)).toEqual({ tone: "error", message: PLATFORM_SUSPENDED_MESSAGE });
    expect(PLATFORM_SUSPENDED_MESSAGE).toContain("pagar o plano, trocar a senha e sair de todos os aparelhos");
  });
  it("vem antes da frase do plano vencido", () => {
    const plan: PlanStatus = { ...base, subscription: { state: "past_due", currentPeriodEnd: "2026-11-01T00:00:00Z", daysLeft: 0, phase: "SUSPENDED", platformSuspended: true } };
    expect(describePlanBanner(plan).message).toBe(PLATFORM_SUSPENDED_MESSAGE);
  });
  it("sem a suspensão, nada muda", () => {
    expect(shouldShowPlanBanner({ ...base, state: "active", subscription: { state: "active", currentPeriodEnd: null, daysLeft: 20, platformSuspended: false } })).toBe(false);
  });
});
