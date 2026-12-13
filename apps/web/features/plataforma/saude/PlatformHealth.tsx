"use client";

import "./health.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, StateMessage } from "@/shared/design/components";
import { usePlatform } from "../PlatformShell";
import { PlatformHeading } from "../PlatformUi";
import { FlowChart, LevelChip } from "./FlowChart";
import { orderFlowModel, requestPipeline } from "./flowModel";
import { healthApi, type HealthWindow, type PlatformHealth as Health } from "./healthApi";
import { AlertsPanel, EventsPanel, formatClock, formatShort, NodeDetail, RoutesTab, ServerTab, SummaryTiles, TrafficBars } from "./HealthPanels";

// SAÚDE DO SISTEMA (só a equipe ADMIN da plataforma): responde "está saudável? onde trava? o que fazer?".
// Atualiza sozinha a cada 15 s com a aba visível; na atualização a tela anterior fica (mais clara), sem piscar.
const REFRESH_MS = 15_000;
type Tab = "pedido" | "requisicao" | "servidor" | "rotas";
const TABS: { id: Tab; label: string }[] = [
  { id: "pedido", label: "Caminho do pedido" },
  { id: "requisicao", label: "Requisição" },
  { id: "servidor", label: "Servidor" },
  { id: "rotas", label: "Rotas" },
];
const WINDOW_LABEL: Record<HealthWindow, string> = { "15m": "Últimos 15 min", "1h": "Última hora", "24h": "Últimas 24 h" };
const OVERALL_TEXT = { ok: "Tudo funcionando", warn: "Há pontos de atenção", fail: "Há falhas agora", idle: "Sem dados ainda" } as const;

function useHealth(range: HealthWindow, enabled: boolean, auto: boolean) {
  const { request } = usePlatform();
  const [data, setData] = useState<Health | null>(null);
  const [error, setError] = useState<{ status: number; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const load = useCallback(async () => {
    const mine = ++seq.current;
    setBusy(true);
    const result = await request(() => healthApi.get(range));
    if (mine !== seq.current) return; // resposta velha (janela trocada no meio): descarta
    setBusy(false);
    if (result.ok) {
      setData(result.data);
      setError(null);
    } else setError({ status: result.status, message: result.error });
  }, [request, range]);
  useEffect(() => {
    if (enabled) void load();
  }, [enabled, load]);
  useEffect(() => {
    if (!enabled || !auto) return;
    const id = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") void load();
    }, REFRESH_MS);
    return () => clearInterval(id);
  }, [enabled, auto, load]);
  return { data, error, busy, reload: load };
}

export function PlatformHealth() {
  const { session } = usePlatform();
  const [range, setRange] = useState<HealthWindow>("1h");
  const [auto, setAuto] = useState(true);
  const [tab, setTab] = useState<Tab>("pedido");
  const [selected, setSelected] = useState<string | null>(null);
  const { data, error, busy, reload } = useHealth(range, session.role === "ADMIN", auto);

  const pipeline = useMemo(() => (data ? requestPipeline(data) : null), [data]);
  const orderFlow = useMemo(() => (data ? orderFlowModel(data.flow.stages, data.flow.edges) : null), [data]);
  const selectedNode = useMemo(() => data?.flow.stages.flatMap((s) => s.nodes).find((n) => n.id === selected) ?? null, [data, selected]);

  if (session.role !== "ADMIN" || error?.status === 403) {
    return <>
      <PlatformHeading title="Saúde do sistema" />
      <StateMessage tone="warning" title="Só administradores da plataforma veem a saúde do sistema." />
    </>;
  }

  return <>
    <PlatformHeading
      title="Saúde do sistema"
      description="Do cardápio ao pedido concluído: cada rota, cada etapa e o que fazer quando algo sai do normal."
    />
    <div className="hc-filters" role="group" aria-label="Filtros da saúde">
      <label className="platform-field">Janela<select value={range} onChange={(e) => setRange(e.target.value as HealthWindow)}>
        {(Object.keys(WINDOW_LABEL) as HealthWindow[]).map((w) => <option key={w} value={w}>{WINDOW_LABEL[w]}</option>)}
      </select></label>
      <label className="hc-check"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Atualizar sozinho (15 s)</label>
      <Button onClick={() => void reload()} busy={busy}>Atualizar agora</Button>
      {data && <span className="hc-updated" role="status">Atualizado às {formatClock(data.generatedAt)}</span>}
    </div>

    {!data && !error && <StateMessage busy title="Carregando a saúde do sistema…" />}
    {error && !data && <StateMessage tone="danger" title={error.message} action={<Button onClick={() => void reload()}>Tentar novamente</Button>} />}

    {data && <div className={`hc-root${busy ? " hc-root--busy" : ""}`}>
      {error && <p className="platform-message platform-message--error" role="alert">Não foi possível atualizar agora ({error.message}). Mostrando o último retrato.</p>}
      <div className={`hc-overall hc-overall--${data.overall}`}>
        <LevelChip level={data.overall}>{OVERALL_TEXT[data.overall]}</LevelChip>
        <span>
          {data.alerts.length ? `${data.alerts.length} ${data.alerts.length === 1 ? "alerta" : "alertas"} ao lado.` : "Nenhum alerta."}
          {" "}Tráfego contado desde {formatShort(data.metrics.since)} (a contagem recomeça quando a API reinicia; pedidos e lojas vêm do banco).
        </span>
      </div>
      <SummaryTiles health={data} />

      <div className="hc-layout">
        <div className="hc-main">
          <div className="hc-tabs" role="tablist" aria-label="Visões da saúde">
            {TABS.map((t) => <button key={t.id} type="button" role="tab" id={`hc-tab-${t.id}`} aria-controls={`hc-panel-${t.id}`} aria-selected={tab === t.id}
              className="hc-tab" onClick={() => setTab(t.id)}>{t.label}</button>)}
          </div>
          <div role="tabpanel" id={`hc-panel-${tab}`} aria-labelledby={`hc-tab-${tab}`} className="hc-panel">
            {tab === "pedido" && orderFlow && <>
              <p className="hc-note">Cada caixa é um passo do pedido com as rotas reais que o atendem. Clique para ver rota por rota.</p>
              <FlowChart model={orderFlow} label="Fluxograma do caminho do pedido" selected={selected} onSelect={(id) => setSelected((cur) => (cur === id ? null : id))} />
              {selectedNode && <NodeDetail node={selectedNode} />}
            </>}
            {tab === "requisicao" && pipeline && <>
              <FlowChart model={pipeline} label="Fluxograma do caminho de uma requisição" />
              <p className="hc-note">Números = requisições na janela. O caminho é deduzido pelo código HTTP final (um 401 conta como “autenticação”, onde quer que tenha acontecido).</p>
              <TrafficBars rows={data.metrics.perMinute} />
            </>}
            {tab === "servidor" && <ServerTab health={data} />}
            {tab === "rotas" && <RoutesTab routes={data.metrics.routes} />}
          </div>
        </div>
        <aside className="hc-aside">
          <AlertsPanel alerts={data.alerts} />
          <EventsPanel events={data.metrics.events} />
        </aside>
      </div>
    </div>}
  </>;
}
