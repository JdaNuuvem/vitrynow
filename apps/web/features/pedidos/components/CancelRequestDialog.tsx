"use client";

import { useId, useState } from "react";
import type { Order } from "@/core/domain/orders";
import { Modal } from "@/shared/ui/Modal";
import { orderHash } from "@/shared/format/orderCode";
import { CANCEL_REASONS, validateCancel, type CancelDraft } from "../cancelReasons";

type Props = {
  order: Order;
  // Devolve o texto do erro (a folha mostra) ou null quando deu certo (a folha fecha).
  onConfirm: (draft: CancelDraft) => Promise<string | null>;
  onClose: () => void;
};

// P7 (auditoria de exceções): folha de PEDIR o cancelamento, para quem não pode cancelar (equipe depois do preparo, pedido pago).
// Mesmo desenho e mesmos motivos da folha de cancelar; o pedido NÃO muda: o dono ou o gerente decide. O cliente não vê nada aqui.
export function CancelRequestDialog({ order, onConfirm, onClose }: Props) {
  const titleId = useId();
  const noteId = useId();
  const [draft, setDraft] = useState<CancelDraft>({ code: null, text: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const validation = validateCancel(draft);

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
        <h2 id={titleId}>Pedir cancelamento {orderHash(order.code)}</h2>
        <p className="cancel-dialog__effect">Só o dono ou o gerente pode cancelar este pedido agora. Diga o motivo: o pedido continua como está até eles decidirem.</p>

        {error && (
          <div role="alert" className="cancel-dialog__alert">
            {error}
          </div>
        )}

        <fieldset className="cancel-dialog__reasons" disabled={busy}>
          <legend>Por que cancelar?</legend>
          {CANCEL_REASONS.map((reason) => (
            <label key={reason.code} className={draft.code === reason.code ? "is-checked" : undefined}>
              <input type="radio" name="motivo-pedido" value={reason.code} checked={draft.code === reason.code} onChange={() => setDraft((previous) => ({ ...previous, code: reason.code }))} />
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

        <div className="cancel-dialog__actions">
          <button type="submit" className="is-danger" aria-disabled={busy || !validation.ok || undefined}>
            {busy ? "Enviando…" : "Pedir cancelamento"}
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
