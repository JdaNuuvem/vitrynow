"use client";

import { useEffect, useId, useRef, useState } from "react";
import { BIG_UNIT, type Ingredient, type Recipe } from "@/core/domain/stock";
import type { HttpResult } from "@/core/http/HttpClient";
import { Button, StateMessage } from "@/shared/design/components";
import { Icon } from "@/shared/icons/Icon";
import { useMoney } from "../useMoney";
import { Modal } from "@/shared/ui/Modal";
import { inputUnitOptions, toBaseQty, type InputUnit } from "../quantity";
import { COST_TONE_LABEL, costShare, lineCostCents } from "../recipeMath";

type Row = { key: number; ingredientId: string; qty: string; unit: InputUnit };

// Ficha técnica de um PRATO ou de uma OPÇÃO/ADICIONAL: quanto de cada insumo UMA unidade vendida consome
// (prato por peso: por 1 kg vendido). Salvar substitui a ficha inteira. A baixa acontece quando o pedido é ACEITO.
// Tela: uma linha por ingrediente (ingrediente · quantidade+unidade · custo da linha), resumo de custo/preço/lucro
// com a faixa do custo no preço. O mesmo ingrediente não aparece duas vezes na lista de escolha.
export function RecipeEditor({ title, subtitle, priceCents, load, save, ingredients, owner, onClose }: {
  title: string;
  subtitle?: string;
  priceCents?: number;
  load: () => Promise<HttpResult<Recipe>>;
  save: (items: { ingredientId: string; quantity: number }[]) => Promise<HttpResult<Recipe>>;
  ingredients: Ingredient[];
  owner: boolean;
  onClose: () => void;
}) {
  const heading = useId();
  const { money } = useMoney();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [perKilo, setPerKilo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const seq = useRef(0);
  const inFlight = useRef(false);
  const focusKey = useRef<number | null>(null);
  const byId = new Map(ingredients.map((i) => [i.id, i]));
  const active = ingredients.filter((i) => i.active);
  const blank = (): Row => ({ key: ++seq.current, ingredientId: "", qty: "", unit: "base" });

  useEffect(() => {
    let alive = true;
    void load().then((result) => {
      if (!alive) return;
      if (!result.ok) return setError(result.error);
      setPerKilo(!!result.data.perKilo);
      const loaded = result.data.items.map((item) => {
        const big = BIG_UNIT[item.unit];
        const useBig = !!big && item.quantity >= big.factor && item.quantity % (big.factor / 1000) === 0;
        return { key: ++seq.current, ingredientId: item.ingredientId, unit: useBig ? "big" as const : "base" as const, qty: String(useBig ? item.quantity / big!.factor : item.quantity).replace(".", ",") };
      });
      // receita vazia já abre com uma linha para preencher
      setRows(loaded.length ? loaded : [blank()]);
    });
    return () => { alive = false; };
  }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

  // leva o foco para o ingrediente da linha recém-adicionada
  useEffect(() => {
    if (focusKey.current === null) return;
    document.getElementById(`receita-ing-${focusKey.current}`)?.focus();
    focusKey.current = null;
  }, [rows]);

  const parsed = (rows ?? []).map((row) => {
    const ingredient = byId.get(row.ingredientId);
    const quantity = ingredient ? toBaseQty(row.qty, ingredient.unit, row.unit) : null;
    const invalid = Boolean(ingredient) && (!quantity || quantity <= 0) && (tried || row.qty.trim() !== "");
    return { row, ingredient, quantity, invalid, cost: lineCostCents(quantity, ingredient?.unitCostMillicents) };
  });
  const filled = parsed.filter((p) => p.ingredient);
  // Custo estimado pelo custo médio ATUAL (o que fica gravado em cada venda é o custo do momento da baixa).
  const costCents = parsed.reduce((sum, p) => sum + p.cost, 0);
  const noCost = filled.filter((p) => (p.ingredient!.unitCostMillicents ?? 0) === 0);
  const share = costShare(costCents, priceCents);
  const used = new Set((rows ?? []).map((r) => r.ingredientId).filter(Boolean));
  const allUsed = active.length > 0 && active.every((i) => used.has(i.id));
  const locked = busy || !owner;

  function update(key: number, patch: Partial<Row>) {
    setRows((current) => current?.map((row) => (row.key === key ? { ...row, ...patch } : row)) ?? null);
  }
  function addRow() {
    const row = blank();
    focusKey.current = row.key;
    setRows((current) => [...(current ?? []), row]);
  }

  async function submit() {
    if (inFlight.current || !rows) return;
    setTried(true);
    const items = parsed.filter((p) => p.row.ingredientId);
    if (items.some((p) => !p.quantity || p.quantity <= 0)) return setError("Preencha a quantidade de cada ingrediente (maior que zero).");
    if (new Set(items.map((p) => p.row.ingredientId)).size !== items.length) return setError("O mesmo ingrediente aparece duas vezes.");
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await save(items.map((p) => ({ ingredientId: p.row.ingredientId, quantity: p.quantity! })));
      if (!result.ok) setError(result.error);
      else onClose();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const close = () => { if (!inFlight.current) onClose(); };

  return <Modal open labelledBy={heading} width={720} sheetOnMobile onClose={close}>
    <form className="estoque__form receita" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <header className="receita__head">
        <div>
          <p className="receita__eyebrow">Receita do produto</p>
          <h2 id={heading}>{title}</h2>
          {subtitle && <p className="estoque__hint">{subtitle}</p>}
        </div>
        <button type="button" className="receita__close" aria-label="Fechar" onClick={close}><Icon name="close" size={18} /></button>
      </header>

      <p className="receita__intro">
        <Icon name="info" size={16} />
        <span>{perKilo
          ? <>Produto vendido <strong>por peso</strong>: informe quanto de cada ingrediente vai em <strong>1 kg vendido</strong>.</>
          : <>Informe quanto de cada ingrediente vai em <strong>1 unidade vendida</strong>. Ex.: hambúrguer = 180 g de carne + 1 pão. O estoque baixa sozinho quando o pedido é aceito.</>}</span>
      </p>

      {!rows && !error && <StateMessage title="Carregando receita" busy />}
      {rows && active.length === 0 && <StateMessage tone="warning" title="Nenhum ingrediente cadastrado">Cadastre os ingredientes na aba Ingredientes antes de montar a receita.</StateMessage>}

      {rows && active.length > 0 && <div className="receita__table" role="group" aria-label="Ingredientes da receita">
        <div className="receita__cols" aria-hidden="true">
          <span>Ingrediente</span><span>Quantidade</span>{owner && <span className="receita__num">Custo</span>}<span />
        </div>
        <ol className="receita__rows">
          {parsed.map(({ row, ingredient, invalid, cost }, index) => {
            const units = ingredient ? inputUnitOptions(ingredient.unit) : [];
            return <li key={row.key} className="receita__row" data-empty={!ingredient || undefined}>
              <span className="receita__n" aria-hidden="true">{index + 1}</span>
              <select id={`receita-ing-${row.key}`} aria-label={`Ingrediente ${index + 1}`} value={row.ingredientId} disabled={locked} onChange={(event) => {
                const next = byId.get(event.target.value);
                update(row.key, { ingredientId: event.target.value, unit: next ? inputUnitOptions(next.unit).at(-1)!.id : "base" });
                if (next) window.setTimeout(() => document.getElementById(`receita-qty-${row.key}`)?.focus(), 0);
              }}>
                <option value="">Escolha o ingrediente…</option>
                {active.filter((i) => i.id === row.ingredientId || !used.has(i.id)).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
              <div className="receita__qty" data-invalid={invalid || undefined}>
                <input id={`receita-qty-${row.key}`} aria-label={`Quantidade de ${ingredient?.name ?? `ingrediente ${index + 1}`}`} aria-invalid={invalid || undefined}
                  inputMode="decimal" placeholder={ingredient ? "0" : "—"} value={row.qty} disabled={locked || !ingredient}
                  onChange={(event) => update(row.key, { qty: event.target.value })}
                  onKeyDown={(event) => { if (event.key === "Enter" && index === parsed.length - 1 && !allUsed) { event.preventDefault(); addRow(); } }} />
                {units.length > 1
                  ? <select aria-label="Unidade" value={row.unit} disabled={locked} onChange={(event) => update(row.key, { unit: event.target.value as InputUnit })}>
                    {units.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                  </select>
                  : <span className="receita__unit">{units[0]?.label ?? ""}</span>}
              </div>
              {owner && <span className="receita__num receita__cost">
                {!ingredient ? "—" : (ingredient.unitCostMillicents ?? 0) === 0
                  ? <span className="receita__nocost" title="Ingrediente sem compra lançada: entra com custo zero">sem custo</span>
                  : money(cost)}
              </span>}
              <button type="button" className="receita__remove" aria-label={`Remover ${ingredient?.name ?? `linha ${index + 1}`}`} disabled={locked}
                onClick={() => setRows((current) => current?.filter((r) => r.key !== row.key) ?? null)}>
                <Icon name="close" size={16} />
              </button>
            </li>;
          })}
        </ol>
        {owner && <button type="button" className="receita__add" disabled={busy || allUsed} onClick={addRow}>
          <Icon name="plus" size={16} /> {allUsed ? "Todos os ingredientes já estão na receita" : "Adicionar ingrediente"}
        </button>}
        {rows.length === 0 && <p className="estoque__hint">Receita vazia: o produto vende sem baixar estoque.</p>}
      </div>}

      {owner && rows && active.length > 0 && <section className="receita__summary" aria-label="Resumo do custo" data-tone={share.tone}>
        <dl className="receita__tiles">
          <div><dt>Custo do produto</dt><dd>{money(costCents)}</dd></div>
          {priceCents !== undefined && priceCents > 0 && <>
            <div><dt>Preço de venda</dt><dd>{money(priceCents)}</dd></div>
            <div className="receita__profit"><dt>Lucro bruto</dt><dd>{money(priceCents - costCents)}</dd></div>
          </>}
        </dl>
        {share.percent !== null && <div className="receita__share">
          <div className="receita__bar" aria-hidden="true"><span style={{ width: `${Math.min(100, share.percent)}%` }} /></div>
          <span><strong>{share.percent.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%</strong> do preço é custo · {COST_TONE_LABEL[share.tone]}</span>
        </div>}
        {noCost.length > 0 && <p className="receita__warn"><Icon name="alert" size={14} /> {noCost.length === 1 ? `${noCost[0].ingredient!.name} está` : `${noCost.length} ingredientes estão`} sem compra lançada e entra{noCost.length === 1 ? "" : "m"} com custo zero: o custo real é maior. Lance a compra na aba Compras.</p>}
      </section>}

      {!owner && <p className="estoque__hint">Só o dono altera a receita.</p>}
      {error && <StateMessage tone="danger" title="Receita não salva">{error}</StateMessage>}
      <div className="estoque__actions receita__actions">
        <Button onClick={close} disabled={busy}>{owner ? "Cancelar" : "Fechar"}</Button>
        {owner && <Button type="submit" variant="primary" busy={busy} disabled={!rows}>Salvar receita</Button>}
      </div>
    </form>
  </Modal>;
}
