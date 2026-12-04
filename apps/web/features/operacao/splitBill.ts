// DIVIDIR A CONTA com cálculo automático. Só a tela usa: o resultado vira as partes do POST /api/tables/:id/receive,
// e o servidor confere que somam o total (centavo a centavo). Nada aqui inventa regra de preço: o total vem de closeTotals.

/**
 * Reparte `totalCents` em inteiros proporcionais aos pesos e que SOMAM exatamente o total (maiores restos ficam com o
 * centavo que sobra; empate: quem vem primeiro). Peso total 0 = tudo zero.
 */
export function apportion(totalCents: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((a, w) => a + Math.max(0, w), 0);
  if (sum <= 0 || totalCents <= 0) return weights.map(() => 0);
  const exact = weights.map((w) => (totalCents * Math.max(0, w)) / sum);
  const floor = exact.map(Math.floor);
  let left = totalCents - floor.reduce((a, b) => a + b, 0);
  const order = exact.map((v, i) => ({ i, rest: v - floor[i] })).sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    floor[i] += 1;
    left -= 1;
  }
  return floor;
}

/** Dividir igual: 141,57 por 3 = 47,19 cada. Centavo que não divide vai para as primeiras pessoas. */
export function splitEqual(totalCents: number, people: number): number[] {
  return apportion(totalCents, Array.from({ length: Math.max(1, Math.floor(people)) }, () => 1));
}

/** Por valor: as pessoas digitam o delas e a ÚLTIMA paga o resto (negativo = os valores passam do total). */
export function lastPaysRest(totalCents: number, typedCents: readonly number[]): number {
  return totalCents - typedCents.reduce((a, b) => a + b, 0);
}

export type ItemLine = { key: string; cents: number };

/**
 * Pelo que cada um consumiu: cada linha da conta é de uma ou mais pessoas (dividida igual entre elas). Taxa de serviço e
 * desconto entram na proporção do consumo de cada um (o total já vem com eles). O que ninguém marcou fica em `unassignedCents`.
 */
export function splitByItems(totalCents: number, lines: readonly ItemLine[], owners: Readonly<Record<string, readonly number[]>>, people: number) {
  const consumed = Array.from({ length: people }, () => 0);
  let unassigned = 0;
  for (const line of lines) {
    const who = (owners[line.key] ?? []).filter((p) => p >= 0 && p < people);
    if (!who.length) unassigned += line.cents;
    else for (const p of who) consumed[p] += line.cents / who.length;
  }
  const shares = apportion(totalCents, [...consumed, unassigned]);
  return { shares: shares.slice(0, people), unassignedCents: shares[people], consumedCents: consumed };
}

/** Centavos para o campo de valor da tela ("47,19"). */
export const centsToInput = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");
