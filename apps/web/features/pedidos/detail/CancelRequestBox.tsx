"use client";

import { useId, useRef, useState } from "react";
import { CANCEL_REQUEST_KITCHEN_ANSWERS, CANCEL_REQUEST_KITCHEN_LABELS, CANCEL_REQUEST_REJECT_TEXT_MAX, type CancelRequestKitchenAnswer } from "@meucardapio/shared-types";
import type { Order } from "@/core/domain/orders";
import type { HttpResult } from "@/core/http/HttpClient";
import { usePanelServices } from "@/core/services/PanelServices";
import { useStoreTimezone } from "@/features/shell/useStoreTimezone";
import { Button, Field, StateMessage } from "@/shared/design/components";
import { formatInStoreTimezone } from "@/shared/format/storeTime";
import { cancelRequestKitchenText, cancelRequestReason, validateReject } from "../cancelRequest";
import { deriveCardActions, type CardAction } from "../orderActions";
import { explainOrderError } from "../orderErrors";

type Props = {
  order: Order;
  // "Cancelar o pedido" abre a MESMA folha de cancelar (já preenchida com o motivo pedido): aprovar = cancelar pelo fluxo normal.
  onOpenCancel: (order: Order, action: CardAction) => void;
  // Recusou ou respondeu: o detalhe e o quadro recarregam.
  onChanged: () => void;
};

/** O "Cancelar" que este usuário pode usar agora (o servidor listou em allowedTransitions); null se o cancelamento está bloqueado. */
export function approveAction(order: Order): CardAction | null {
  const actions = deriveCardActions(order);
  return [actions.secondary, ...actions.menu].find((action): action is CardAction => Boolean(action && action.kind === "CANCEL" && !action.disabledReason)) ?? null;
}

// P7 (auditoria de exceções): pedido de cancelamento em aberto, no detalhe. Todos veem quem pediu, o motivo e a resposta da cozinha;
// qualquer um da operação responde pela cozinha; só o dono ou o gerente (D1) decide: cancela pela folha normal ou recusa com motivo.
export function CancelRequestBox({ order, onOpenCancel, onChanged }: Props) {
  const { orders } = usePanelServices();
  const timeZone = useStoreTimezone();
  const textId = useId();
  const [rejecting, setRejecting] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sending = useRef(false);
  const request = order.cancelRequest;
  if (!request) return null;

  const decider = order.canDecideCancelRequest === true;
  const approve = decider ? approveAction(order) : null;
  const blockedCancel = decider && !approve ? deriveCardActions(order).menu.find((action) => action.kind === "CANCEL")?.disabledReason ?? null : null;
  const validation = validateReject(text);
  const at = formatInStoreTimezone(request.at, timeZone, { hour: "2-digit", minute: "2-digit" });

  async function send(call: () => Promise<HttpResult<unknown>>) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await call();
      if (!result.ok) return setError(explainOrderError(result).message);
      setRejecting(false);
      setText("");
      onChanged();
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="pedido-refund" aria-label="Pedido de cancelamento">
      <StateMessage tone="warning" title="Cancelamento pedido">
        <p>
          {request.by ?? "Equipe"} pediu às {at}. Motivo: {cancelRequestReason(request)}.
        </p>
        <p>Cozinha: {cancelRequestKitchenText(request)}</p>
        {!decider && <p>O dono ou o gerente decide se cancela.</p>}
      </StateMessage>

      <div className="pedido-refund__actions" role="group" aria-label="A cozinha já preparou?">
        {CANCEL_REQUEST_KITCHEN_ANSWERS.map((answer: CancelRequestKitchenAnswer) => (
          <Button key={answer} aria-pressed={request.kitchenAnswer === answer} disabled={busy} onClick={() => void send(() => orders.answerCancelRequest(order.id, answer))}>
            {CANCEL_REQUEST_KITCHEN_LABELS[answer]}
          </Button>
        ))}
      </div>

      {decider && !rejecting && (
        <div className="pedido-refund__actions">
          {blockedCancel && <p className="pedido-detalhe__help">{blockedCancel}</p>}
          <Button disabled={busy} onClick={() => setRejecting(true)}>
            Recusar
          </Button>
          {approve && (
            <Button variant="danger" disabled={busy} onClick={() => onOpenCancel(order, approve)}>
              Cancelar o pedido
            </Button>
          )}
        </div>
      )}

      {decider && rejecting && (
        <form
          className="pedido-refund__form"
          onSubmit={(event) => {
            event.preventDefault();
            if (validation.ok) void send(() => orders.rejectCancelRequest(order.id, text.trim()));
          }}
        >
          <Field id={textId} label="Por que o pedido segue? (quem pediu vê)" hint={validation.ok ? undefined : validation.hint}>
            <textarea id={textId} rows={2} maxLength={CANCEL_REQUEST_REJECT_TEXT_MAX} value={text} disabled={busy} onChange={(event) => setText(event.target.value)} />
          </Field>
          <div className="pedido-refund__actions">
            <Button disabled={busy} onClick={() => setRejecting(false)}>
              Voltar
            </Button>
            <Button type="submit" variant="primary" busy={busy} aria-disabled={!validation.ok || undefined}>
              Recusar o pedido de cancelamento
            </Button>
          </div>
        </form>
      )}

      {error && (
        <p role="alert" className="ds-field__error">
          {error}
        </p>
      )}
    </section>
  );
}
