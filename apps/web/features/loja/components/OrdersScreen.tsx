import { formatCents } from "@/shared/format/money";
import type { ReadOrderTracking } from "@/core/gateways/StorefrontGateway";
import { PIX_PAID_REASSURANCE, TRACKING_UNAVAILABLE_MESSAGE } from "../hooks/useOrderFlow";
import type { PlacedOrder } from "../hooks/useOrderHistory";
import { storeChatLink } from "./OrderResultScreen";
import { OrderTrackingPanel } from "./OrderTrackingPanel";
import { formatInStoreTimezone } from "@/shared/format/storeTime";
import { Icon } from "@/shared/icons/Icon";
import "../purchase-flow.css";

// Pedidos feitos nesta sessão podem ser consultados. Depois de recarregar, sobra o comprovante local.
export function OrdersScreen({
  orders,
  storeName,
  whatsapp = null,
  pendingPix = null,
  trackingFor,
  timeZone,
}: {
  timeZone?: string; // SSOT D1: fuso da loja
  orders: PlacedOrder[];
  storeName: string;
  whatsapp?: string | null;
  pendingPix?: { code: string; expiresAt: number } | null;
  trackingFor?: (order: PlacedOrder) => ReadOrderTracking | undefined;
}) {
  return (
    <div className="loja__orders menu-orders">
      <h1 className="loja__orders-title">Meus pedidos</h1>
      {orders.length === 0 ? (
        <div className="menu-orders__empty"><Icon name="orders" size={28} /><p className="loja__muted">Você ainda não fez pedidos em {storeName} neste aparelho.</p></div>
      ) : (
        <div className="menu-orders__list">
          {orders.map((order) => {
            const read = trackingFor?.(order);
            const chatLink = storeChatLink(whatsapp, order.code);
            const pixStillValid = pendingPix !== null && pendingPix.code === order.code && Date.now() < pendingPix.expiresAt;
            return (
              <article key={order.code + order.placedAt} className="menu-orders__ticket">
                <header>
                  <span className="menu-orders__icon"><Icon name="orders" size={20} /></span>
                  <div><h2 className="loja__order-code">Pedido #{order.code}</h2>
                    <time className="loja__order-date" dateTime={order.placedAt}>{formatInStoreTimezone(order.placedAt, timeZone)}</time>
                  </div>
                  {order.totalCents != null && <strong className="loja__order-total">{formatCents(order.totalCents)}</strong>}
                </header>
                <div className="menu-orders__body">
                  {read ? <OrderTrackingPanel read={read} timeZone={timeZone} /> : <p className="loja__order-note">{TRACKING_UNAVAILABLE_MESSAGE}</p>}
                  {!read && pixStillValid && <p className="loja__order-note">{PIX_PAID_REASSURANCE}</p>}
                  {chatLink && (
                    <a href={chatLink} target="_blank" rel="noreferrer" className="loja__empty-menu-link">
                      Falar com a loja no WhatsApp
                    </a>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
