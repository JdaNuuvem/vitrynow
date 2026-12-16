"use client";

import { useId, useState } from "react";
import { RECEIPT_REVERSE_REASON_CODES, RECEIPT_REVERSE_REASON_LABELS, UNDO_REASON_TEXT_MAX, type ReceiptReverseReasonCode } from "@meucardapio/shared-types";
import type { PaymentMethod } from "@/core/domain/storefront";
import { useSecurityConfirm } from "@/features/seguranca/SecurityConfirmProvider";
import { formatCents } from "@/shared/format/money";
import { Modal } from "@/shared/ui/Modal";
import { operationRequest } from "./storeOperations";
import { PAYMENT_METHODS } from "./TableCloseForm";
import "@/features/pedidos/pedidos-acoes.css";

// P8 (auditoria de exceções): recebimentos das últimas 24 h da mesa, com "Estornar" só para o dono. Estornar reabre a conta: os pedidos
// voltam para a mesa, o recebimento deixa de ser venda, o dinheiro sai do caixa aberto como devolução e o resto (cartão, Pix, vale) a loja
// devolve por fora (a tela lembra quanto). Pede motivo e o código de segurança (o mesmo do estorno de pedido). Folha e classes da folha de
// cancelar: nada de visual novo.

export type RecentReceipt = { id: string; receivedAt: string; totalCents: number; payments: { method: PaymentMethod; amountCents: number }[]; orders: number };
type Reversed = { reversed: { id: string; orderIds: string[]; cashCents: number; toReturn: { method: PaymentMethod; amountCents: number }[] } };

const methodLabel = (method: PaymentMethod) => PAYMENT_METHODS.find((m) => m.value === method)?.label ?? method;
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

/** Texto do resultado: o que saiu do caixa e o que a loja ainda precisa devolver por fora. */
export function reversedText({ cashCents, toReturn }: Reversed["reversed"]): string {
  const parts = ["Recebimento estornado. Os pedidos voltaram para a conta da mesa."];
  if (cashCents > 0) parts.push(`${formatCents(cashCents)} em dinheiro saiu do caixa como devolução.`);
  if (toReturn.length) parts.push(`Devolva ao cliente: ${toReturn.map((p) => `${formatCents(p.amountCents)} no ${methodLabel(p.method)}`).join(", ")} (pela maquininha ou pelo banco).`);
  return parts.join(" ");
}

export function validateReverse(code: ReceiptReverseReasonCode | null, text: string): { ok: true } | { ok: false; hint: string } {
  if (!code) return { ok: false, hint: "Escolha um motivo para continuar" };
  if (code === "OUTRO" && text.trim().length === 0) return { ok: false, hint: "Escreva o motivo para continuar" };
  return { ok: true };
}

export function RecentReceipts({ receipts, owner, busy, onReversed }: { receipts: RecentReceipt[]; owner: boolean; busy: boolean; onReversed: (message: string) => void }) {
  const [target, setTarget] = useState<RecentReceipt | null>(null);
  if (!receipts.length) return null;
  return <>
    <h3 className="mesas-conta__secao">Recebimentos recentes</h3>
    <ul className="mesas-pedidos">
      {receipts.map((receipt) => <li key={receipt.id}>
        <div className="mesas-pedidos__topo">
          <strong>Recebido às {timeOf(receipt.receivedAt)}</strong>
          <span className="operacao__muted">{receipt.payments.map((p) => methodLabel(p.method)).join(" + ")} · {receipt.orders} {receipt.orders === 1 ? "pedido" : "pedidos"}</span>
          <strong className="mesas-pedidos__total">{formatCents(receipt.totalCents)}</strong>
        </div>
        {owner && <div className="operacao__row">
          <button className="ds-button ds-button--quiet" type="button" disabled={busy} onClick={() => setTarget(receipt)}>Estornar e reabrir a conta</button>
        </div>}
      </li>)}
    </ul>
    {target && <ReceiptReverseDialog receipt={target} onClose={() => setTarget(null)} onReversed={(message) => { setTarget(null); onReversed(message); }} />}
  </>;
}

function ReceiptReverseDialog({ receipt, onClose, onReversed }: { receipt: RecentReceipt; onClose: () => void; onReversed: (message: string) => void }) {
  const { runProtected } = useSecurityConfirm();
  const titleId = useId();
  const noteId = useId();
  const [code, setCode] = useState<ReceiptReverseReasonCode | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const validation = validateReverse(code, text);
  const cashCents = receipt.payments.filter((p) => p.method === "DINHEIRO").reduce((sum, p) => sum + p.amountCents, 0);
  const others = receipt.payments.filter((p) => p.method !== "DINHEIRO");

  function close() {
    if (!busy) onClose();
  }

  async function submit() {
    if (!code) return;
    setBusy(true);
    setError(null);
    const reason = code === "OUTRO" ? { code, text: text.trim() } : { code };
    const result = await runProtected("refund", (options) => operationRequest<Reversed>(`/api/receipts/${encodeURIComponent(receipt.id)}/reverse`, "POST", { reason }, options?.headers));
    setBusy(false);
    if (result.ok) onReversed(reversedText(result.data.reversed));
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
        <h2 id={titleId}>Estornar o recebimento de {formatCents(receipt.totalCents)}</h2>
        <p className="cancel-dialog__effect">
          {receipt.orders === 1 ? "O pedido volta" : `Os ${receipt.orders} pedidos voltam`} para a conta aberta da mesa e o recebimento deixa de contar como venda. Fica no histórico com o motivo.
        </p>
        {(cashCents > 0 || others.length > 0) && (
          <p className="cancel-dialog__effect">
            {cashCents > 0 && <>{formatCents(cashCents)} em dinheiro sai do caixa aberto como devolução. </>}
            {others.length > 0 && <>Devolva ao cliente {others.map((p) => `${formatCents(p.amountCents)} no ${methodLabel(p.method)}`).join(", ")} pela maquininha ou pelo banco: o sistema só registra.</>}
          </p>
        )}

        {error && (
          <div role="alert" className="cancel-dialog__alert">
            {error}
          </div>
        )}

        <fieldset className="cancel-dialog__reasons" disabled={busy}>
          <legend>Por que estornar?</legend>
          {RECEIPT_REVERSE_REASON_CODES.map((reason) => (
            <label key={reason} className={code === reason ? "is-checked" : undefined}>
              <input type="radio" name="motivo-estorno" value={reason} checked={code === reason} onChange={() => setCode(reason)} />
              {RECEIPT_REVERSE_REASON_LABELS[reason]}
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
          <button type="submit" className="is-danger" aria-disabled={busy || !validation.ok || undefined}>
            {busy ? "Estornando…" : "Estornar recebimento"}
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
