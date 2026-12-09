"use client";

import { useCallback, useEffect, useState } from "react";
import { formatQty, MOVEMENT_LABEL, SPOILAGE_REASONS, SYSTEM_WASTE_REASONS, WASTE_REASONS, type Ingredient, type StockMovement, type StockMovementType } from "@/core/domain/stock";
import { usePanelServices } from "@/core/services/PanelServices";
import { Button, DataTable, StateMessage, StatusBadge } from "@/shared/design/components";
import { activeStoreTimezone, formatInStoreTimezone } from "@/shared/format/storeTime";
import { useMoney } from "../useMoney";
import { shortDate } from "./IngredientsTab";

const REASON_LABEL: Record<string, string> = { ...WASTE_REASONS, ...SPOILAGE_REASONS, ...SYSTEM_WASTE_REASONS, CONTAGEM_SOBRA: "Sobra na contagem", CONTAGEM_FALTA: "Falta na contagem" };

export type HistoryMode = "purchases" | "losses" | "all";

// Histórico de movimentações. Em "Compras" e "Perdas" o tipo é fixo e o botão desfaz o lançamento manual (compra de vários itens
// e perda de prato desfazem o grupo inteiro). Pede confirmação antes: desfazer mexe no saldo e no custo.
export function HistoryTab({ mode, ingredients, owner, onChanged, version }: { mode: HistoryMode; ingredients: Ingredient[]; owner: boolean; onChanged: () => unknown; version: number }) {
  const { stock } = usePanelServices();
  const { money } = useMoney();
  const [ingredientId, setIngredientId] = useState("");
  const [type, setType] = useState("");
  const [rows, setRows] = useState<StockMovement[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [undoing, setUndoing] = useState<string | null>(null);
  const [undoError, setUndoError] = useState<string | null>(null);
  const fixedType: StockMovementType | "LOSS" | undefined = mode === "purchases" ? "PURCHASE" : mode === "losses" ? "LOSS" : (type || undefined) as StockMovementType | "LOSS" | undefined;

  const load = useCallback(async (after?: string) => {
    setError(null);
    const result = await stock.movements({ ingredientId: ingredientId || undefined, type: fixedType, cursor: after });
    if (!result.ok) return setError(result.error);
    setRows((current) => (after ? [...(current ?? []), ...result.data.movements] : result.data.movements));
    setCursor(result.data.nextCursor);
  }, [stock, ingredientId, fixedType]);
  useEffect(() => { void load(); }, [load, version]);

  async function undo(m: StockMovement) {
    if (undoing) return;
    setUndoing(m.id);
    setUndoError(null);
    const result = await stock.undoMovement(m.id);
    setUndoing(null);
    setConfirming(null);
    if (!result.ok) return setUndoError(result.error);
    await load();
    await onChanged();
  }
  const undoLabel = (m: StockMovement) => (m.type === "PURCHASE" ? (m.groupId ? "Cancelar compra inteira" : "Cancelar compra") : m.groupId ? "Desfazer prato inteiro" : "Desfazer");
  const doneLabel = (m: StockMovement) => (m.type === "PURCHASE" ? "Cancelada" : "Desfeito");
  const who = (m: StockMovement) => m.userEmail ?? (m.orderId ? "Pedido" : "Sistema");

  return <>
    <div className="estoque__filters">
      <label>Ingrediente<select value={ingredientId} onChange={(event) => setIngredientId(event.target.value)}>
        <option value="">Todos</option>{ingredients.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
      </select></label>
      {mode === "all" && <label>Tipo<select value={type} onChange={(event) => setType(event.target.value)}>
        <option value="">Todos</option><option value="LOSS">Só perdas (desperdício e estragado)</option>{Object.entries(MOVEMENT_LABEL).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>}
    </div>
    {error && <StateMessage tone="danger" title="Histórico indisponível" action={<Button onClick={() => void load()}>Tentar novamente</Button>}>{error}</StateMessage>}
    {!rows && !error && <StateMessage title="Carregando" busy />}
    {rows && rows.length === 0 && <StateMessage title={mode === "purchases" ? "Nenhuma compra registrada" : mode === "losses" ? "Nenhuma perda registrada" : "Nenhuma movimentação"} />}
    {undoError && <StateMessage tone="danger" title="Não foi possível desfazer">{undoError}</StateMessage>}
    {rows && rows.length > 0 && <DataTable label={mode === "purchases" ? "Compras" : mode === "losses" ? "Perdas" : "Movimentações"} headers={["Quando", "Ingrediente", ...(mode === "all" ? ["Tipo"] : []), mode === "purchases" ? "Fornecedor / validade" : "Motivo", "Quantidade", ...(owner ? [mode === "purchases" ? "Valor" : "Custo"] : []), "Quem", ""]}>
      {rows.map((m) => <tr key={m.id} className={m.undone || m.reversalOfId ? "estoque__inactive" : undefined}>
        <td>{formatInStoreTimezone(m.createdAt, activeStoreTimezone(), { dateStyle: "short", timeStyle: "short" })}</td>
        <td>{m.ingredient.name}</td>
        {mode === "all" && <td>{MOVEMENT_LABEL[m.type]}</td>}
        <td>
          {m.reversalOfId ? (m.type === "PURCHASE" ? "Cancelamento" : "Desfeito: ") : ""}
          {m.type !== "PURCHASE" && (m.reason ? REASON_LABEL[m.reason] ?? m.reason : "—")}
          {m.note && <span className="estoque__muted">{m.type === "PURCHASE" ? "" : " · "}{m.note}</span>}
          {m.expiresOn && <span className="estoque__muted"> · validade {shortDate(m.expiresOn)}</span>}
          {m.type === "PURCHASE" && !m.note && !m.expiresOn && !m.reversalOfId && "—"}
        </td>
        <td className={m.quantity < 0 ? "estoque__negative" : "estoque__positive"}>{m.quantity > 0 ? "+" : ""}{formatQty(m.quantity, m.ingredient.unit)}</td>
        {owner && <td>{money(Math.abs(m.costCents ?? 0))}</td>}
        <td className="estoque__muted">{who(m)}</td>
        <td>{m.undone ? <StatusBadge>{doneLabel(m)}</StatusBadge>
          : m.canUndo ? (confirming === m.id
            ? <span className="estoque__confirm"><Button variant="danger" busy={undoing === m.id} onClick={() => void undo(m)}>Confirmar</Button><Button variant="quiet" disabled={undoing === m.id} onClick={() => setConfirming(null)}>Voltar</Button></span>
            : <Button variant="quiet" onClick={() => setConfirming(m.id)}>{undoLabel(m)}</Button>)
            : null}</td>
      </tr>)}
    </DataTable>}
    {cursor && <Button onClick={() => void load(cursor)}>Carregar mais</Button>}
  </>;
}
