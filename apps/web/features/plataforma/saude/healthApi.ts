import { FetchHttpClient } from "@/core/http/FetchHttpClient";

// Contrato de GET /api/platform/health (apps/api/src/lib/health/platformHealth.ts). Só a equipe ADMIN da plataforma.
export type HealthLevel = "ok" | "warn" | "fail" | "idle";
export type HealthWindow = "15m" | "1h" | "24h";
export type Outcome = "ok" | "redirect" | "not_found_route" | "rate_limited" | "auth_failed" | "forbidden" | "rejected" | "server_error" | "aborted";
export type Outcomes = Record<Outcome, number>;

export type RouteSummary = {
  route: string;
  count: number;
  outcomes: Outcomes;
  errorRate: number;
  p50Ms: number | null;
  p95Ms: number | null;
  avgMs: number | null;
  lastErrorAt: string | null;
  lastStatus: number;
};

export type MetricsEvent = { at: string; kind: "server_error" | "rate_limited" | "aborted" | "slow"; route: string; status: number; ms: number; requestId: string | null };

export type FlowActor = "cliente" | "loja" | "impressora" | "provedor" | "sistema";
export type JobHealth = {
  name: string;
  everyMs: number;
  lastRunAt: string | null;
  lastStatus: "ok" | "failed" | null;
  lastDurationMs: number | null;
  consecutiveFailures: number;
  running: boolean;
  level: HealthLevel;
};

export type FlowNode = {
  id: string;
  label: string;
  detail: string;
  actor: FlowActor;
  level: HealthLevel;
  reason: string | null;
  count: number;
  serverErrors: number;
  rejected: number;
  p95Ms: number | null;
  business: { key: string; value: number } | null;
  routes: { route: string; count: number; serverErrors: number; rejected: number; p95Ms: number | null; registered: boolean }[];
  jobs: JobHealth[];
  realtime: { sockets: number; stores: number } | null;
};
export type FlowEdge = { from: string; to: string; label?: string; kind?: "main" | "alt" | "fail" };
export type FlowStage = { id: string; title: string; level: HealthLevel; nodes: FlowNode[] };

export type HealthAlert = { id: string; level: "fail" | "warn" | "info"; title: string; detail: string; action: string };

/** Mesmas chaves de `FlowBusinessKey` da API (lib/health/orderFlow.ts). */
export type BusinessKey =
  | "created_storefront"
  | "created_table"
  | "created_panel"
  | "created_ifood"
  | "awaiting_payment"
  | "paid"
  | "pending_acceptance"
  | "print_pending"
  | "print_failed"
  | "concluded"
  | "canceled"
  | "refund_stuck";

export type PlatformHealth = {
  generatedAt: string;
  window: HealthWindow;
  overall: HealthLevel;
  metrics: {
    since: string;
    bootedAt: string;
    totals: { count: number; outcomes: Outcomes; p95Ms: number | null };
    routes: RouteSummary[];
    perMinute: { at: string; count: number; serverErrors: number }[];
    events: MetricsEvent[];
  };
  flow: { stages: FlowStage[]; edges: FlowEdge[] };
  business: Partial<Record<BusinessKey, number>> & {
    storesAccepting: number;
    storesWithPrinterOnline: number;
    waitingStores: { name: string; slug: string; count: number }[];
    measuredAt: string;
  };
  server: {
    process: {
      uptimeSeconds: number;
      version: string | null;
      node: string;
      memory: { rssMb: number; heapUsedMb: number; heapLimitMb: number; heapPercent: number };
      eventLoop: { p50Ms: number | null; p99Ms: number | null; maxMs: number | null; measuredAt: string | null };
      cpuPercent: number | null;
    };
    database: { ok: boolean; latencyMs: number | null };
    realtime: { panelSockets: number; deviceSockets: number; storesWithPanel: number; storesWithDevice: number; publishedByType: Record<string, number> };
    jobs: { enabled: boolean; list: JobHealth[] };
  };
  alerts: HealthAlert[];
  thresholds: Record<string, number>;
};

const http = new FetchHttpClient();
export const healthApi = {
  get: (window: HealthWindow) => http.get<PlatformHealth>(`/api/platform/health?window=${window}`),
};
