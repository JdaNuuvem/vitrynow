"use client";

import { useId, useState } from "react";
import { UNDO_REASON_CODES, UNDO_REASON_LABELS, UNDO_REASON_TEXT_MAX, type UndoReasonCode } from "@meucardapio/shared-types";
import type { Order } from "@/core/domain/orders";
import { statusLabel } from "@/core/domain/orderLabels";
import { Modal } from "@/shared/ui/Modal";
import { orderHash } from "@/shared/format/orderCode";

export type UndoReason = { code: UndoReasonCode; text?: string };

// P2 (auditoria de exceções): desfazer pelo cartão ou pelo detalhe pede o motivo (o "Desfazer" do aviso logo depois do toque manda
// "Toque errado" sozinho). Mesma folha e mesmas classes da folha de cancelar: nada de visual novo. Nota livre só em "Outro".
export function validateUndo(code: UndoReasonCode | null, text: string): { ok: true } | { ok: false; hint: string } {
  if (!code) return { ok: false, hint: "Escolha um motivo para continuar" };
  if (code === "OUTRO" && text.trim().length === 0) return { ok: false, hint: "Escreva o motivo para continuar" };
  return { ok: true };
}

export function UndoReasonDialog({ order, onConfirm, onClose }: { order: Order; onConfirm: (reason: UndoReason) => Promise<void>; onClose: () => void }) {
  const titleId = useId();
  const noteId = useId();
  const [code, setCode] = useState<UndoReasonCode | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const validation = validateUndo(code, text);

  function close() {
    if (!busy) onClose();
  }

  return (
    <Modal open onClose={close} labelledBy={titleId} width={480} sheetOnMobile fitContent closeOnScrim={!busy}>
      <form
        className="cancel-dialog"
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy || !validation.ok || !code) return;
          setBusy(true);
          await onConfirm(code === "OUTRO" ? { code, text: text.trim() } : { code });
          setBusy(false);
          onClose();
        }}
      >
        <h2 id={titleId}>Voltar um passo no pedido {orderHash(order.code)}</h2>
        <p className="cancel-dialog__effect">O pedido volta da etapa “{statusLabel(order.status)}” para a anterior. O motivo fica no histórico do pedido.</p>

        <fieldset className="cancel-dialog__reasons" disabled={busy}>
          <legend>Por que voltar um passo?</legend>
          {UNDO_REASON_CODES.map((reason) => (
            <label key={reason} className={code === reason ? "is-checked" : undefined}>
              <input type="radio" name="motivo-desfazer" value={reason} checked={code === reason} onChange={() => setCode(reason)} />
              {UNDO_REASON_LABELS[reason]}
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
            {busy ? "Voltando…" : "Voltar um passo"}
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
