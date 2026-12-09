"use client";

import { useCallback, useEffect, useState } from "react";
import type { IngredientList, StockOverview } from "@/core/domain/stock";
import { usePanelServices } from "@/core/services/PanelServices";
import { Button, Panel, StateMessage } from "@/shared/design/components";
import { useMoney } from "../useMoney";
import type { IngredientFilter } from "./IngredientsTab";

export type OverviewGo =
  | { to: "ingredients"; filter: IngredientFilter }
  | { to: "recipes"; onlyMissing: boolean }
  | { to: "recipe"; productId: string; name: string }
  | { to: "purchase"; ingredientIds: string[] }
  | { to: "purchases" }
  | { to: "losses" };

type Issue = { key: string; tone: "danger" | "warning" | "neutral"; title: string; detail: string; action: string; go: OverviewGo };

// Visão geral: números do estoque e uma lista de PENDÊNCIAS reais, cada uma com o botão que leva direto para resolver.
// Nada aqui é inventado: tudo vem da lista de ingredientes e de /api/stock/overview.
export function OverviewTab({ data, owner, onGo, version }: { data: IngredientList; owner: boolean; onGo: (go: OverviewGo) => void; version: number }) {
  const { stock } = usePanelServices();
  const { money } = useMoney();
  const [overview, setOverview] = useState<StockOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await stock.overview();
    if (!result.ok) return setError(result.error);
    setError(null);
    setOverview(result.data);
  }, [stock]);
  useEffect(() => { void load(); }, [load, version]);

  const active = data.ingredients.filter((i) => i.active);
  const names = (list: { name: string }[], max = 3) => list.slice(0, max).map((i) => i.name).join(", ") + (list.length > max ? ` e mais ${list.length - max}` : "");
  const issues: Issue[] = [];
  const negative = active.filter((i) => i.negative);
  const low = active.filter((i) => i.lowStock && !i.negative);
  const expired = active.filter((i) => i.expiry === "EXPIRED");
  const soon = active.filter((i) => i.expiry === "SOON");
  if (negative.length) issues.push({ key: "neg", tone: "danger", title: `${negative.length} ingrediente(s) com saldo negativo`, detail: `${names(negative)}. Vendeu mais do que estava registrado: lance a compra que faltou ou faça a contagem.`, action: "Ver ingredientes", go: { to: "ingredients", filter: "negative" } });
  if (expired.length) issues.push({ key: "exp", tone: "danger", title: `${expired.length} ingrediente(s) com lote vencido`, detail: `${names(expired)}. Separe e lance a perda como “Venceu”.`, action: "Ver ingredientes", go: { to: "ingredients", filter: "expiry" } });
  if (low.length) issues.push({ key: "low", tone: "warning", title: `${low.length} ingrediente(s) abaixo do mínimo`, detail: `${names(low)}. Hora de comprar.`, action: "Registrar compra", go: { to: "purchase", ingredientIds: low.slice(0, 50).map((i) => i.id) } });
  if (soon.length) issues.push({ key: "soon", tone: "warning", title: `${soon.length} ingrediente(s) vencem nos próximos dias`, detail: `${names(soon)}. Use primeiro.`, action: "Ver ingredientes", go: { to: "ingredients", filter: "expiry" } });
  if (overview) {
    if (overview.productsWithoutRecipe.length) issues.push({ key: "norecipe", tone: "warning", title: `${overview.productsWithoutRecipe.length} de ${overview.productsTotal} prato(s) sem receita`, detail: `${names(overview.productsWithoutRecipe)}. Sem receita, a venda não baixa estoque nem mostra o custo.`, action: "Montar receitas", go: { to: "recipes", onlyMissing: true } });
    for (const r of overview.recipesWithInactiveIngredient.slice(0, 5)) issues.push({ key: `inactive-${r.id}`, tone: "warning", title: `Receita de ${r.name} usa ingrediente desativado`, detail: `${r.ingredients.join(", ")} continua sendo baixado a cada venda.`, action: "Revisar receita", go: { to: "recipe", productId: r.id, name: r.name } });
    if (overview.ingredientsWithoutCost.length) issues.push({ key: "nocost", tone: "warning", title: `${overview.ingredientsWithoutCost.length} ingrediente(s) sem preço`, detail: `${names(overview.ingredientsWithoutCost)}. Sem uma compra registrada, o custo das receitas fica incompleto.`, action: "Registrar compra", go: { to: "purchase", ingredientIds: overview.ingredientsWithoutCost.slice(0, 50).map((i) => i.id) } });
    if (overview.priceIncreases.length) issues.push({ key: "price", tone: "warning", title: `${overview.priceIncreases.length} ingrediente(s) ficaram mais caros`, detail: overview.priceIncreases.slice(0, 3).map((p) => `${p.name} +${p.increasePercent.toLocaleString("pt-BR")}%`).join(", ") + ". Confira a margem dos pratos.", action: "Ver margens", go: { to: "recipes", onlyMissing: false } });
    if (overview.ingredientsUnused.length) issues.push({ key: "unused", tone: "neutral", title: `${overview.ingredientsUnused.length} ingrediente(s) fora de qualquer receita`, detail: `${names(overview.ingredientsUnused)}. Só baixam por perda ou contagem.`, action: "Ver receitas", go: { to: "recipes", onlyMissing: false } });
  }

  const last = overview?.last30Days;
  return <>
    <div className="estoque__cards">
      <div className="estoque__card"><span>Ingredientes em uso</span><strong>{active.length}</strong><small>{data.ingredients.length - active.length} desativado(s)</small></div>
      <div className={`estoque__card${data.alerts.lowStock + data.alerts.negative > 0 ? " estoque__card--warning" : " estoque__card--success"}`}><span>Precisam de compra</span><strong>{data.alerts.lowStock + data.alerts.negative}</strong><small>abaixo do mínimo ou negativos</small></div>
      {owner && data.stockValueCents !== undefined && <div className="estoque__card"><span>Valor em estoque</span><strong>{money(data.stockValueCents)}</strong><small>pelo custo médio</small></div>}
      {last && <div className="estoque__card"><span>Compras (30 dias)</span><strong>{owner && last.purchasesCents !== undefined ? money(last.purchasesCents) : last.purchases}</strong><small>{last.purchases} lançamento(s)</small></div>}
      {last && <div className={`estoque__card${last.losses > 0 ? " estoque__card--danger" : ""}`}><span>Perdas (30 dias)</span><strong>{owner && last.lossesCents !== undefined ? money(last.lossesCents) : last.losses}</strong><small>{last.losses} lançamento(s)</small></div>}
    </div>
    <Panel title="O que precisa de atenção">
      {error && <StateMessage tone="danger" title="Pendências indisponíveis" action={<Button onClick={() => void load()}>Tentar novamente</Button>}>{error}</StateMessage>}
      {!overview && !error && <StateMessage title="Verificando o estoque" busy />}
      {overview && issues.length === 0 && <StateMessage tone="success" title="Tudo em dia">Nenhum ingrediente em falta, vencido ou sem preço, e todos os pratos têm receita.</StateMessage>}
      {issues.length > 0 && <ul className="estoque__issues">
        {issues.map((issue) => <li key={issue.key} className={`estoque__issue estoque__issue--${issue.tone}`}>
          <div><strong>{issue.title}</strong><p>{issue.detail}</p></div>
          {(owner || issue.go.to === "purchase" || issue.go.to === "ingredients") && <Button onClick={() => onGo(issue.go)}>{issue.action}</Button>}
        </li>)}
      </ul>}
    </Panel>
  </>;
}
