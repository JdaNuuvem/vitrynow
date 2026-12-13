import { describe, expect, it } from "vitest";
import { accountFixture, overviewFixture } from "./businessFixture";
import { contactHref, deltaText, dueCaption, formatRate, groupCounts, monthLabel, monthLong, niceMax } from "./businessModel";

describe("gestão: regras de exibição", () => {
  it("conta cada aba juntando as situações da mesma forma que a API (BUSINESS_GROUPS)", () => {
    expect(groupCounts(overviewFixture().counts)).toEqual({ overdue: 3, due_soon: 2, trial: 3, paying: 2, inactive: 3, blocked: 1, all: 12 });
  });

  it("explica o vencimento conforme a situação (passado, hoje e futuro)", () => {
    expect(dueCaption({ situation: "overdue", daysToDue: -3 })).toBe("venceu há 3 dias");
    expect(dueCaption({ situation: "due_soon", daysToDue: 1 })).toBe("vence em 1 dia");
    expect(dueCaption({ situation: "trial_ending", daysToDue: 0 })).toBe("teste acaba hoje");
    expect(dueCaption({ situation: "trial_expired", daysToDue: -2 })).toBe("teste acabou há 2 dias");
    expect(dueCaption({ situation: "canceling", daysToDue: 12 })).toBe("acesso pago acaba em 12 dias");
    expect(dueCaption({ situation: "churned", daysToDue: -20 })).toBe("saiu há 20 dias");
    expect(dueCaption({ situation: "blocked", daysToDue: -1 })).toBe("venceu há 1 dia");
    expect(dueCaption({ situation: "paying", daysToDue: null })).toBe("");
  });

  it("compara com o mês anterior nomeado, sem inventar variação quando o anterior é zero", () => {
    expect(deltaText(25000, 54000, "nov/26")).toBe("↓ 54% vs nov/26");
    expect(deltaText(54000, 18000, "out/26")).toBe("↑ 200% vs out/26");
    expect(deltaText(18000, 18000, "out/26")).toBe("igual a out/26");
    expect(deltaText(18000, 0, "out/26")).toBeNull();
  });

  it("formata meses, taxas e o topo da escala do gráfico", () => {
    expect(monthLabel("2026-12")).toBe("dez/26");
    expect(monthLong("2026-03")).toBe("março de 2026");
    expect(formatRate(1 / 3)).toBe("33%");
    expect(formatRate(null)).toBe("—");
    expect(niceMax(54000)).toBe(60000);
    expect(niceMax(18000)).toBe(20000);
    expect(niceMax(25000)).toBe(25000);
    expect(niceMax(0)).toBe(0);
  });

  it("monta o WhatsApp com a mensagem da situação (data no fuso da operação); sem número, sem link", () => {
    const href = contactHref(accountFixture());
    expect(href).toMatch(/^https:\/\/wa\.me\/5511987654321\?text=/);
    expect(decodeURIComponent(href!.split("text=")[1])).toBe(
      "Olá! Aqui é da equipe Vitry, sobre a loja Pizzaria Gama. A assinatura venceu em 10/12/2026. Podemos ajudar com a renovação?",
    );
    expect(contactHref(accountFixture({ whatsapp: null }))).toBeNull();
  });
});
