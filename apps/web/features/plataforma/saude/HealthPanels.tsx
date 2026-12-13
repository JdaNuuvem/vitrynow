"use client";

import { useMemo, useState } from "react";
import { DataTable } from "@/shared/design/components";
import { Icon } from "@/shared/icons/Icon";
import { DEFAULT_STORE_TIMEZONE } from "@/shared/format/storeTime";
import { LevelChip } from "./FlowChart";
import { BUSINESS_LABEL, formatCount, formatMs, LEVEL_LABEL } from "./flowModel";
import type { FlowNode, HealthAlert, HealthLevel, MetricsEvent, PlatformHealth, RouteSummary } from "./healthApi";

// Back-office: várias lojas, sem "loja aberta" — horário no fuso padrão da operação (o mesmo de PlatformUi).
const clock = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: DEFAULT_STORE_TIMEZONE });
const shortDate = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: DEFAULT_STORE_TIMEZONE });
export const formatClock = (iso: string) => clock.format(new Date(iso));
export const formatShort = (iso: string | null) => (iso ? shortDate.format(new Date(iso)) : "—");

export function formatUptime(seconds: number): string {
  const d = Math.floor(seconds / 86_400);
  const h = Math.floor((seconds % 86_400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d} d ${h} h`;
  if (h > 0) return `${h} h ${m} min`;
  return `${m} min`;
}

export function Tile({ label, value, hint, level }: { label: string; value: string; hint?: string; level?: HealthLevel | "note" }) {
  return <div className="hc-tile">
    <span className="hc-tile__label">{label}</span>
    <strong className="hc-tile__value">{value}</strong>
    {level && <LevelChip level={level} />}
    {hint && <span className="hc-tile__hint">{hint}</span>}
  </div>;
}

export function SummaryTiles({ health }: { health: PlatformHealth }) {
  const { totals, perMinute } = health.metrics;
  const b = health.business;
  const created = (["created_storefront", "created_table", "created_panel", "created_ifood"] as const).reduce((sum, key) => sum + (b[key] ?? 0), 0);
  const errors = totals.outcomes.server_error;
  const errorLevel: HealthLevel = errors === 0 ? (totals.count ? "ok" : "idle") : errors / Math.max(totals.count, 1) >= 0.05 && totals.count >= 20 ? "fail" : "warn";
  const minutes = perMinute.length;
  return <div className="hc-tiles" role="list" aria-label="Resumo">
    <div role="listitem"><Tile label="Requisições" value={formatCount(totals.count)} hint={minutes ? `≈ ${formatCount(Math.round(totals.count / Math.max(minutes, 1)))} por minuto com tráfego` : "na janela"} /></div>
    <div role="listitem"><Tile label="Erros do servidor (5xx)" value={formatCount(errors)} level={errorLevel} hint={totals.count ? `${((errors / totals.count) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}% das requisições` : undefined} /></div>
    <div role="listitem"><Tile label="Tempo de resposta (p95)" value={formatMs(totals.p95Ms)} hint="95% responderam em até" /></div>
    <div role="listitem"><Tile label="Pedidos criados" value={formatCount(created)} hint={`${formatCount(b.concluded ?? 0)} concluídos · ${formatCount(b.canceled ?? 0)} cancelados`} /></div>
    <div role="listitem"><Tile label="Lojas aceitando pedidos" value={formatCount(b.storesAccepting)} hint={`${formatCount(b.storesWithPrinterOnline)} com impressora on-line`} /></div>
    <div role="listitem"><Tile label="Painéis conectados" value={formatCount(health.server.realtime.panelSockets)} hint={`${formatCount(health.server.realtime.storesWithPanel)} lojas com o painel aberto`} /></div>
  </div>;
}

/** Requisições por minuto: uma série (barra), e o minuto com 5xx ganha a marca de erro (cor de situação + legenda). */
export function TrafficBars({ rows }: { rows: PlatformHealth["metrics"]["perMinute"] }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!rows.length) return <p className="platform-muted">Sem tráfego registrado nesta janela (o gráfico por minuto existe nas janelas de 15 min e 1 h).</p>;
  const max = Math.max(...rows.map((r) => r.count), 1);
  const H = 96;
  const bar = Math.max(4, Math.min(16, Math.floor(640 / rows.length) - 2));
  const width = rows.length * (bar + 2);
  const hovered = hover === null ? null : rows[hover];
  return <figure className="hc-traffic">
    <figcaption><strong>Requisições por minuto</strong><span className="hc-legend"><span className="hc-legend__bar" /> requisições <span className="hc-legend__err" /> minuto com erro 5xx</span></figcaption>
    <div className="hc-traffic__plot">
      <svg width={width} height={H + 10} role="img" aria-label={`Requisições por minuto, máximo ${formatCount(max)}`}>
        <line x1={0} x2={width} y1={H} y2={H} className="hc-traffic__axis" />
        {rows.map((row, i) => {
          const h = Math.max(row.count ? 2 : 0, Math.round((row.count / max) * (H - 12)));
          return <g key={row.at} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            <rect x={i * (bar + 2) - 1} y={0} width={bar + 2} height={H + 10} className="hc-traffic__hit" />
            <rect x={i * (bar + 2)} y={H - h} width={bar} height={h} rx={Math.min(4, bar / 2)} className="hc-traffic__bar" />
            {row.serverErrors > 0 && <circle cx={i * (bar + 2) + bar / 2} cy={H - h - 6} r={3.5} className="hc-traffic__err" />}
          </g>;
        })}
      </svg>
      {hovered && <div className="hc-traffic__tip" role="status">{formatClock(hovered.at)} · {formatCount(hovered.count)} requisições{hovered.serverErrors ? ` · ${hovered.serverErrors} erro(s) 5xx` : ""}</div>}
    </div>
  </figure>;
}

const ALERT_LEVEL: Record<HealthAlert["level"], "fail" | "warn" | "note"> = { fail: "fail", warn: "warn", info: "note" };

export function AlertsPanel({ alerts }: { alerts: HealthAlert[] }) {
  return <section className="platform-panel hc-side" aria-label="Alertas e recomendações">
    <h2>Alertas e recomendações</h2>
    {alerts.length === 0
      ? <p className="hc-allgood"><Icon name="check" size={18} /> Nenhum alerta. Tudo dentro dos limites.</p>
      : <ul className="hc-alerts">{alerts.map((alert) => <li key={alert.id} className={`hc-alert hc-alert--${alert.level}`}>
          <LevelChip level={ALERT_LEVEL[alert.level]}>{alert.level === "fail" ? "Falha" : alert.level === "warn" ? "Atenção" : "Aviso"}</LevelChip>
          <strong>{alert.title}</strong>
          {alert.detail && <p>{alert.detail}</p>}
          <p className="hc-alert__action"><b>O que fazer:</b> {alert.action}</p>
        </li>)}</ul>}
  </section>;
}

const EVENT_LABEL: Record<MetricsEvent["kind"], string> = { server_error: "Erro do servidor", rate_limited: "Barrado por excesso", aborted: "Conexão abortada", slow: "Resposta lenta" };
const EVENT_LEVEL: Record<MetricsEvent["kind"], "fail" | "warn" | "note"> = { server_error: "fail", rate_limited: "warn", aborted: "note", slow: "warn" };

export function EventsPanel({ events }: { events: MetricsEvent[] }) {
  return <section className="platform-panel hc-side" aria-label="Eventos recentes">
    <h2>Eventos recentes</h2>
    {events.length === 0 ? <p className="platform-muted">Nenhum erro, bloqueio ou lentidão na janela.</p>
      : <ol className="hc-events">{events.map((event, i) => <li key={`${event.at}-${i}`}>
          <LevelChip level={EVENT_LEVEL[event.kind]}>{EVENT_LABEL[event.kind]}</LevelChip>
          <code>{event.route}</code>
          <span className="hc-events__meta">{formatClock(event.at)} · {event.kind === "aborted" ? "cliente saiu" : `HTTP ${event.status}`}{event.ms ? ` · ${formatMs(event.ms)}` : ""}</span>
          {event.requestId && <span className="hc-events__meta">código para o log: <code>{event.requestId}</code></span>}
        </li>)}</ol>}
  </section>;
}

export function NodeDetail({ node }: { node: FlowNode }) {
  return <section className="platform-panel hc-detail" aria-label={`Detalhe: ${node.label}`}>
    <header className="hc-detail__head">
      <div><h2>{node.label}</h2><p className="platform-muted">{node.detail}</p></div>
      <LevelChip level={node.level} />
    </header>
    {node.reason && <p className="hc-detail__reason"><Icon name="alert" size={16} /> {node.reason}</p>}
    {node.business && <p><strong>{formatCount(node.business.value)}</strong> {BUSINESS_LABEL[node.business.key] ?? node.business.key}</p>}
    {node.realtime && <p><strong>{formatCount(node.realtime.sockets)}</strong> conexões abertas em <strong>{formatCount(node.realtime.stores)}</strong> lojas</p>}
    {node.routes.length > 0 && <DataTable label={`Rotas de ${node.label}`} headers={["Rota", "Chamadas", "Recusadas", "5xx", "p95"]}>
      {node.routes.map((r) => <tr key={r.route}>
        <th scope="row"><code>{r.route}</code>{!r.registered && <small className="hc-bad">não existe na API</small>}</th>
        <td className="hc-num">{formatCount(r.count)}</td>
        <td className="hc-num">{formatCount(r.rejected)}</td>
        <td className="hc-num">{r.serverErrors ? <LevelChip level="fail">{formatCount(r.serverErrors)}</LevelChip> : "0"}</td>
        <td className="hc-num">{formatMs(r.p95Ms)}</td>
      </tr>)}
    </DataTable>}
    {node.jobs.length > 0 && <JobsTable label={`Trabalhos de ${node.label}`} jobs={node.jobs} />}
  </section>;
}

export function JobsTable({ label, jobs }: { label: string; jobs: PlatformHealth["server"]["jobs"]["list"] }) {
  return <DataTable label={label} headers={["Trabalho", "Situação", "A cada", "Última vez", "Duração", "Falhas seguidas"]}>
    {jobs.map((job) => <tr key={job.name}>
      <th scope="row"><code>{job.name}</code>{job.running && <small>rodando agora</small>}</th>
      <td><LevelChip level={job.level} /></td>
      <td className="hc-num">{job.everyMs >= 60_000 ? `${Math.round(job.everyMs / 60_000)} min` : `${Math.round(job.everyMs / 1000)} s`}</td>
      <td>{formatShort(job.lastRunAt)}</td>
      <td className="hc-num">{formatMs(job.lastDurationMs)}</td>
      <td className="hc-num">{formatCount(job.consecutiveFailures)}</td>
    </tr>)}
  </DataTable>;
}

export function ServerTab({ health }: { health: PlatformHealth }) {
  const { process: proc, database, realtime, jobs } = health.server;
  const t = health.thresholds;
  const heapLevel: HealthLevel = proc.memory.heapPercent >= (t.heapFailPercent ?? 95) ? "fail" : proc.memory.heapPercent >= (t.heapWarnPercent ?? 85) ? "warn" : "ok";
  const loop = proc.eventLoop.p99Ms;
  const loopLevel: HealthLevel = loop === null ? "idle" : loop > (t.eventLoopFailMs ?? 1000) ? "fail" : loop > (t.eventLoopWarnMs ?? 200) ? "warn" : "ok";
  const dbLevel: HealthLevel = !database.ok ? "fail" : (database.latencyMs ?? 0) > (t.dbSlowMs ?? 250) ? "warn" : "ok";
  const published = Object.entries(realtime.publishedByType).sort((a, b) => b[1] - a[1]);
  return <div className="hc-server">
    <div className="hc-tiles" role="list" aria-label="Processo da API">
      <div role="listitem"><Tile label="API no ar há" value={formatUptime(proc.uptimeSeconds)} hint={`versão ${proc.version ?? "local"} · Node ${proc.node}`} /></div>
      <div role="listitem"><Tile label="Banco de dados" value={database.ok ? formatMs(database.latencyMs) : "fora do ar"} level={dbLevel} hint="tempo do SELECT 1" /></div>
      <div role="listitem"><Tile label="Memória da API" value={`${proc.memory.heapPercent.toLocaleString("pt-BR")}%`} level={heapLevel} hint={`${formatCount(proc.memory.heapUsedMb)} de ${formatCount(proc.memory.heapLimitMb)} MB · RSS ${formatCount(proc.memory.rssMb)} MB`} /></div>
      <div role="listitem"><Tile label="Atraso do event loop (p99)" value={formatMs(loop)} level={loopLevel} hint={proc.eventLoop.measuredAt ? `último minuto, até ${formatClock(proc.eventLoop.measuredAt)}` : "mede depois do 1º minuto no ar"} /></div>
      <div role="listitem"><Tile label="CPU da API" value={proc.cpuPercent === null ? "—" : `${proc.cpuPercent.toLocaleString("pt-BR")}%`} hint="de um núcleo, último minuto" /></div>
      <div role="listitem"><Tile label="Tempo real" value={`${formatCount(realtime.panelSockets)} painéis`} hint={`${formatCount(realtime.deviceSockets)} impressoras conectadas (${formatCount(realtime.storesWithDevice)} lojas)`} /></div>
    </div>
    <section className="platform-panel" aria-label="Trabalhos automáticos">
      <h2>Trabalhos automáticos {jobs.enabled ? "" : "(desligados neste servidor)"}</h2>
      {jobs.list.length ? <JobsTable label="Trabalhos automáticos da API" jobs={jobs.list} /> : <p className="platform-muted">Nenhum trabalho registrado.</p>}
    </section>
    <section className="platform-panel" aria-label="Eventos em tempo real publicados">
      <h2>Eventos em tempo real enviados desde o boot</h2>
      {published.length ? <DataTable label="Eventos publicados por tipo" headers={["Tipo", "Enviados"]}>
        {published.map(([type, count]) => <tr key={type}><th scope="row"><code>{type}</code></th><td className="hc-num">{formatCount(count)}</td></tr>)}
      </DataTable> : <p className="platform-muted">Nenhum evento publicado ainda.</p>}
    </section>
  </div>;
}

type SortKey = "count" | "errors" | "p95" | "rejected";
const SORTS: Record<SortKey, (a: RouteSummary, b: RouteSummary) => number> = {
  count: (a, b) => b.count - a.count,
  errors: (a, b) => b.outcomes.server_error - a.outcomes.server_error || b.count - a.count,
  p95: (a, b) => (b.p95Ms ?? -1) - (a.p95Ms ?? -1),
  rejected: (a, b) => b.outcomes.rejected - a.outcomes.rejected || b.count - a.count,
};

export function RoutesTab({ routes }: { routes: RouteSummary[] }) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("count");
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return routes.filter((r) => !q || r.route.toLowerCase().includes(q)).sort(SORTS[sort]);
  }, [routes, query, sort]);
  return <section className="platform-panel" aria-label="Todas as rotas">
    <div className="hc-routes__filter">
      <label className="platform-field">Filtrar rota<input type="search" value={query} placeholder="ex.: /orders" maxLength={80} onChange={(e) => setQuery(e.target.value)} /></label>
      <label className="platform-field">Ordenar por<select value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
        <option value="count">Mais chamadas</option><option value="errors">Mais erros 5xx</option><option value="p95">Mais lentas</option><option value="rejected">Mais recusas</option>
      </select></label>
    </div>
    <p className="platform-results" role="status">{rows.length} {rows.length === 1 ? "rota" : "rotas"} com tráfego na janela</p>
    <DataTable label="Rotas com tráfego" headers={["Rota", "Chamadas", "OK", "Recusadas", "Login/negado/excesso", "5xx", "p95", "Último 5xx"]}>
      {rows.map((r) => {
        const blocked = r.outcomes.auth_failed + r.outcomes.forbidden + r.outcomes.rate_limited;
        return <tr key={r.route}>
          <th scope="row"><code>{r.route}</code></th>
          <td className="hc-num">{formatCount(r.count)}</td>
          <td className="hc-num">{formatCount(r.outcomes.ok + r.outcomes.redirect)}</td>
          <td className="hc-num">{formatCount(r.outcomes.rejected + r.outcomes.not_found_route)}</td>
          <td className="hc-num">{formatCount(blocked)}</td>
          <td className="hc-num">{r.outcomes.server_error ? <LevelChip level="fail">{formatCount(r.outcomes.server_error)}</LevelChip> : "0"}</td>
          <td className="hc-num">{formatMs(r.p95Ms)}</td>
          <td>{formatShort(r.lastErrorAt)}</td>
        </tr>;
      })}
    </DataTable>
  </section>;
}

export { LEVEL_LABEL };
