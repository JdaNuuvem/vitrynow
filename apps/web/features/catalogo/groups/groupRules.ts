import type { OptionGroup } from "@/core/domain/optionGroups";

type Rule = Pick<OptionGroup, "priceMode" | "minSelect" | "maxSelect" | "maxPerOption">;

/** Regra do grupo em linguagem técnica curta (usada também na janela de grupos do produto). */
export function groupRule(group: Rule) {
  if (group.priceMode === "BASE") return "Preço-base · uma escolha obrigatória";
  const minimum = group.minSelect > 0 ? `Mínimo ${group.minSelect}` : "Opcional";
  const maximum = group.maxSelect === null ? "Sem limite de escolhas" : `Máximo ${group.maxSelect}`;
  return `${minimum} · ${maximum} · Até ${group.maxPerOption} por opção`;
}

/** A mesma regra como o CLIENTE entende: "Obrigatório · escolha 1", "Opcional · até 3". */
export function customerRule(group: Rule) {
  if (group.priceMode === "BASE") return "Obrigatório · escolha 1";
  const { minSelect: min, maxSelect: max } = group;
  const required = min > 0 ? "Obrigatório" : "Opcional";
  let count: string;
  if (max === null) count = min > 0 ? `escolha pelo menos ${min}` : "escolha quantos quiser";
  else if (min === max) count = `escolha ${max}`;
  else if (min > 0) count = `escolha de ${min} a ${max}`;
  else count = `escolha até ${max}`;
  const repeat = group.maxPerOption > 1 ? ` · pode repetir até ${group.maxPerOption}x` : "";
  return `${required} · ${count}${repeat}`;
}
