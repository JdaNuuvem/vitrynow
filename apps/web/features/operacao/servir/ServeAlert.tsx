"use client";

import { Button } from "@/shared/design/components";
import { Icon } from "@/shared/icons/Icon";
import { orderHash } from "@/shared/format/orderCode";
import { ageText, minutesInState } from "@/features/pedidos/orderAge";
import { useNow } from "@/features/pedidos/hooks/useNow";
import { useArrivalChime } from "@/features/pedidos/cozinha/useArrivalChime";
import { useServe } from "./useServe";
import "./servir.css";

export const SERVE_CHIME_PREF_KEY = "vitrynow.garcom.som";

// Aviso ao garçom (Salão 3D e Mesas): "Prato pronto" assim que a cozinha toca Pronto, com bipe e o botão "Entregue na mesa".
// Sem prato pronto, não ocupa espaço na tela.
export function ServeAlert() {
  const s = useServe();
  const nowMs = useNow(15_000);
  const chime = useArrivalChime(s.orders ? s.orders.map((order) => order.id) : null, SERVE_CHIME_PREF_KEY);
  if (!s.orders || (s.orders.length === 0 && !s.notice)) return null;

  return (
    <section className="servir" aria-label="Pratos prontos para servir">
      <header className="servir__head">
        <Icon name="bell" size={18} />
        <strong>{s.orders.length === 1 ? "Prato pronto para servir" : `${s.orders.length} pratos prontos para servir`}</strong>
        <Button variant="quiet" className="servir__sound" onClick={chime.toggle} aria-pressed={chime.enabled} icon={chime.enabled ? "volume" : "volumeOff"}>
          {chime.enabled ? "Som ligado" : "Som desligado"}
        </Button>
      </header>
      {s.notice && (
        <p className="servir__notice" role="alert">
          {s.notice}
          <button type="button" onClick={s.dismissNotice} aria-label="Fechar aviso"><Icon name="close" size={16} /></button>
        </p>
      )}
      <ul className="servir__list">
        {s.orders.map((order) => {
          const minutes = minutesInState(order.readySince, nowMs, s.skewMs);
          return (
            <li key={order.id} className="servir__item" data-mine={order.mine || undefined} aria-label={`${order.tableLabel}, pedido ${order.code}`}>
              <div className="servir__info">
                <p className="servir__title">
                  <strong>{order.tableLabel}</strong>
                  <span className="servir__code">{orderHash(order.code)}</span>
                  {minutes !== null && <span className="servir__age">pronto {ageText(minutes)}</span>}
                </p>
                <p className="servir__who">
                  {order.mine ? "Sua mesa" : order.waiterName ? `Garçom: ${order.waiterName}` : "Sem garçom definido"}
                  {order.customerName ? ` · ${order.customerName}` : ""}
                </p>
                <p className="servir__items">{order.items.map((item) => `${item.quantity}× ${item.name}`).join(", ")}</p>
              </div>
              {order.serve && (
                <Button variant="primary" busy={s.busyId === order.id} onClick={() => void s.serve(order)}>{order.serve.label}</Button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
