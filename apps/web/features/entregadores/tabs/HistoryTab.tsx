"use client";

import { useEffect, useState } from "react";
import { EVENT_LABEL, type DelivererEvent, type DelivererProfile } from "@/core/domain/deliveries";
import { usePanelServices } from "@/core/services/PanelServices";
import { Button, StateMessage } from "@/shared/design/components";
import { activeStoreTimezone, formatInStoreTimezone } from "@/shared/format/storeTime";

const when = (iso: string) => formatInStoreTimezone(iso, activeStoreTimezone(), { dateStyle: "short", timeStyle: "short" });

function detail(e: DelivererEvent): string {
  const d = e.data ?? {};
  const parts: string[] = [];
  if (typeof d.code === "string") parts.push(`pedido #${d.code}`);
  if (typeof d.issue === "string") parts.push(`"${d.issue}"`);
  if (typeof d.reason === "string") parts.push(d.reason);
  return parts.join(" · ");
}

// Linha do tempo do que aconteceu com cada entregador (atribuições, ocorrências, turnos, pagamentos). Só leitura: o registro não se edita.
export function HistoryTab({ deliverers, version }: { deliverers: DelivererProfile[]; version: number }) {
  const { deliverers: gateway } = usePanelServices();
  const [who, setWho] = useState("");
  const [events, setEvents] = useState<DelivererEvent[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let alive = true;
    setEvents(null);
    void gateway.events({ delivererId: who || undefined }).then((r) => {
      if (!alive) return;
      if (!r.ok) return setError(r.error);
      setError(null);
      setEvents(r.data.events);
      setCursor(r.data.nextCursor);
    });
    return () => { alive = false; };
  }, [gateway, who, version]);

  async function more() {
    if (!cursor) return;
    setLoading(true);
    const r = await gateway.events({ delivererId: who || undefined, cursor });
    setLoading(false);
    if (!r.ok) return setError(r.error);
    setEvents((prev) => [...(prev ?? []), ...r.data.events]);
    setCursor(r.data.nextCursor);
  }

  return <>
    <div className="entregadores__toolbar">
      <label className="entregadores__search">Entregador<select value={who} onChange={(e) => setWho(e.target.value)}>
        <option value="">Todos</option>
        {deliverers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
      </select></label>
    </div>
    {error && <StateMessage tone="danger" title="Histórico indisponível">{error}</StateMessage>}
    {!events && !error && <StateMessage title="Carregando histórico" busy />}
    {events?.length === 0 && <StateMessage title="Nada registrado ainda" />}
    {!!events?.length && <ol className="entregadores__timeline">
      {events.map((e) => <li key={e.id}>
        <time dateTime={e.createdAt}>{when(e.createdAt)}</time>
        <p><strong>{e.delivererName ?? "Entregador"}</strong> {EVENT_LABEL[e.type] ?? e.type.toLowerCase()}{detail(e) ? ` · ${detail(e)}` : ""}</p>
        {e.userEmail && <small className="entregadores__muted">por {e.userEmail}</small>}
      </li>)}
    </ol>}
    {cursor && <Button busy={loading} onClick={() => void more()}>Carregar mais</Button>}
  </>;
}
