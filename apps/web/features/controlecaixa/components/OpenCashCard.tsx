"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { digitsToCents } from "@/shared/format/money";
import { MoneyInput } from "@/shared/ui/MoneyInput";
import { Button, Field, StateMessage } from "@/shared/design/components";

/** Abrir o caixa: um campo principal (dinheiro na gaveta), passos numerados e o que acontece depois de abrir. */
export function OpenCashCard({ onOpen }: { onOpen: (openingBalanceCents: number, notes?: string) => Promise<string | null> }) {
  const id = useId();
  const [value, setValue] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const cents = digitsToCents(value);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!value || cents > 100_000_000 || pending.current) return;
    pending.current = true;
    setError(null);
    setBusy(true);
    try {
      setError(await onOpen(cents, notes.trim() || undefined));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="controlecaixa__card controlecaixa__open" aria-labelledby={id + "-titulo"}>
      <div className="controlecaixa__open-body">
      <div className="controlecaixa__open-intro">
      <header className="controlecaixa__open-head">
        <h2 id={id + "-titulo"}>Abrir caixa</h2>
        <p>Comece o dia por aqui. Depois de aberto, você registra entradas e saídas de dinheiro e, no fim do expediente, fecha o caixa.</p>
      </header>
      <ol className="controlecaixa__steps" aria-label="Como abrir">
        <li><span>Conte o dinheiro que está na gaveta agora (o troco).</span></li>
        <li><span>Digite esse valor em <strong>Saldo inicial</strong>. Se a gaveta estiver vazia, digite 0.</span></li>
        <li><span>Toque em <strong>Abrir caixa</strong>.</span></li>
      </ol>
      </div>
      <form className="cash-edit controlecaixa__open-form" onSubmit={submit}>
        <div className="cash-edit__money controlecaixa__money-big">
          <label htmlFor={id + "-abertura"}>Saldo inicial em dinheiro</label>
          <MoneyInput id={id + "-abertura"} name="openingBalance" value={value} onChange={setValue} />
          <small className="controlecaixa__hint">Só o dinheiro em espécie. Pix e cartão não entram aqui.</small>
        </div>
        <Field id={id + "-observacao"} label="Observação (opcional)">
          <textarea id={id + "-observacao"} rows={2} value={notes} maxLength={300} placeholder="Ex.: troco deixado pelo turno da manhã" onChange={(event) => setNotes(event.target.value)} />
        </Field>
        {error && <StateMessage tone="danger" title={error} />}
        <Button variant="primary" type="submit" busy={busy} disabled={!value || cents > 100_000_000} className="controlecaixa__cta">Abrir caixa</Button>
      </form>
      </div>
    </section>
  );
}
