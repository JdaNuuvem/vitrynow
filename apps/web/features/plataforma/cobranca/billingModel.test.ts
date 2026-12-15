import { describe, expect, it } from "vitest";
import { addYearsInput, billingActions, courtesyUntilFromInput, paidAtFromInput, paymentSource, planChoices, todayInput } from "./billingModel";

const NOW = Date.parse("2026-12-14T12:00:00.000Z");
const future = "2027-01-10T12:00:00.000Z";
const past = "2026-12-01T12:00:00.000Z";

describe("cobrança: quais ações aparecem", () => {
  it("assinatura paga em dia: troca de plano e cancelamento", () => {
    expect(billingActions({ status: "ACTIVE", currentPeriodEnd: future }, NOW)).toEqual({ changePlan: true, cancel: true, resume: false });
  });

  it("cancelada com período pago correndo: troca de plano e desfazer", () => {
    expect(billingActions({ status: "CANCELED", currentPeriodEnd: future }, NOW)).toEqual({ changePlan: true, cancel: false, resume: true });
  });

  it("cancelada e vencida: nada além de registrar pagamento", () => {
    expect(billingActions({ status: "CANCELED", currentPeriodEnd: past }, NOW)).toEqual({ changePlan: false, cancel: false, resume: false });
  });

  it("em teste ou sem assinatura: sem troca de plano (registre um pagamento com o plano)", () => {
    expect(billingActions({ status: "TRIAL", currentPeriodEnd: future }, NOW)).toEqual({ changePlan: false, cancel: false, resume: false });
    expect(billingActions(null, NOW)).toEqual({ changePlan: false, cancel: false, resume: false });
  });

  it("ativa mas vencida ainda pode ser cancelada (a API decide o resto)", () => {
    expect(billingActions({ status: "ACTIVE", currentPeriodEnd: past }, NOW)).toEqual({ changePlan: false, cancel: true, resume: false });
  });
});

describe("cobrança: formulário", () => {
  const plans = [
    { code: "BASICO", name: "Básico", priceCents: 9900, active: true },
    { code: "ANTIGO", name: "Antigo", priceCents: 4900, active: false },
    { code: "PRO", name: "Pro", priceCents: 19900, active: true },
  ];

  it("oferece os planos à venda e mantém o plano atual mesmo fora da venda", () => {
    expect(planChoices(plans, null).map((p) => p.code)).toEqual(["BASICO", "PRO"]);
    expect(planChoices(plans, "ANTIGO").map((p) => p.code)).toEqual(["BASICO", "ANTIGO", "PRO"]);
  });

  it("hoje é contado no fuso da operação (23h de Brasília ainda é o mesmo dia)", () => {
    expect(todayInput(new Date("2026-12-15T02:00:00.000Z"))).toBe("2026-12-14");
    expect(todayInput(new Date("2026-12-15T03:30:00.000Z"))).toBe("2026-12-15");
  });

  it("data de hoje vira o instante atual; outro dia vira meio-dia de Brasília", () => {
    const now = new Date("2026-12-14T18:45:00.000Z");
    expect(paidAtFromInput("2026-12-14", now)).toBe(now.toISOString());
    expect(paidAtFromInput("2026-12-10", now)).toBe("2026-12-10T15:00:00.000Z");
  });

  it("origem do pagamento", () => {
    expect(paymentSource({ manual: false, method: null })).toBe("Mercado Pago");
    expect(paymentSource({ manual: true, method: "PIX" })).toBe("Pix direto (manual)");
    expect(paymentSource({ manual: true, method: null })).toBe("Manual");
  });
});

describe("cortesia: datas", () => {
  it("soma anos e ajusta 29/02", () => {
    expect(addYearsInput("2026-12-15", 5)).toBe("2031-12-15");
    expect(addYearsInput("2028-02-29", 1)).toBe("2029-02-28");
  });
  it("fim do dia no fuso da operação", () => {
    expect(courtesyUntilFromInput("2028-12-15", "America/Sao_Paulo")).toBe("2028-12-16T02:59:59.000Z");
    expect(courtesyUntilFromInput("2028-12-15", "UTC")).toBe("2028-12-15T23:59:59.000Z");
  });
});
