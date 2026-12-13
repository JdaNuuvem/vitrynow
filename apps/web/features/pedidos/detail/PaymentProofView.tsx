"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { Button, StateMessage } from "@/shared/design/components";

export type PaymentProofInfo = { sentAt: string | null; mime: string | null };

// Comprovante do Pix enviado pelo cliente (loja sem pagamento online). O arquivo é privado: vem da API com o login do painel.
export function PaymentProofView({ orderId, proof }: { orderId: string; proof: PaymentProofInfo }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  if (!proof.sentAt) {
    return (
      <section className="pedido-proof">
        <StateMessage tone="warning" title="Sem comprovante">O cliente ainda não enviou o comprovante do Pix.</StateMessage>
      </section>
    );
  }

  async function open() {
    setBusy(true);
    setError("");
    try {
      const response = await apiFetch("/api/orders/" + encodeURIComponent(orderId) + "/payment-proof");
      if (!response.ok) return setError("Não foi possível abrir o comprovante. Tente de novo.");
      setUrl(URL.createObjectURL(await response.blob()));
    } finally {
      setBusy(false);
    }
  }

  const sentAt = new Date(proof.sentAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  return (
    <section className="pedido-proof" aria-label="Comprovante do Pix">
      <p className="pedido-proof__title">Comprovante do Pix enviado pelo cliente em {sentAt}</p>
      {!url && <Button variant="secondary" icon="image" busy={busy} onClick={() => void open()}>Ver comprovante</Button>}
      {url && proof.mime === "application/pdf" && <a className="pedido-proof__link" href={url} target="_blank" rel="noreferrer">Abrir o PDF do comprovante</a>}
      {url && proof.mime !== "application/pdf" && (
        <a href={url} target="_blank" rel="noreferrer" className="pedido-proof__image-link">
          <img src={url} alt="Comprovante do Pix enviado pelo cliente" className="pedido-proof__image" />
        </a>
      )}
      {error && <p role="alert" className="ds-field__error">{error}</p>}
    </section>
  );
}
