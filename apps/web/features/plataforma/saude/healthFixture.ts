import type { FlowNode, Outcomes, PlatformHealth } from "./healthApi";

// Retrato de exemplo para os testes da tela de saúde (formato de GET /api/platform/health).
export const outcomes = (o: Partial<Outcomes> = {}): Outcomes => ({
  ok: 0, redirect: 0, not_found_route: 0, rate_limited: 0, auth_failed: 0, forbidden: 0, rejected: 0, server_error: 0, aborted: 0, ...o,
});

const node = (id: string, label: string, extra: Partial<FlowNode> = {}): FlowNode => ({
  id, label, detail: `detalhe de ${label}`, actor: "loja", level: "ok", reason: null, count: 10, serverErrors: 0, rejected: 0, p95Ms: 40,
  business: null, routes: [{ route: `GET /x/${id}`, count: 10, serverErrors: 0, rejected: 0, p95Ms: 40, registered: true }], jobs: [], realtime: null, ...extra,
});

export function healthFixture(over: Partial<PlatformHealth> = {}): PlatformHealth {
  return {
    generatedAt: "2026-12-12T15:00:00.000Z",
    window: "1h",
    overall: "warn",
    metrics: {
      since: "2026-12-12T14:00:00.000Z",
      bootedAt: "2026-12-12T10:00:00.000Z",
      totals: { count: 1000, outcomes: outcomes({ ok: 900, not_found_route: 30, rate_limited: 2, auth_failed: 20, forbidden: 8, rejected: 30, server_error: 6, aborted: 4 }), p95Ms: 120 },
      routes: [
        { route: "POST /stores/:slug/orders", count: 50, outcomes: outcomes({ ok: 45, rejected: 3, server_error: 2 }), errorRate: 0.04, p50Ms: 50, p95Ms: 250, avgMs: 70, lastErrorAt: "2026-12-12T14:55:00.000Z", lastStatus: 201 },
        { route: "GET /api/orders", count: 400, outcomes: outcomes({ ok: 400 }), errorRate: 0, p50Ms: 10, p95Ms: 25, avgMs: 12, lastErrorAt: null, lastStatus: 200 },
      ],
      perMinute: [
        { at: "2026-12-12T14:58:00.000Z", count: 20, serverErrors: 0 },
        { at: "2026-12-12T14:59:00.000Z", count: 31, serverErrors: 1 },
      ],
      events: [{ at: "2026-12-12T14:55:00.000Z", kind: "server_error", route: "POST /stores/:slug/orders", status: 500, ms: 80, requestId: "Abc123xyz" }],
    },
    flow: {
      stages: [
        { id: "monta", title: "1. Cliente monta", level: "ok", nodes: [node("menu", "Abre o cardápio", { actor: "cliente" })] },
        { id: "chega", title: "2. Pedido chega", level: "warn", nodes: [node("createStorefront", "Pedido da loja online", { level: "warn", reason: "2 erro(s) 5xx", serverErrors: 2, business: { key: "created_storefront", value: 12 } })] },
        { id: "painel", title: "4. Painel recebe", level: "idle", nodes: [node("panelLive", "Painel ao vivo", { routes: [], count: 0, p95Ms: null, level: "idle", realtime: { sockets: 0, stores: 0 } })] },
      ],
      edges: [{ from: "menu", to: "createStorefront", kind: "main" }, { from: "createStorefront", to: "panelLive", kind: "alt", label: "na entrega" }],
    },
    business: {
      created_storefront: 12, created_table: 3, created_panel: 5, created_ifood: 0, awaiting_payment: 1, paid: 8, pending_acceptance: 2,
      print_pending: 0, print_failed: 0, concluded: 15, canceled: 1, refund_stuck: 0,
      storesAccepting: 4, storesWithPrinterOnline: 2, waitingStores: [{ name: "Ramen", slug: "ramen", count: 2 }], measuredAt: "2026-12-12T15:00:00.000Z",
    },
    server: {
      process: { uptimeSeconds: 7200, version: "abc1234", node: "v20.11.0", memory: { rssMb: 180, heapUsedMb: 90, heapLimitMb: 2048, heapPercent: 4.4 }, eventLoop: { p50Ms: 10, p99Ms: 22, maxMs: 40, measuredAt: "2026-12-12T14:59:00.000Z" }, cpuPercent: 3.2 },
      database: { ok: true, latencyMs: 3 },
      realtime: { panelSockets: 3, deviceSockets: 2, storesWithPanel: 2, storesWithDevice: 2, publishedByType: { "order.created": 20 } },
      jobs: { enabled: true, list: [{ name: "payment.expire", everyMs: 30_000, lastRunAt: "2026-12-12T14:59:50.000Z", lastStatus: "ok", lastDurationMs: 4, consecutiveFailures: 0, running: false, level: "ok" }] },
    },
    alerts: [
      { id: "server-errors", level: "warn", title: "6 erro(s) do servidor (5xx)", detail: "Mais afetadas: POST /stores/:slug/orders (2).", action: "Copie o código do evento e procure nos logs da API." },
      { id: "waiting-acceptance", level: "warn", title: "2 pedido(s) esperando aceite há mais de 10 min", detail: "Lojas: Ramen (2).", action: "Avise a loja: o painel pode estar fechado ou sem som." },
    ],
    thresholds: { serverErrorFailRate: 0.05, slowP95Ms: 2000, minCountForRate: 20, dbSlowMs: 250, eventLoopWarnMs: 200, eventLoopFailMs: 1000, heapWarnPercent: 85, heapFailPercent: 95 },
    ...over,
  };
}
