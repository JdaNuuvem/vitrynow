"use client";

import { useId, useState } from "react";
import { Modal } from "@/shared/ui/Modal";
import { orderHash } from "@/shared/format/orderCode";
import { formatCents } from "@/shared/format/money";
import { CANCEL_REASONS, validateCancel, type CancelDraft } from "../cancelReasons";
import { ITEM_CANCEL_REASON_CODES, type CancelItemTarget } from "../orderItemEdit";

type Props = {
  target: CancelItemTarget;
  // Devolve o texto do erro (a folha mostra) ou null quando deu certo (a folha fecha).
  onConfirm: (draft: CancelDraft) => Promise<string | null>;
  onClose: () => void;
};

const REASONS = CANCEL_REASONS.filter((reason) => (ITEM_CANCEL_REASON_CODES as readonly string[]).includes(reason.code));

// P6 (auditoria de exceções, D6): folha de CANCELAR UM ITEM. Mesmo desenho da folha de cancelar o pedido, com os motivos que cabem a
// um item. O pedido segue; o item fica riscado no detalhe e a cozinha recebe o tíquete de alteração (loja em fila).
export function CancelItemDialog({ target, onConfirm, onClose }: Props) {
  const titleId = useId();
  const noteId = useId();
  const [draft, setDraft] = useState<CancelDraft>({ code: null, text: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const validation = validateCancel(draft);
  const { order, item } = target;

  function close() {
    if (!busy) onClose();
  }

  async function submit() {
    setBusy(true);
    setError(null);
    const failure = await onConfirm(draft);
    setBusy(false);
    if (failure === null) return onClose();
    setError(failure);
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
        <h2 id={titleId}>Cancelar item do pedido {orderHash(order.code)}</h2>
        <p className="cancel-dialog__effect">
          Sai do pedido: <strong>{item.quantity}× {item.productName}</strong> ({formatCents(target.lineCents)}). O resto do pedido continua e o total
          é refeito.
        </p>

        {error && (
          <div role="alert" className="cancel-dialog__alert">
            {error}
          </div>
        )}

        <fieldset className="cancel-dialog__reasons" disabled={busy}>
          <legend>Por que cancelar o item?</legend>
          {REASONS.map((reason) => (
            <label key={reason.code} className={draft.code === reason.code ? "is-checked" : undefined}>
              <input type="radio" name="motivo-item" value={reason.code} checked={draft.code === reason.code} onChange={() => setDraft((previous) => ({ ...previous, code: reason.code }))} />
              {reason.label}
            </label>
          ))}
        </fieldset>

        {draft.code === "OUTRO" && (
          <div>
            <label htmlFor={noteId} className="cancel-dialog__label">
              Escreva o motivo (só a loja vê)
            </label>
            <textarea id={noteId} rows={2} maxLength={500} value={draft.text} disabled={busy} onChange={(event) => setDraft((previous) => ({ ...previous, text: event.target.value }))} />
          </div>
        )}

        {/* Estoque (D6): item já feito não devolve os insumos; contam como desperdício no relatório de lucro. */}
        {target.mayBeMade && (
          <label className="cancel-dialog__label">
            <input type="checkbox" checked={draft.stockWasted === true} disabled={busy} onChange={(event) => setDraft((previous) => ({ ...previous, stockWasted: event.target.checked }))} /> O item já
            foi feito (os insumos não voltam ao estoque e contam como desperdício)
          </label>
        )}

        <div className="cancel-dialog__actions">
          <button type="submit" className="is-danger" aria-disabled={busy || !validation.ok || undefined}>
            {busy ? "Cancelando…" : "Cancelar item"}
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
