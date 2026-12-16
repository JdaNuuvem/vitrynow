"use client";

import { useId, useState } from "react";
import { TABLE_MOVE_REASON_CODES, TABLE_MOVE_REASON_LABELS, UNDO_REASON_TEXT_MAX, type TableMoveReasonCode } from "@meucardapio/shared-types";
import { Modal } from "@/shared/ui/Modal";
import { operationRequest } from "./storeOperations";
import "@/features/pedidos/pedidos-acoes.css";

// P9 (auditoria de exceções): mudar o pedido de mesa (lançado na mesa errada ou o cliente mudou de lugar). Quem trabalha em Mesas.
// Escolhe a mesa nova e o motivo ("Outro" pede texto). O servidor troca, guarda no histórico do pedido ("de 01 para 05") e, com o prato
// ainda na cozinha, manda o tíquete MESA ALTERADA (ou a tela pede para avisar a cozinha). Folha e classes da folha de cancelar.

export type MoveTarget = { id: string; label: string };
export type MoveResult = { from: string; to: string; kitchenTicket: boolean; kitchenNotice: boolean };

/** Texto do resultado: para onde foi e o que a cozinha precisa saber. */
export function movedText(code: string, move: MoveResult): string {
  const kitchen = move.kitchenTicket ? " A cozinha recebe o tíquete MESA ALTERADA." : move.kitchenNotice ? ` Avise a cozinha: o prato vai para a mesa ${move.to}.` : "";
  return `Pedido ${code} foi da mesa ${move.from} para a mesa ${move.to}.${kitchen}`;
}

export function validateMove(tableId: string, code: TableMoveReasonCode | null, text: string): { ok: true } | { ok: false; hint: string } {
  if (!tableId) return { ok: false, hint: "Escolha a mesa nova para continuar" };
  if (!code) return { ok: false, hint: "Escolha um motivo para continuar" };
  if (code === "OUTRO" && text.trim().length === 0) return { ok: false, hint: "Escreva o motivo para continuar" };
  return { ok: true };
}

export function MoveOrderDialog({ order, tables, onMoved, onClose }: {
  order: { id: string; code: string };
  /** Mesas ativas para onde o pedido pode ir (sem a mesa em que ele está). */
  tables: MoveTarget[];
  onMoved: (message: string) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const selectId = useId();
  const noteId = useId();
  const [tableId, setTableId] = useState("");
  const [code, setCode] = useState<TableMoveReasonCode | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const validation = validateMove(tableId, code, text);

  function close() {
    if (!busy) onClose();
  }

  async function submit() {
    if (!code) return;
    setBusy(true);
    setError(null);
    const reason = code === "OUTRO" ? { code, text: text.trim() } : { code };
    const result = await operationRequest<{ move: MoveResult }>(`/api/orders/${encodeURIComponent(order.id)}/move-table`, "POST", { tableId, reason });
    setBusy(false);
    if (result.ok) onMoved(movedText(order.code, result.data.move));
    else setError(result.error);
  }

  return (
    <Modal open onClose={close} labelledBy={titleId} width={480} sheetOnMobile fitContent closeOnScrim={!busy}>
      <form
        className="cancel-dialog"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && validation.ok) void submit();
        }}
      >
        <h2 id={titleId}>Mudar o pedido {order.code} de mesa</h2>
        <p className="cancel-dialog__effect">O pedido e o valor dele vão para a conta da mesa nova. A troca fica no histórico do pedido; se o prato ainda estiver na cozinha, ela é avisada.</p>

        {error && (
          <div role="alert" className="cancel-dialog__alert">
            {error}
          </div>
        )}

        <div>
          <label htmlFor={selectId} className="cancel-dialog__label">Mesa nova</label>
          <select id={selectId} value={tableId} disabled={busy} onChange={(event) => setTableId(event.target.value)}>
            <option value="">Escolha a mesa</option>
            {tables.map((table) => <option key={table.id} value={table.id}>{table.label}</option>)}
          </select>
        </div>

        <fieldset className="cancel-dialog__reasons" disabled={busy}>
          <legend>Por que mudar de mesa?</legend>
          {TABLE_MOVE_REASON_CODES.map((reason) => (
            <label key={reason} className={code === reason ? "is-checked" : undefined}>
              <input type="radio" name="motivo-mesa" value={reason} checked={code === reason} onChange={() => setCode(reason)} />
              {TABLE_MOVE_REASON_LABELS[reason]}
            </label>
          ))}
        </fieldset>

        {code === "OUTRO" && (
          <div>
            <label htmlFor={noteId} className="cancel-dialog__label">
              Escreva o motivo (só a loja vê)
            </label>
            <textarea id={noteId} rows={2} maxLength={UNDO_REASON_TEXT_MAX} value={text} disabled={busy} onChange={(event) => setText(event.target.value)} />
          </div>
        )}

        <div className="cancel-dialog__actions">
          <button type="submit" aria-disabled={busy || !validation.ok || undefined}>
            {busy ? "Mudando…" : "Mudar de mesa"}
          </button>
          {!validation.ok && <p className="cancel-dialog__hint">{validation.hint}</p>}
          <button type="button" className="cancel-dialog__back" onClick={close} disabled={busy}>
            Voltar
          </button>
        </div>
      </form>
    </Modal>
  );
}
