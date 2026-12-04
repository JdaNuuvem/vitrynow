"use client";

import { useRef, useState } from "react";
import type { OrderDetail } from "@/core/domain/orderDetail";
import { FetchHttpClient } from "@/core/http/FetchHttpClient";
import { Button, StateMessage } from "@/shared/design/components";
import { formatCents } from "@/shared/format/money";

const http = new FetchHttpClient();

/** Pedido pago com Pix pela CHAVE da loja (sem Mercado Pago) e ainda não conferido. */
export const needsPixCheck = (order: Pick<OrderDetail, "paymentMethod" | "payment" | "status"> & { paidAt?: string | null }) =>
  order.paymentMethod === "PIX" && !order.payment && !order.paidAt && order.status !== "CANCELADO";

// Pix pela chave da loja: o dinheiro cai direto na conta e ninguém avisa o sistema. A equipe confere no app do banco
// (valor e o código do pedido na descrição) e confirma aqui; vira dinheiro recebido no caixa e nos relatórios.
export function PixReceivedAction({ order, onConfirmed }: { order: OrderDetail; onConfirmed: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  async function confirm() {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await http.post("/api/orders/" + encodeURIComponent(order.id) + "/pix-received", {});
      if (!result.ok) return setError(result.error);
      onConfirmed();
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="pedido-refund pedido-pixkey">
      <StateMessage tone="warning" title="Confira o Pix no app do banco">
        O cliente pagou {formatCents(order.totalCents)} com a chave Pix da loja. Quando o dinheiro aparecer no banco, confirme aqui.
      </StateMessage>
      <Button variant="primary" icon="check" busy={busy} onClick={() => void confirm()}>Pix recebido</Button>
      {error && <p role="alert" className="ds-field__error">{error}</p>}
    </section>
  );
}
