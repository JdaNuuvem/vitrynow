import { useId, useState } from "react";
import { PAYMENT_PROOF_ACCEPT } from "@/core/domain/storefront";
import "./payment-proof.css";

// Campo de envio do comprovante do Pix (foto ou PDF). Usado no pop-up e no bloco do Pix, depois de fechado o pop-up.
export function PaymentProofPicker({ onSend, onSent }: { onSend: (file: File) => Promise<string | null>; onSent?: () => void }) {
  const inputId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    if (!file || sending) return;
    setSending(true);
    setError(null);
    const failure = await onSend(file);
    setSending(false);
    if (failure) setError(failure);
    else onSent?.();
  }

  return (
    <div className="loja__proof-picker">
      <label htmlFor={inputId} className="loja__proof-drop">
        <span className="loja__proof-drop-title">{file ? file.name : "Escolher foto ou PDF do comprovante"}</span>
        <span className="loja__result-hint">{file ? "Toque para trocar o arquivo" : "Print da tela do banco ou PDF, até 5 MB"}</span>
      </label>
      <input
        id={inputId}
        type="file"
        accept={PAYMENT_PROOF_ACCEPT}
        className="loja__proof-input"
        onChange={(event) => {
          setFile(event.target.files?.[0] ?? null);
          setError(null);
        }}
      />
      {error && <p role="alert" className="loja__proof-error">{error}</p>}
      <button type="button" className="loja__cta" disabled={!file || sending} onClick={() => void send()}>
        {sending ? "Enviando..." : "Enviar comprovante"}
      </button>
    </div>
  );
}
