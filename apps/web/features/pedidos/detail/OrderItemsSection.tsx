"use client";

import Link from "next/link";
import { detailItemTotal, type OrderDetail } from "@/core/domain/orderDetail";
import { formatCents } from "@/shared/format/money";
import { addItemsHref, canCancelItem, canceledItemText, cancelItemTarget, itemEditNote, type CancelItemTarget } from "../orderItemEdit";

type Props = {
  order: OrderDetail;
  timeOf: (iso: string) => string;
  reasonLabel: (code: string | null) => string | null;
  // P6: abre a folha de cancelar o item (sem o handler, o botão não aparece).
  onCancelItem?: (target: CancelItemTarget) => void;
};

// Itens do detalhe (spec 11 §3). P6 (auditoria de exceções, D6): item cancelado fica RISCADO, com quem, quando e por quê, e fora do
// total; item acrescentado mostra a hora. "Cancelar item" e "Acrescentar item" só quando o servidor deixa (`order.itemEdit`).
export function OrderItemsSection({ order, timeOf, reasonLabel, onCancelItem }: Props) {
  const note = itemEditNote(order);
  return (
    <section aria-labelledby="det-itens">
      <h3 id="det-itens">Itens</h3>
      <ul className="pedido-detalhe__items">
        {order.items.map((item) => {
          const canceled = canceledItemText(item, timeOf, reasonLabel);
          return (
            <li key={item.id} className={item.canceled ? "is-canceled" : undefined}>
              <span>
                {item.canceled && <span className="sr-only">Item cancelado: </span>}
                {item.quantity}× {item.productName}
              </span>
              <span>{formatCents(detailItemTotal(item))}</span>
              {Boolean(item.options?.length || item.additionals?.length) && (
                <span className="pedido-detalhe__item-note">
                  {[
                    ...(item.options ?? []).map((option) => `${option.groupName}: ${option.quantity > 1 ? `${option.quantity}× ` : ""}${option.name}`),
                    ...(item.additionals ?? []).map((entry) => entry.name),
                  ].join(" · ")}
                </span>
              )}
              {item.notes && <span className="pedido-detalhe__item-note">Obs.: {item.notes}</span>}
              {canceled && <span className="pedido-detalhe__item-status">{canceled}</span>}
              {!item.canceled && item.addedAt && <span className="pedido-detalhe__item-status">Acrescentado às {timeOf(item.addedAt)}</span>}
              {onCancelItem && canCancelItem(order, item) && (
                <button type="button" className="pedido-detalhe__item-cancel" onClick={() => onCancelItem(cancelItemTarget(order, item))}>
                  Cancelar item{" "}<span className="sr-only">{item.productName}</span>
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {note && <p className="pedido-detalhe__item-status">{note}</p>}
      {order.itemEdit?.canAdd && (
        <Link href={addItemsHref(order.id)} className="pedido-detalhe__action pedido-detalhe__add-item">
          Acrescentar item
        </Link>
      )}
    </section>
  );
}
