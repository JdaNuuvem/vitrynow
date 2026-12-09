"use client";

import { useState } from "react";
import { formatQty, unitCostLabel, type Ingredient } from "@/core/domain/stock";
import { Button, DataTable, Panel, StateMessage, StatusBadge } from "@/shared/design/components";
import type { MovementKind } from "../components/MovementForm";
import { useMoney } from "../useMoney";

export type IngredientFilter = "all" | "attention" | "negative" | "expiry" | "nocost" | "inactive";
const FILTERS: { id: IngredientFilter; label: string; match: (i: Ingredient) => boolean }[] = [
  { id: "all", label: "Em uso", match: (i) => i.active },
  { id: "attention", label: "Comprar", match: (i) => i.active && (i.lowStock || i.negative) },
  { id: "negative", label: "Negativos", match: (i) => i.active && i.negative },
  { id: "expiry", label: "Validade", match: (i) => i.active && (i.expiry === "EXPIRED" || i.expiry === "SOON") },
  { id: "nocost", label: "Sem preço", match: (i) => i.active && i.unitCostMillicents === 0 },
  { id: "inactive", label: "Desativados", match: (i) => !i.active },
];

// "2026-11-28" -> "28/11" (data de calendário, sem fuso).
export const shortDate = (isoDate: string) => `${isoDate.slice(8, 10)}/${isoDate.slice(5, 7)}`;

export function IngredientsTab({ ingredients, owner, stockValueCents, filter, onFilter, onEdit, onDuplicate, onToggleActive, onMove, onNew }: {
  ingredients: Ingredient[];
  owner: boolean;
  stockValueCents?: number;
  filter: IngredientFilter;
  onFilter: (filter: IngredientFilter) => void;
  onEdit: (ingredient: Ingredient) => void;
  onDuplicate: (ingredient: Ingredient) => void;
  onToggleActive: (ingredient: Ingredient) => Promise<string | null>;
  onMove: (kind: MovementKind, ingredient: Ingredient) => void;
  onNew: () => void;
}) {
  const { money } = useMoney();
  const [query, setQuery] = useState("");
  const [toggling, setToggling] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const term = query.trim().toLocaleLowerCase("pt-BR");
  const filters = owner ? FILTERS : FILTERS.filter((f) => f.id !== "nocost");
  const current = filters.find((f) => f.id === filter) ?? filters[0];
  const visible = ingredients.filter((i) => current.match(i) && i.name.toLocaleLowerCase("pt-BR").includes(term));

  async function toggle(i: Ingredient) {
    setToggling(i.id);
    setError(await onToggleActive(i));
    setToggling(null);
  }

  if (ingredients.length === 0) {
    return <StateMessage title="Nenhum ingrediente cadastrado" action={owner ? <Button variant="primary" onClick={onNew}>Cadastrar o primeiro ingrediente</Button> : undefined}>
      {owner ? "Cadastre carne, pão, queijo… depois monte a receita de cada prato: cada venda aceita dá baixa sozinha. Não quer controlar estoque? Pode ignorar esta tela." : "O dono da loja cadastra os ingredientes."}
    </StateMessage>;
  }
  return <Panel title="Ingredientes" actions={owner && stockValueCents !== undefined ? <span className="estoque__value">Valor em estoque: <strong>{money(stockValueCents)}</strong></span> : undefined}>
    <div className="estoque__toolbar">
      <label className="estoque__search">Buscar ingrediente<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      <div className="estoque__chips" role="group" aria-label="Filtrar ingredientes">
        {filters.map((f) => {
          const count = ingredients.filter(f.match).length;
          return <button key={f.id} type="button" className="estoque__chip" aria-pressed={f.id === current.id} onClick={() => onFilter(f.id)}>{f.label} <span>{count}</span></button>;
        })}
      </div>
    </div>
    {error && <StateMessage tone="danger" title="Não foi possível alterar">{error}</StateMessage>}
    <DataTable label="Ingredientes" headers={owner ? ["Ingrediente", "Tem agora", "Mínimo", "Custo médio", "Valor em estoque", "Ações"] : ["Ingrediente", "Tem agora", "Mínimo", "Ações"]}>
      {visible.map((i) => <tr key={i.id} className={i.active ? undefined : "estoque__inactive"}>
        <td>{i.name}{!i.active && <> <StatusBadge>Desativado</StatusBadge></>}</td>
        <td>
          {formatQty(i.stockQty, i.unit)}{" "}
          {i.negative ? <StatusBadge tone="danger">Negativo</StatusBadge> : i.lowStock ? <StatusBadge tone="warning">Abaixo do mínimo</StatusBadge> : null}
          {i.expiry === "EXPIRED" ? <> <StatusBadge tone="danger">Vencido</StatusBadge></> : i.expiry === "SOON" && i.nextExpiresOn ? <> <StatusBadge tone="warning">Vence {shortDate(i.nextExpiresOn)}</StatusBadge></> : null}
        </td>
        <td>{i.minStockQty !== null ? formatQty(i.minStockQty, i.unit) : "—"}</td>
        {owner && <td>{i.unitCostMillicents ? unitCostLabel(i.unitCostMillicents, i.unit) : <StatusBadge tone="warning">Sem preço</StatusBadge>}</td>}
        {owner && <td>{money(i.stockValueCents ?? 0)}</td>}
        <td className="estoque__row-actions">
          {i.active ? <>
            <Button onClick={() => onMove("purchase", i)}>Entrada</Button>
            <Button onClick={() => onMove("loss", i)}>Saída/perda</Button>
            {owner && <Button onClick={() => onMove("count", i)}>Contagem</Button>}
            {owner && <Button variant="quiet" onClick={() => onEdit(i)}>Editar</Button>}
            {owner && <Button variant="quiet" onClick={() => onDuplicate(i)}>Duplicar</Button>}
          </> : owner && <Button busy={toggling === i.id} onClick={() => void toggle(i)}>Reativar</Button>}
        </td>
      </tr>)}
    </DataTable>
    {visible.length === 0 && <StateMessage title="Nenhum ingrediente neste filtro" />}
  </Panel>;
}
