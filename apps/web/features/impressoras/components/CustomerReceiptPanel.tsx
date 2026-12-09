"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CustomerReceiptMode, PrintMode } from "@/core/gateways/PrintQueueGateway";
import { usePanelServices } from "@/core/services/PanelServices";
import { Button, Panel, StateMessage } from "@/shared/design/components";

// Comprovante do cliente (NÃO fiscal) junto com o pedido: o dono escolhe uma das 3 opções e salva na hora, sem botão extra.
// Só tem efeito na fila de impressão; com a impressão direta a tela avisa. O comprovante avulso fica no detalhe do pedido.
const OPTIONS: { value: CustomerReceiptMode; title: string; hint: string }[] = [
  { value: "OFF", title: "Não imprimir", hint: "Só o tíquete da cozinha sai sozinho." },
  { value: "ALWAYS", title: "Todos os pedidos", hint: "Sai um comprovante para o cliente em cada pedido." },
  { value: "DELIVERY", title: "Só delivery", hint: "O comprovante vai junto com o entregador." },
];

export function CustomerReceiptPanel() {
  const { printQueue } = usePanelServices();
  const [mode, setMode] = useState<PrintMode | null>(null);
  const [value, setValue] = useState<CustomerReceiptMode | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);

  const load = useCallback(async () => {
    setLoadError(null);
    const result = await printQueue.configuration();
    if (!result.ok) return setLoadError(result.error);
    setMode(result.data.mode);
    setValue(result.data.customerReceipt ?? "OFF");
  }, [printQueue]);

  useEffect(() => { void load(); }, [load]);

  async function choose(next: CustomerReceiptMode) {
    if (saving.current || next === value) return;
    const previous = value;
    saving.current = true;
    setBusy(true);
    setError(null);
    setSaved(false);
    setValue(next);
    const result = await printQueue.setCustomerReceipt(next);
    if (result.ok) {
      setValue(result.data.customerReceipt);
      setSaved(true);
    } else {
      setValue(previous);
      setError(result.error);
    }
    saving.current = false;
    setBusy(false);
  }

  return <Panel title="Comprovante do cliente">
    <div className="print-settings__section">
      <p className="print-settings__muted">Papel com os itens, valores e forma de pagamento para entregar ao cliente. Não é nota fiscal.</p>
      {loadError ? <StateMessage title="Falha ao consultar o comprovante" tone="danger"
        action={<Button onClick={() => void load()}>Tentar novamente</Button>}>{loadError}</StateMessage>
        : !value ? <StateMessage title="Consultando…" busy /> : <>
          <strong id="customer-receipt-label">Imprimir junto com o pedido</strong>
          <div className="print-receipt__options" role="radiogroup" aria-labelledby="customer-receipt-label" aria-busy={busy}>
            {OPTIONS.map((option) => <label key={option.value} className="print-receipt__option">
              <input type="radio" name="customer-receipt" value={option.value} checked={value === option.value}
                disabled={busy} onChange={() => void choose(option.value)} />
              <span><strong>{option.title}</strong><small>{option.hint}</small></span>
            </label>)}
          </div>
          {saved && <p role="status" className="print-receipt__saved">Preferência salva.</p>}
          {error && <StateMessage tone="danger" title={error} />}
          {mode === "LEGACY" && value !== "OFF" && <StateMessage tone="warning" title="Ative a fila de impressão">
            O comprovante só sai com a fila de impressão ligada (em “Modo de impressão”, acima).
          </StateMessage>}
          <p className="print-settings__muted">Para imprimir o comprovante de um pedido específico, abra o pedido e toque em “Imprimir comprovante”.</p>
        </>}
    </div>
  </Panel>;
}
