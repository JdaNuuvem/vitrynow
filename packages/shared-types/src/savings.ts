// "Quanto você economizou ao usar a Vitry" (pedido do dono, 16/12/2026): fonte ÚNICA da regra, usada pela API e pelo painel.
// Conta: cada venda feita na Vitry fora do iFood deixaria 25% de comissão no iFood. Economia = 25% do faturamento dessas vendas.
// Faturamento e "venda" são os MESMOS do relatório (API-21): pedido confirmado em diante, fora de "aguardando pagamento",
// total − gorjeta. Entram entrega e retirada (cardápio online, reels e pedido lançado no painel); ficam de fora o pedido de
// MESA (o iFood não atende o salão) e o pedido que veio PELO iFood (esse pagou a comissão).

/** Comissão do iFood usada na estimativa, em porcentagem do faturamento. Mudar aqui muda a API e o painel juntos. */
export const IFOOD_COMMISSION_PERCENT = 25;

/** Economia em centavos para um faturamento em centavos (arredonda para o centavo mais próximo). */
export function savedCentsFor(revenueCents: number, percent: number = IFOOD_COMMISSION_PERCENT): number {
  return Math.round((revenueCents * percent) / 100);
}

export type VitrySavingsBucket = {
  /** Vendas que entraram na conta (entrega e retirada, fora do iFood). */
  orderCount: number;
  /** Faturamento dessas vendas (total − gorjeta), em centavos. */
  revenueCents: number;
  /** Quanto a loja deixou de pagar de comissão: `savedCentsFor(revenueCents)`. */
  savedCents: number;
};

/** Resposta de GET /api/reports/savings (só o dono). */
export type VitrySavings = {
  /** Porcentagem usada na conta (hoje 25). O painel pode mostrar "considerando 25% de comissão do iFood". */
  commissionPercent: number;
  /** Desde a primeira venda da loja na Vitry. */
  allTime: VitrySavingsBucket & { since: string | null };
  /** Mês corrente no fuso da loja (`from` = dia 1, AAAA-MM-DD). */
  thisMonth: VitrySavingsBucket & { from: string };
};
