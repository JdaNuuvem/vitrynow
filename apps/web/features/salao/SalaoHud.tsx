"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { TABLE_KITCHEN_LABEL, type ServiceTimeSummary } from "@meucardapio/shared-types";
import { operationRequest } from "@/features/operacao/storeOperations";
import type { SalaoTable } from "./types";

// SALÃO 3D — painel de gestão sobre a cena (canto de cima). Só dado real:
//  - ocupação e pessoas: das mesas (GET /api/tables; pessoas = as informadas na mesa);
//  - na cozinha / prontos: pedidos das contas abertas em cada etapa (campo `kitchen` da mesma rota);
//  - preparo e serviço médios de HOJE: GET /api/tables/service-time (aceito→pronto; pedido→entregue, pedidos de mesa).
// Atualiza junto com as mesas (tempo real), no máximo a cada 20 s para o tempo médio.

const REFRESH_MS = 20_000;

export function durationLabel(seconds: number | null): string {
  if (seconds === null) return "—";
  if (seconds < 60) return "< 1 min";
  const min = Math.round(seconds / 60);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

export function hudNumbers(tables: readonly SalaoTable[]) {
  const active = tables.filter((t) => t.active && t.status !== "INACTIVE");
  const busy = active.filter((t) => t.status === "OCCUPIED" || t.status === "WAITING" || t.status === "CALL_WAITER" || t.status === "ASK_BILL");
  let cooking = 0;
  let ready = 0;
  for (const t of tables) {
    cooking += (t.kitchen?.CONFIRMADO ?? 0) + (t.kitchen?.EM_PREPARO ?? 0);
    ready += t.kitchen?.PRONTO ?? 0;
  }
  return {
    busy: busy.length,
    total: active.length,
    occupancy: active.length ? Math.round((busy.length / active.length) * 100) : 0,
    people: busy.reduce((sum, t) => sum + (t.guests ?? 0), 0),
    cooking,
    ready,
    alerts: active.filter((t) => t.status === "CALL_WAITER" || t.status === "ASK_BILL").length,
  };
}

function useServiceTime(trigger: unknown) {
  const [data, setData] = useState<ServiceTimeSummary | null>(null);
  const last = useRef(0);
  const pending = useRef<number | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (pending.current !== null) window.clearTimeout(pending.current);
    };
  }, []);
  useEffect(() => {
    const load = async () => {
      last.current = Date.now();
      const r = await operationRequest<ServiceTimeSummary>("/api/tables/service-time");
      if (mounted.current && r.ok) setData(r.data);
    };
    // as mesas mudam a cada evento: o tempo médio recarrega no máximo a cada 20 s (um pedido agendado por vez)
    const wait = REFRESH_MS - (Date.now() - last.current);
    if (wait <= 0) void load();
    else if (pending.current === null) pending.current = window.setTimeout(() => { pending.current = null; void load(); }, wait);
  }, [trigger]);
  return data;
}

const Item = ({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "ok" | "warn" }) => (
  <div className="salao-hud__item" data-tone={tone} title={hint}>
    <span className="salao-hud__label">{label}</span>
    <strong className="salao-hud__value">{value}</strong>
  </div>
);

export function SalaoHud({ tables }: { tables: readonly SalaoTable[] }) {
  const n = useMemo(() => hudNumbers(tables), [tables]);
  const time = useServiceTime(tables);
  return (
    <section className="salao-hud" aria-label="Indicadores do salão agora">
      {/* o que pede ação vem primeiro (no celular o painel rola de lado) */}
      {n.alerts ? <Item label="Chamando" value={String(n.alerts)} hint="Mesas que chamaram o garçom ou pediram a conta" tone="warn" /> : null}
      <Item label="Ocupação" value={`${n.busy}/${n.total} · ${n.occupancy}%`} hint="Mesas com gente ou conta aberta, das mesas ativas" />
      <Item label="Pessoas" value={String(n.people)} hint="Pessoas informadas nas mesas ocupadas" />
      <Item label={TABLE_KITCHEN_LABEL.CONFIRMADO} value={String(n.cooking)} hint="Pedidos das contas abertas na cozinha ou em preparo" />
      <Item label="Prontos" value={String(n.ready)} hint={`${TABLE_KITCHEN_LABEL.PRONTO}: pedidos prontos ainda não entregues`} tone={n.ready ? "ok" : undefined} />
      <Item label="Preparo médio" value={durationLabel(time?.prepAvgSeconds ?? null)} hint={time ? `Hoje: do aceite até ficar pronto (${time.prepCount} pedidos de mesa)` : "Hoje: do aceite até ficar pronto"} />
      <Item label="Serviço médio" value={durationLabel(time?.serveAvgSeconds ?? null)} hint={time ? `Hoje: do pedido até a entrega na mesa (${time.serveCount} pedidos)` : "Hoje: do pedido até a entrega na mesa"} />
    </section>
  );
}
