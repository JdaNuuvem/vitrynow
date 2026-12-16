"use client";

import { useId, useState } from "react";
import { REMAKE_REASON_CODES, REMAKE_REASON_LABELS, UNDO_REASON_TEXT_MAX, type RemakeReasonCode } from "@meucardapio/shared-types";
import type { OrderDetail } from "@/core/domain/orderDetail";
import { FetchHttpClient } from "@/core/http/FetchHttpClient";
import { Button } from "@/shared/design/components";
import { orderHash } from "@/shared/format/orderCode";
import { Modal } from "@/shared/ui/Modal";
import "../pedidos-acoes.css";

// P10 (auditoria de exceções): REFAZER prato de mesa (faltou, foi para a mesa errada ou o cliente devolveu), sem cobrar de novo.
// Só aparece quando o servidor deixa (`order.canRemake`: pedido de mesa pronto ou entregue, conta aberta, dono ou gerente).
// Escolhe os pratos e o motivo ("Outro" pede texto); "o prato feito se perdeu" já vem marcado em "mesa errada" e "devolveu".
// O pedido volta para "Em preparo"; a cozinha vê REFAZER (e recebe o tíquete REFAZER quando a loja imprime pela fila).

const http = new FetchHttpClient();

export type RemakeResult = { items: string; kitchenTicket: boolean; kitchenNotice: boolean; stockWasted: boolean };

/** Prato que voltou ou foi para a mesa errada foi feito e se perdeu; prato que faltou nunca foi feito. */
export function remakeWastedByDefault(code: RemakeReasonCode): boolean {
  return code === "MESA_ERRADA" || code === "VOLTOU";
}

export function validateRemake(itemIds: string[], code: RemakeReasonCode | null, text: string): { ok: true } | { ok: false; hint: string } {
  if (itemIds.length === 0) return { ok: false, hint: "Escolha o que refazer para continuar" };
  if (!code) return { ok: false, hint: "Escolha um motivo para continuar" };
  if (code === "OUTRO" && text.trim().length === 0) return { ok: false, hint: "Escreva o motivo para continuar" };
  return { ok: true };
}

/** Texto do resultado: o que voltou para a cozinha e o que ela precisa saber. */
export function remadeText(result: RemakeResult): string {
  const kitchen = result.kitchenTicket ? "A cozinha recebe o tíquete REFAZER." : result.kitchenNotice ? "Avise a cozinha para refazer." : "A cozinha vê REFAZER no Modo cozinha.";
  const waste = result.stockWasted ? " Os insumos do prato perdido entraram como desperdício." : "";
  return `Voltou para a cozinha: ${result.items}. ${kitchen}${waste}`;
}

export function RemakeAction({ order, onRemade }: { order: OrderDetail; onRemade: () => void }) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  if (!order.canRemake && !done) return null;
  return <section className="pedido-extra" aria-label="Refazer prato">
    <div className="pedido-extra__row">
      {order.canRemake && <Button onClick={() => { setDone(null); setOpen(true); }}>Refazer prato</Button>}
      {done && <span role="status" className="pedido-extra__ok">{done}</span>}
    </div>
    {open && <RemakeDialog order={order} onClose={() => setOpen(false)} onRemade={(message) => { setOpen(false); setDone(message); onRemade(); }} />}
  </section>;
}

function RemakeDialog({ order, onRemade, onClose }: { order: OrderDetail; onRemade: (message: string) => void; onClose: () => void }) {
  const titleId = useId();
  const noteId = useId();
  const items = order.items.filter((item) => !item.canceled);
  const [itemIds, setItemIds] = useState<string[]>(items.length === 1 ? [items[0].id] : []);
  const [code, setCode] = useState<RemakeReasonCode | null>(null);
  const [text, setText] = useState("");
  const [wasted, setWasted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const validation = validateRemake(itemIds, code, text);

  function close() {
    if (!busy) onClose();
  }

  function toggle(id: string, checked: boolean) {
    setItemIds((previous) => (checked ? [...previous, id] : previous.filter((value) => value !== id)));
  }

  async function submit() {
    if (!code) return;
    setBusy(true);
    setError(null);
    const reason = code === "OUTRO" ? { code, text: text.trim() } : { code };
    const result = await http.post<{ remake: RemakeResult }>(`/api/orders/${encodeURIComponent(order.id)}/remake`, { itemIds, reason, ...(wasted ? { stockWasted: true } : {}) });
    setBusy(false);
    if (result.ok) onRemade(remadeText(result.data.remake));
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
        <h2 id={titleId}>Refazer prato do pedido {orderHash(order.code)}</h2>
        <p className="cancel-dialog__effect">O pedido volta para &quot;Em preparo&quot; e a cozinha refaz só o que você marcar. O cliente não paga de novo.</p>

        {error && (
          <div role="alert" className="cancel-dialog__alert">
            {error}
          </div>
        )}

        <fieldset className="cancel-dialog__reasons" disabled={busy}>
          <legend>O que refazer?</legend>
          {items.map((item) => (
            <label key={item.id} className={itemIds.includes(item.id) ? "is-checked" : undefined}>
              <input type="checkbox" checked={itemIds.includes(item.id)} onChange={(event) => toggle(item.id, event.target.checked)} />
              {item.quantity}× {item.productName}
            </label>
          ))}
        </fieldset>

        <fieldset className="cancel-dialog__reasons" disabled={busy}>
          <legend>Por que refazer?</legend>
          {REMAKE_REASON_CODES.map((reason) => (
            <label key={reason} className={code === reason ? "is-checked" : undefined}>
              <input type="radio" name="motivo-refazer" value={reason} checked={code === reason} onChange={() => { setCode(reason); setWasted(remakeWastedByDefault(reason)); }} />
              {REMAKE_REASON_LABELS[reason]}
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

        <label className="cancel-dialog__label">
          <input type="checkbox" checked={wasted} disabled={busy} onChange={(event) => setWasted(event.target.checked)} /> O prato feito se perdeu (os insumos
          saem de novo e contam como desperdício)
        </label>

        <div className="cancel-dialog__actions">
          <button type="submit" aria-disabled={busy || !validation.ok || undefined}>
            {busy ? "Enviando…" : "Mandar refazer"}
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
