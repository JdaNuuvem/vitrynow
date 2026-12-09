// RECEITA (ficha técnica): contas da tela, puras e testadas. Custo pelo custo médio ATUAL do insumo
// (unitCostMillicents = milésimos de centavo por unidade BASE: g, ml ou un).

/** Custo de uma linha em centavos (arredondado). Sem quantidade ou sem custo = 0. */
export function lineCostCents(quantityBase: number | null, unitCostMillicents: number | undefined) {
  if (!quantityBase || quantityBase <= 0) return 0;
  return Math.round((quantityBase * (unitCostMillicents ?? 0)) / 1000);
}

export type CostTone = "ok" | "warn" | "danger" | "none";

/**
 * Peso do custo no preço (CMV). Faixas usuais de restaurante: até 35% saudável, até 45% atenção, acima disso alto.
 * São só uma referência visual: nada é bloqueado.
 */
export function costShare(costCents: number, priceCents: number | undefined): { percent: number | null; tone: CostTone } {
  if (!priceCents || priceCents <= 0 || costCents <= 0) return { percent: null, tone: "none" };
  const percent = (costCents * 100) / priceCents;
  return { percent, tone: percent <= 35 ? "ok" : percent <= 45 ? "warn" : "danger" };
}

export const COST_TONE_LABEL: Record<CostTone, string> = {
  ok: "Custo saudável",
  warn: "Custo alto, fique de olho",
  danger: "Custo muito alto para o preço",
  none: "",
};
