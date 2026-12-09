"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { Category } from "@/core/domain/catalog";
import type { OptionGroup } from "@/core/domain/optionGroups";
import type { Ingredient, MenuMargin } from "@/core/domain/stock";
import { usePanelServices } from "@/core/services/PanelServices";
import { useCurrentRole } from "@/core/session/useCurrentRole";
import { Button, DataTable, PageHeading, Panel, StateMessage, StatusBadge } from "@/shared/design/components";
import { Tabs } from "@/shared/design/Tabs";
import { useMoney } from "./useMoney";
import { IngredientForm } from "./components/IngredientForm";
import { MovementForm, type MovementKind } from "./components/MovementForm";
import { ProductLossForm } from "./components/ProductLossForm";
import { PurchaseForm } from "./components/PurchaseForm";
import { RecipeEditor } from "./components/RecipeEditor";
import { useEstoque } from "./hooks/useEstoque";
import { HistoryTab } from "./tabs/HistoryTab";
import { IngredientsTab, type IngredientFilter } from "./tabs/IngredientsTab";
import { OverviewTab, type OverviewGo } from "./tabs/OverviewTab";
import "./estoque.css";
import { SetupHints } from "@/features/onboarding/SetupHints";
import { HowTo } from "@/features/onboarding/HowTo";

type Tab = "visao" | "insumos" | "fichas" | "compras" | "perdas" | "movimentos";
const TABS = [
  { id: "visao", label: "Visão geral" }, { id: "insumos", label: "Ingredientes" }, { id: "fichas", label: "Receitas" },
  { id: "compras", label: "Compras" }, { id: "perdas", label: "Perdas" }, { id: "movimentos", label: "Movimentações" },
] as const;

// Ajuda curta de cada aba: o que é e o que acontece sozinho. Fica fechada; abre num toque.
const GUIDE: Record<Tab, { title: string; steps: string[] }> = {
  visao: { title: "Como usar o estoque", steps: [
    "1. Cadastre os ingredientes (carne, pão, queijo…) na aba Ingredientes.",
    "2. Registre a compra de cada um: o sistema calcula o custo médio.",
    "3. Monte a receita de cada prato: a partir daí, cada pedido aceito baixa o estoque sozinho.",
    "4. Cancelou um pedido? O estoque volta. Se já tinha sido preparado, vira perda.",
  ] },
  insumos: { title: "Entrada, saída e contagem", steps: [
    "Entrada: compra de um ingrediente. Para a nota inteira, use “Registrar compra” no topo.",
    "Saída/perda: o que estragou, venceu ou foi desperdiçado, com o motivo.",
    "Contagem: contou a prateleira? Informe o que tem; a diferença fica registrada como ajuste.",
    "Ingrediente que não usa mais: edite e desmarque “em uso”. Nada é apagado.",
  ] },
  fichas: { title: "Receitas e margem", steps: [
    "A receita diz quanto de cada ingrediente o prato usa. Ex.: X-Burger = 180 g de carne + 1 pão.",
    "Com receita e compras registradas, a tela mostra o custo do prato e quanto sobra do preço.",
    "Adicionais também podem ter receita: “bacon extra” baixa 30 g de bacon a cada vez escolhido.",
  ] },
  compras: { title: "Compras", steps: [
    "Lance a nota do fornecedor inteira em “Registrar compra”: uma linha por ingrediente.",
    "Lançou errado? “Cancelar compra” devolve o saldo e o custo médio ao que eram.",
    "A equipe cancela só a própria compra, até 30 minutos depois; o dono, qualquer uma.",
  ] },
  perdas: { title: "Perdas", steps: [
    "Perda de ingrediente: estragou, venceu ou sobrou no preparo.",
    "Perda de prato: caiu ou queimou um prato pronto; baixa todos os ingredientes da receita.",
    "Lançou errado? “Desfazer” devolve o saldo. A equipe desfaz só a própria, até 30 minutos depois.",
  ] },
  movimentos: { title: "Movimentações", steps: [
    "Tudo o que mexeu no estoque: compras, vendas, estornos de pedido cancelado, perdas e contagens.",
    "Vendas e estornos são automáticos e não podem ser editados: o pedido é a origem.",
  ] },
};

type RecipeTarget = { kind: "product" | "option"; id: string; title: string; subtitle?: string; priceCents?: number };

export function EstoquePage() {
  const { data, error, reload, run, gateway } = useEstoque();
  const { hidden, toggle } = useMoney();
  const owner = useCurrentRole() === "OWNER";
  const [tab, setTab] = useState<Tab>("visao");
  const [filter, setFilter] = useState<IngredientFilter>("all");
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [editing, setEditing] = useState<Ingredient | "new" | null>(null);
  const [template, setTemplate] = useState<Ingredient | null>(null);
  const [moving, setMoving] = useState<{ kind: MovementKind; ingredient: Ingredient } | null>(null);
  const [purchase, setPurchase] = useState<string[] | null>(null);
  const [recipe, setRecipe] = useState<RecipeTarget | null>(null);
  const [dishLoss, setDishLoss] = useState(false);
  const [version, setVersion] = useState(0); // recarrega as abas de histórico e a visão geral depois de um lançamento
  const ingredients = data?.ingredients ?? [];
  const refresh = useCallback(async () => { await reload(); setVersion((v) => v + 1); }, [reload]);
  const runAndRefresh: typeof run = async (action) => { const failure = await run(action); if (!failure) setVersion((v) => v + 1); return failure; };

  function go(target: OverviewGo) {
    if (target.to === "ingredients") { setFilter(target.filter); setTab("insumos"); }
    else if (target.to === "recipes") { setOnlyMissing(target.onlyMissing); setTab("fichas"); }
    else if (target.to === "recipe") setRecipe({ kind: "product", id: target.productId, title: target.name });
    else if (target.to === "purchase") setPurchase(target.ingredientIds);
    else if (target.to === "purchases") setTab("compras");
    else setTab("perdas");
  }
  const hasIngredients = ingredients.some((i) => i.active);
  const guide = GUIDE[tab];

  return <main className="estoque">
    <PageHeading title="Estoque" description="Ingredientes, receitas, compras e perdas. Cada pedido aceito baixa o estoque sozinho; usar o estoque é opcional."
      actions={<>
        {owner && <Button icon={hidden ? "eyeOff" : "eye"} aria-pressed={hidden} onClick={toggle}>{hidden ? "Mostrar valores" : "Ocultar valores"}</Button>}
        {owner && <Link className="ds-button ds-button--secondary" href="/dashboard/lucro">Lucro e margens</Link>}
        {hasIngredients && <Button onClick={() => setDishLoss(true)}>Perda de prato</Button>}
        {hasIngredients && <Button variant={owner ? "secondary" : "primary"} onClick={() => setPurchase([])}>Registrar compra</Button>}
        {owner && <Button variant="primary" icon="stock" onClick={() => { setTemplate(null); setEditing("new"); }}>Novo ingrediente</Button>}
      </>} />
    <SetupHints screen="estoque" />
    <HowTo id="estoque" />
    {error && <StateMessage title="Estoque indisponível" tone="danger" action={<Button onClick={() => void reload()}>Tentar novamente</Button>}>{error}</StateMessage>}
    {!data && !error && <StateMessage title="Carregando estoque" busy />}
    {data && <Tabs label="Seções do estoque" items={TABS} selected={tab} onSelect={setTab}>
      <details className="estoque__guide"><summary>{guide.title}</summary><ul>{guide.steps.map((s) => <li key={s}>{s}</li>)}</ul></details>
      {tab === "visao" && <OverviewTab data={data} owner={owner} onGo={go} version={version} />}
      {tab === "insumos" && <IngredientsTab ingredients={ingredients} owner={owner} stockValueCents={data.stockValueCents} filter={filter} onFilter={setFilter}
        onEdit={(i) => { setTemplate(null); setEditing(i); }} onDuplicate={(i) => { setTemplate(i); setEditing("new"); }}
        onToggleActive={(i) => runAndRefresh(() => gateway.update(i.id, { active: !i.active }))}
        onMove={(kind, ingredient) => setMoving({ kind, ingredient })} onNew={() => { setTemplate(null); setEditing("new"); }} />}
      {tab === "fichas" && <RecipesTab owner={owner} onOpen={setRecipe} onlyMissing={onlyMissing} onOnlyMissing={setOnlyMissing} />}
      {tab === "compras" && <Panel title="Compras" actions={hasIngredients ? <Button variant="primary" onClick={() => setPurchase([])}>Registrar compra</Button> : undefined}>
        <HistoryTab mode="purchases" ingredients={ingredients} owner={owner} onChanged={refresh} version={version} />
      </Panel>}
      {tab === "perdas" && <Panel title="Perdas" actions={hasIngredients ? <Button onClick={() => setDishLoss(true)}>Perda de prato</Button> : undefined}>
        <p className="estoque__hint">Perda de um ingrediente: na aba Ingredientes, botão “Saída/perda” da linha dele.</p>
        <HistoryTab mode="losses" ingredients={ingredients} owner={owner} onChanged={refresh} version={version} />
      </Panel>}
      {tab === "movimentos" && <Panel title="Movimentações"><HistoryTab mode="all" ingredients={ingredients} owner={owner} onChanged={refresh} version={version} /></Panel>}
    </Tabs>}

    {editing && <IngredientForm initial={editing === "new" ? undefined : editing} template={editing === "new" ? template ?? undefined : undefined} onClose={() => { setEditing(null); setTemplate(null); }}
      onSave={(input) => runAndRefresh(() => editing === "new" ? gateway.create({ name: input.name, unit: input.unit, minStockQty: input.minStockQty }) : gateway.update(editing.id, { name: input.name, minStockQty: input.minStockQty, active: input.active }))} />}
    {dishLoss && <ProductLossForm gateway={gateway} run={runAndRefresh} onClose={() => setDishLoss(false)} />}
    {purchase && <PurchaseForm ingredients={ingredients} preselect={purchase} gateway={gateway} owner={owner} onDone={refresh} onClose={() => setPurchase(null)} />}
    {moving && <MovementForm kind={moving.kind} ingredient={moving.ingredient} gateway={gateway} run={runAndRefresh} onClose={() => setMoving(null)} />}
    {recipe && <RecipeEditor title={recipe.title} subtitle={recipe.subtitle} priceCents={recipe.priceCents} ingredients={ingredients} owner={owner} onClose={() => { setRecipe(null); setVersion((v) => v + 1); }}
      load={recipe.kind === "product" ? () => gateway.productRecipe(recipe.id) : () => gateway.optionRecipe(recipe.id)}
      save={(items) => recipe.kind === "product" ? gateway.saveProductRecipe(recipe.id, items) : gateway.saveOptionRecipe(recipe.id, items)} />}
  </main>;
}

function RecipesTab({ owner, onOpen, onlyMissing, onOnlyMissing }: { owner: boolean; onOpen: (target: RecipeTarget) => void; onlyMissing: boolean; onOnlyMissing: (value: boolean) => void }) {
  const { catalog, stock } = usePanelServices();
  const { money } = useMoney();
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [groups, setGroups] = useState<OptionGroup[]>([]);
  const [margins, setMargins] = useState<Map<string, MenuMargin>>(new Map());
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [cats, opt, marg] = await Promise.all([catalog.listCategories(), catalog.listOptionGroups(), owner ? stock.menuMargins() : Promise.resolve(null)]);
    if (!cats.ok) return setError(cats.error);
    setCategories(cats.data.categories);
    if (opt.ok) setGroups(opt.data.groups.filter((g) => g.source !== "LEGACY_ADDITIONALS"));
    if (marg?.ok) setMargins(new Map(marg.data.products.map((m) => [m.id, m])));
  }, [catalog, stock, owner]);
  useEffect(() => { void load(); }, [load]);

  if (error) return <StateMessage tone="danger" title="Cardápio indisponível">{error}</StateMessage>;
  if (!categories) return <StateMessage title="Carregando cardápio" busy />;
  const open = (target: RecipeTarget) => onOpen(target);
  // "Sem receita" sai da margem (só o dono a recebe); para a equipe o filtro não se aplica.
  const missing = (id: string) => !margins.get(id)?.hasRecipe;
  const products = categories.flatMap((c) => c.products.map((p) => ({ c, p }))).filter(({ p }) => !(owner && onlyMissing) || missing(p.id));

  return <>
    <Panel title="Pratos" actions={owner ? <label className="estoque__check"><input type="checkbox" checked={onlyMissing} onChange={(event) => onOnlyMissing(event.target.checked)} /> Só os sem receita</label> : undefined}>
      <p className="estoque__hint">Cada pedido ACEITO baixa do estoque o que está na receita. Cancelar o pedido devolve (se já foi preparado, vira perda). Pratos sem receita não mexem no estoque.</p>
      {owner && onlyMissing && products.length === 0 && <StateMessage tone="success" title="Todos os pratos têm receita" />}
      <DataTable label="Receitas dos pratos" headers={owner ? ["Prato", "Preço", "Custo da receita", "Custo (% do preço)", "Margem", ""] : ["Prato", "Preço", ""]}>
        {products.map(({ c, p }) => {
          const m = margins.get(p.id);
          return <tr key={p.id}>
            <td>{p.name}<span className="estoque__muted"> · {c.name}</span></td>
            <td>{money(p.priceCents)}</td>
            {owner && <td>{m?.hasRecipe ? money(m.costCents) : <StatusBadge tone="warning">Sem receita</StatusBadge>}</td>}
            {owner && <td>{m?.hasRecipe && m.costPercent !== null ? `${m.costPercent.toLocaleString("pt-BR")}%` : "—"}</td>}
            {owner && <td className={m && m.marginCents < 0 ? "estoque__negative" : undefined}>{m?.hasRecipe ? money(m.marginCents) : "—"}</td>}
            <td><Button onClick={() => open({ kind: "product", id: p.id, title: p.name, priceCents: p.priceCents })}>{owner ? "Editar receita" : "Ver receita"}</Button></td>
          </tr>;
        })}
      </DataTable>
    </Panel>
    <Panel title="Adicionais e opções">
      <p className="estoque__hint">Ex.: “bacon extra” consome 30 g de bacon. A baixa multiplica pela quantidade escolhida no pedido.</p>
      <DataTable label="Receitas das opções" headers={["Opção", "Grupo", "Preço", ""]}>
        {groups.flatMap((g) => g.options.map((o) => <tr key={o.id}>
          <td>{o.name}</td><td>{g.name}</td><td>{money(o.priceCents)}</td>
          <td><Button onClick={() => open({ kind: "option", id: o.id, title: o.name, subtitle: `Grupo ${g.name}` })}>{owner ? "Editar receita" : "Ver receita"}</Button></td>
        </tr>))}
        {categories.flatMap((c) => c.products.flatMap((p) => p.additionals.filter((a) => a.id).map((a) => <tr key={a.id}>
          <td>{a.name}</td><td>Adicional de {p.name}</td><td>{money(a.priceCents)}</td>
          <td><Button onClick={() => open({ kind: "option", id: a.id!, title: a.name, subtitle: `Adicional de ${p.name}` })}>{owner ? "Editar receita" : "Ver receita"}</Button></td>
        </tr>)))}
      </DataTable>
    </Panel>
  </>;
}
