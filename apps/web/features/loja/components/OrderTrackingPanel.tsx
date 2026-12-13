import { useEffect, useRef, useState } from "react";
import { isFinalOrderStatus } from "@meucardapio/shared-types/constants";
import { statusLabel } from "@/core/domain/orderLabels";
import type { OrderTracking } from "@/core/domain/storefront";
import type { ReadOrderTracking } from "@/core/gateways/StorefrontGateway";
import { TRACKING_UNAVAILABLE_MESSAGE } from "../hooks/useOrderFlow";
import { formatInStoreTimezone } from "@/shared/format/storeTime";
import { Icon } from "@/shared/icons/Icon";

// C12 (auditoria de pedidos): depois do 1º "Acompanhar", o andamento se atualiza sozinho enquanto o pedido não termina, sem o cliente
// precisar tocar (ele via "Aceito" / "Saiu para entrega" só se clicasse e acabava ligando para a loja). Aba oculta não consulta.
export const TRACKING_POLL_MS = 25_000;

// SSOT D1: horários no fuso da LOJA (vem do cardápio público), não no do celular do cliente.
export function OrderTrackingPanel({ read, chatLink, timeZone }: { read: ReadOrderTracking; chatLink?: string | null; timeZone?: string }) {
  const [tracking, setTracking] = useState<OrderTracking | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const readRef = useRef(read);
  readRef.current = read;

  // Consulta silenciosa: não troca o botão por "Consultando…" nem mostra erro de uma falha passageira (o próximo ciclo tenta de novo).
  const following = tracking !== null && !unavailable && !isFinalOrderStatus(tracking.order.status);
  useEffect(() => {
    if (!following) return;
    let stopped = false;
    const timer = setTimeout(async () => {
      if (stopped || document.visibilityState === "hidden") return void setTracking((current) => (current ? { ...current } : current));
      try {
        const result = await readRef.current();
        if (stopped) return;
        if (result.ok) setTracking(result.data);
        else if (result.status === 404) {
          setTracking(null);
          setUnavailable(true);
        } else setTracking((current) => (current ? { ...current } : current)); // agenda o próximo ciclo
      } catch {
        if (!stopped) setTracking((current) => (current ? { ...current } : current));
      }
    }, TRACKING_POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [following, tracking]);

  async function refresh() {
    setLoading(true);
    setError(null);
    try {
      const result = await read();
      if (result.ok) {
        setTracking(result.data);
      } else if (result.status === 404) {
        setTracking(null);
        setUnavailable(true);
      } else {
        setError("Não foi possível atualizar o andamento. Tente novamente.");
      }
    } catch {
      setError("Não foi possível atualizar o andamento. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }

  if (unavailable) return (
    <div>
      <p role="status" className="loja__order-note">{TRACKING_UNAVAILABLE_MESSAGE}</p>
      {chatLink && <a href={chatLink} target="_blank" rel="noreferrer" className="loja__empty-menu-link">Falar com a loja no WhatsApp</a>}
    </div>
  );

  return (
    <div className="loja__tracking menu-tracking">
      <div aria-live="polite">
        {tracking && (
          <>
            <p className="loja__tracking-status">Status do pedido · <strong>{statusLabel(tracking.order.status)}</strong></p>
            {tracking.order.awaitingPayment && <p className="loja__order-note">Aguardando pagamento.</p>}
            {tracking.timeline.length > 0 && (
              <ol className="loja__tracking-timeline" aria-label="Histórico de andamento">
                {tracking.timeline.map((event, index) => (
                  <li key={index}>
                    <span>{statusLabel(event.status)}</span>
                    <time dateTime={event.at}>{formatInStoreTimezone(event.at, timeZone, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</time>
                  </li>
                ))}
              </ol>
            )}
            {tracking.cancelReason && <p className="loja__order-note">{tracking.cancelReason.customerMessage}</p>}
            {tracking.cancelReason?.moneyLine && <p className="loja__order-note">{tracking.cancelReason.moneyLine}</p>}
          </>
        )}
        {error && <p className="loja__order-note">{error}</p>}
      </div>
      <button type="button" className="loja__tracking-button" onClick={refresh} disabled={loading}>
        <Icon name="clock" size={16} />
        {loading ? "Consultando andamento…" : error ? "Tentar novamente" : tracking ? "Atualizar andamento" : "Acompanhar pedido"}
      </button>
    </div>
  );
}
