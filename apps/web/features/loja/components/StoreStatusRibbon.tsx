import { useEffect, useRef, useState } from "react";
import type { StoreInfo } from "@/core/domain/storefront";
import { formatInStoreTimezone, storeDateInput } from "@/shared/format/storeTime";
import { STORE_CLOSED_MESSAGE } from "../checkoutForm";
import { isStoreAcceptingOrders } from "../storeInfo";

type Props = { store: StoreInfo; tableLabel?: string; qrDisabled: boolean; preview: boolean; onHeightChange?: (height: number) => void };

function nextOpeningLabel(at: number, now: number, timezone?: string) {
  const date = new Date(at);
  const next = storeDateInput(date, timezone);
  const today = storeDateInput(new Date(now), timezone);
  const tomorrow = new Date(today + "T00:00:00Z");
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const day = next === today ? "hoje" : next === tomorrow.toISOString().slice(0, 10) ? "amanhã"
    : formatInStoreTimezone(date, timezone, { weekday: "long", day: "numeric", month: "short" });
  const hour = formatInStoreTimezone(date, timezone, { hour: "2-digit", minute: "2-digit" });
  return day + " às " + hour;
}

function storeMessages({ store, qrDisabled, tableLabel }: Pick<Props, "store" | "qrDisabled" | "tableLabel">, now: number | null) {
  if (qrDisabled) return ["Pedidos com o atendente", "Chame o atendente para fazer seu pedido", "Cardápio da mesa para consulta"];
  if (!store.acceptingOrders) return ["Fechado agora", STORE_CLOSED_MESSAGE, "Cardápio disponível para consulta"];

  const hours = store.hours;
  const open = isStoreAcceptingOrders(store) && (!hours || hours.status === "ABERTO");
  if (!open) {
    const paused = hours?.status === "PAUSADO";
    const next = Date.parse(hours?.nextOpenAt ?? "");
    const messages = [paused ? "Pedidos pausados" : "Fechado agora"];
    if (paused && String(hours?.reason) === "BUSY") messages.push("Estamos com muitos pedidos agora");
    if (now !== null && next > now) {
      const when = nextOpeningLabel(next, now, store.timezone);
      messages.push(paused ? `Voltamos ${when}` : `Abrimos ${when}`);
      if (next - now <= 30 * 60_000) messages.push("Voltamos em breve");
    } else {
      messages.push(paused ? "Recebimento de pedidos em pausa" : "Pedidos indisponíveis no momento");
    }
    messages.push("Cardápio disponível para consulta");
    return messages;
  }

  const messages = [hours?.status === "ABERTO" ? "Estamos abertos" : "Estamos abertos para pedidos", "Recebendo pedidos"];
  const closing = Date.parse(hours?.closesAt ?? "");
  if (now !== null && closing > now) {
    messages.push("Aberto até " + formatInStoreTimezone(closing, store.timezone, { hour: "2-digit", minute: "2-digit" }));
  }
  if (tableLabel) {
    messages.push("Pedidos pelo cardápio da mesa");
  } else {
    if (store.deliveryEnabled) messages.push("Pedidos para entrega");
    if (store.pickupEnabled) messages.push("Retirada disponível");
    if (store.scheduling === true) messages.push("Agendamento disponível no pedido");
  }
  return messages;
}

export function StoreStatusRibbon(props: Props) {
  const { store, preview, onHeightChange } = props;
  const ribbon = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const element = ribbon.current;
    const page = element?.closest<HTMLElement>(".loja__page, .mesa-cardapio__main");
    if (preview || !element || !page) return;
    const measure = () => {
      const height = Math.ceil(element.getBoundingClientRect().height);
      if (!height) return;
      page.style.setProperty("--loja-ribbon-height", height + "px");
      onHeightChange?.(height);
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(element);
    if (!observer) window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      if (!observer) window.removeEventListener("resize", measure);
      page.style.removeProperty("--loja-ribbon-height");
    };
  }, [preview, onHeightChange]);
  const hasTimedStatus = Boolean(store.hours?.nextOpenAt || store.hours?.closesAt);
  useEffect(() => {
    if (!hasTimedStatus) return;
    // A primeira pintura é idêntica no servidor e no navegador. Só a cópia relativa usa o relógio.
    const refresh = () => { if (!document.hidden) setNow(Date.now()); };
    refresh();
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [hasTimedStatus]);
  const messages = storeMessages(props, now);
  const closed = props.qrDisabled || !isStoreAcceptingOrders(store) || (store.hours && store.hours.status !== "ABERTO");
  // Cada metade preenche toda a largura do cardápio, mesmo quando há apenas duas frases curtas.
  const characters = messages.reduce((sum, message) => sum + message.length, 0);
  const copiesPerGroup = Math.max(1, Math.ceil(170 / characters));
  const reading = messages.filter((message) => message !== "Recebendo pedidos").join(" · ");
  return (
    <div className={preview ? undefined : "store-ribbon-slot"}>
      <div ref={ribbon} className="store-ribbon" data-closed={closed || undefined}>
        <p className="store-ribbon__reading" role="status" aria-label="Disponibilidade da loja">{reading}</p>
        <div className="store-ribbon__window" aria-hidden="true">
          <div className="store-ribbon__track">{[0, 1].map((copy) =>
            <div className="store-ribbon__group" key={copy}>{Array.from({ length: copiesPerGroup }, (_, sequence) =>
              messages.map((message) => <span key={sequence + message}>{message}</span>)
            )}</div>
          )}</div>
        </div>
      </div>
    </div>
  );
}
