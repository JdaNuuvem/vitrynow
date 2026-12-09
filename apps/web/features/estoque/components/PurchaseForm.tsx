"use client";

import { useId, useRef, useState } from "react";
import { formatQty, unitCostLabel, type Ingredient, type PurchaseReply } from "@/core/domain/stock";
import type { StockGateway } from "@/core/gateways/StockGateway";
import { Button, StateMessage } from "@/shared/design/components";
import { digitsToCents, maskMoneyInput } from "@/shared/format/money";
import { MoneyInput } from "@/shared/ui/MoneyInput";
import { Modal } from "@/shared/ui/Modal";
import { inputUnitOptions, toBaseQty, type InputUnit } from "../quantity";
import { useMoney } from "../useMoney";

type Line = { key: number; ingredientId: string; qty: string; unit: InputUnit; total: string; expiresOn: string };

// Compra de VÁRIOS ingredientes de uma vez (a nota do fornecedor): cada linha é ingrediente + quantidade + valor pago.
// Tudo é gravado junto (ou nada); depois a tela mostra o que ficou mais caro que a última compra.
export function PurchaseForm({ ingredients, preselect, gateway, owner, onDone, onClose }: {
  ingredients: Ingredient[];
  preselect?: string[];
  gateway: StockGateway;
  owner: boolean;
  onDone: () => unknown;
  onClose: () => void;
}) {
  const title = useId();
  const { money } = useMoney();
  const active = ingredients.filter((i) => i.active);
  const byId = new Map(ingredients.map((i) => [i.id, i]));
  const next = useRef(0);
  const blank = (ingredientId = ""): Line => {
    const unit = byId.get(ingredientId)?.unit;
    return { key: next.current++, ingredientId, qty: "", unit: unit ? inputUnitOptions(unit)[0].id : "big", total: maskMoneyInput(""), expiresOn: "" };
  };
  const [lines, setLines] = useState<Line[]>(() => (preselect?.length ? preselect.map((id) => blank(id)) : [blank()]));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PurchaseReply | null>(null);
  const inFlight = useRef(false);

  const patch = (key: number, change: Partial<Line>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...change } : l)));
  const chosen = new Set(lines.map((l) => l.ingredientId));
  const totalCents = lines.reduce((sum, l) => sum + digitsToCents(l.total), 0);

  async function submit() {
    if (inFlight.current) return;
    const filled = lines.filter((l) => l.ingredientId);
    if (filled.length === 0) return setError("Escolha pelo menos um ingrediente.");
    const items = [];
    for (const l of filled) {
      const ingredient = byId.get(l.ingredientId)!;
      const quantity = toBaseQty(l.qty, ingredient.unit, l.unit);
      if (quantity === null || quantity <= 0) return setError(`Informe a quantidade de ${ingredient.name}.`);
      items.push({ ingredientId: l.ingredientId, quantity, totalCostCents: digitsToCents(l.total), ...(l.expiresOn ? { expiresOn: l.expiresOn } : {}) });
    }
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const reply = await gateway.purchaseMany({ items, ...(note.trim() ? { note: note.trim() } : {}) });
      if (!reply.ok) return setError(reply.error);
      await onDone();
      setResult(reply.data);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const close = () => { if (!inFlight.current) onClose(); };

  if (result) {
    const rises = (result.priceChanges ?? []).filter((c) => c.increasePercent !== null && c.increasePercent > 0);
    return <Modal open labelledBy={title} width={560} sheetOnMobile fitContent onClose={onClose}>
      <div className="estoque__form">
        <h2 id={title}>Compra registrada</h2>
        <StateMessage tone="success" title={`${result.items} ingrediente(s) entraram no estoque`}>
          {owner && result.totalCents !== undefined ? <>Total da compra: <strong>{money(result.totalCents)}</strong>. O custo médio de cada um já foi atualizado.</> : "O saldo de cada ingrediente já foi atualizado."}
        </StateMessage>
        {rises.length > 0 && <StateMessage tone="warning" title="Ficou mais caro que a última compra">
          <ul className="estoque__list">{rises.map((c) => {
            const i = byId.get(c.ingredientId);
            return <li key={c.ingredientId}><strong>{i?.name}</strong>: +{c.increasePercent!.toLocaleString("pt-BR")}%
              {i && c.previousUnitCostMillicents !== null && <span className="estoque__muted"> ({unitCostLabel(c.previousUnitCostMillicents, i.unit)} → {unitCostLabel(c.unitCostMillicents, i.unit)})</span>}</li>;
          })}</ul>
          Confira a margem dos pratos que usam esses ingredientes em “Receitas”.
        </StateMessage>}
        <p className="estoque__hint">Lançou errado? Em “Compras”, use “Cancelar compra”: o saldo e o custo voltam ao que eram.</p>
        <div className="estoque__actions"><Button variant="primary" onClick={onClose}>Concluir</Button></div>
      </div>
    </Modal>;
  }

  return <Modal open labelledBy={title} width={760} sheetOnMobile fitContent onClose={close}>
    <form className="estoque__form" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <h2 id={title}>Registrar compra</h2>
      <p className="estoque__hint">Lance a nota inteira de uma vez: uma linha por ingrediente, com a quantidade e o valor pago no total daquele item.</p>
      <ol className="estoque__purchase">
        {lines.map((l, index) => {
          const ingredient = byId.get(l.ingredientId);
          return <li key={l.key}>
            <span className="estoque__purchase-n" aria-hidden>{index + 1}</span>
            <label>Ingrediente
              <select required value={l.ingredientId} disabled={busy} onChange={(event) => {
                const unit = byId.get(event.target.value)?.unit;
                patch(l.key, { ingredientId: event.target.value, unit: unit ? inputUnitOptions(unit)[0].id : "big" });
              }}>
                <option value="">Escolha…</option>
                {active.map((i) => <option key={i.id} value={i.id} disabled={chosen.has(i.id) && i.id !== l.ingredientId}>{i.name}</option>)}
              </select>
              {ingredient && <small className="estoque__muted">Tem agora: {formatQty(ingredient.stockQty, ingredient.unit)}</small>}
            </label>
            <div className="estoque__qty">
              <label>Quantidade<input inputMode="decimal" value={l.qty} disabled={busy || !ingredient} onChange={(event) => patch(l.key, { qty: event.target.value })} /></label>
              <select aria-label={`Unidade da linha ${index + 1}`} value={l.unit} disabled={busy || !ingredient} onChange={(event) => patch(l.key, { unit: event.target.value as InputUnit })}>
                {(ingredient ? inputUnitOptions(ingredient.unit) : [{ id: "big" as InputUnit, label: "—" }]).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
            </div>
            <label>Valor pago<MoneyInput name={`total-${l.key}`} value={l.total} onChange={(value) => patch(l.key, { total: value })} /></label>
            <label>Validade (opcional)<input type="date" value={l.expiresOn} disabled={busy} onChange={(event) => patch(l.key, { expiresOn: event.target.value })} /></label>
            <Button variant="quiet" aria-label={`Remover linha ${index + 1}`} disabled={busy || lines.length === 1} onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))}>Remover</Button>
          </li>;
        })}
      </ol>
      <Button icon="plus" disabled={busy || lines.length >= Math.min(50, active.length)} onClick={() => setLines((all) => [...all, blank()])}>Adicionar ingrediente</Button>
      <label>Fornecedor ou nº da nota (opcional)<input maxLength={120} value={note} disabled={busy} placeholder="Ex.: Atacadão, NF 1234" onChange={(event) => setNote(event.target.value)} /></label>
      <p className="estoque__purchase-total">Total da compra: <strong>{money(totalCents)}</strong></p>
      {error && <StateMessage tone="danger" title="Compra não registrada">{error}</StateMessage>}
      <div className="estoque__actions">
        <Button onClick={close} disabled={busy}>Cancelar</Button>
        <Button type="submit" variant="primary" busy={busy}>Registrar compra</Button>
      </div>
    </form>
  </Modal>;
}
