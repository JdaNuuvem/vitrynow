import type { prisma as prismaClient } from "@meucardapio/db";
import { orderStatusSchema } from "@meucardapio/shared-types";
import type { JobStats } from "../../jobs/types";
import { connectionStats } from "../../realtime/hub";
import { emailConfigured } from "../emailConfig";
import { mfaEnforced } from "../mfa";
import { MAX_REFUND_AUTO_ATTEMPTS } from "../refundPolicy";
import { ORDER_FLOW_EDGES, ORDER_FLOW_STAGES, type FlowBusinessKey, type FlowEdgeDef, type FlowNodeDef } from "./orderFlow";
import { processHealth, type ProcessHealth } from "./serverHealth";
import { WINDOW_MS, type MetricsSnapshot, type MetricsWindow, type RouteMetrics, type RouteSummary } from "./routeMetrics";

// SAÚDE DA PLATAFORMA: junta o tráfego por rota (memória), os números do pedido (banco, cache de 30 s), o processo, o tempo real e os jobs,
// e deriva o NÍVEL de cada passo e os alertas com a ação recomendada. Nada de dado pessoal: só modelo de rota, contagens e nome de loja.

export type HealthLevel = "ok" | "warn" | "fail" | "idle";
const RANK: Record<HealthLevel, number> = { idle: 0, ok: 1, warn: 2, fail: 3 };
export const worst = (levels: HealthLevel[]): HealthLevel => levels.reduce<HealthLevel>((a, b) => (RANK[b] > RANK[a] ? b : a), "idle");

// Limiares (um lugar só; a tela mostra o valor e o limiar juntos).
export const THRESHOLDS = {
  serverErrorFailRate: 0.05, // 5xx ≥ 5% das chamadas do passo/rota = falha
  slowP95Ms: 2000, // p95 acima de 2 s = atenção
  minCountForRate: 20, // taxa de erro só vira "falha" com amostra mínima; abaixo disso, qualquer 5xx é "atenção"
  dbSlowMs: 250,
  eventLoopWarnMs: 200,
  eventLoopFailMs: 1000,
  heapWarnPercent: 85,
  heapFailPercent: 95,
  acceptanceWaitMin: 10, // pedido sem aceite há mais de 10 min
  printStuckMin: 5, // tíquete na fila há mais de 5 min
  jobFailStreak: 3,
  rateLimitedInfo: 50,
  notFoundInfo: 100,
} as const;

export type BusinessStats = Record<FlowBusinessKey, number> & {
  storesAccepting: number;
  storesWithPrinterOnline: number;
  waitingStores: { name: string; slug: string; count: number }[]; // lojas com pedido sem aceite
  measuredAt: string;
};

export type FlowNodeHealth = Omit<FlowNodeDef, "routes" | "jobs" | "business" | "realtime"> & {
  level: HealthLevel;
  reason: string | null;
  count: number;
  serverErrors: number;
  rejected: number;
  p95Ms: number | null;
  business: { key: FlowBusinessKey; value: number } | null;
  routes: { route: string; count: number; serverErrors: number; rejected: number; p95Ms: number | null; registered: boolean }[];
  jobs: (JobStats & { level: HealthLevel })[];
  realtime: { sockets: number; stores: number } | null;
};

export type HealthAlert = { id: string; level: "fail" | "warn" | "info"; title: string; detail: string; action: string };

export type PlatformHealth = {
  generatedAt: string;
  window: MetricsWindow;
  overall: HealthLevel;
  metrics: MetricsSnapshot;
  flow: { stages: { id: string; title: string; level: HealthLevel; nodes: FlowNodeHealth[] }[]; edges: readonly FlowEdgeDef[] };
  business: BusinessStats;
  server: {
    process: ProcessHealth;
    database: { ok: boolean; latencyMs: number | null };
    realtime: ReturnType<typeof connectionStats>;
    jobs: { enabled: boolean; list: (JobStats & { level: HealthLevel })[] };
  };
  alerts: HealthAlert[];
  thresholds: typeof THRESHOLDS;
};

type Db = typeof prismaClient;

const MINUTE = 60_000;
const BUSINESS_CACHE_MS = 30_000;
const businessCache = new Map<MetricsWindow, { at: number; value: BusinessStats }>();
export const clearBusinessCache = () => businessCache.clear();

export async function businessStats(db: Db, window: MetricsWindow, now = Date.now()): Promise<BusinessStats> {
  const cached = businessCache.get(window);
  if (cached && now - cached.at < BUSINESS_CACHE_MS) return cached.value;
  const since = new Date(now - WINDOW_MS[window]);
  const status = orderStatusSchema.enum;
  const acceptanceCutoff = new Date(now - THRESHOLDS.acceptanceWaitMin * MINUTE);
  const dayAgo = new Date(now - 24 * 60 * MINUTE);
  const waitingWhere = { status: status.PENDENTE, awaitingPayment: false, held: false, createdAt: { lt: acceptanceCutoff, gte: dayAgo } };
  const [bySource, awaitingPayment, paid, concluded, canceled, waiting, printPending, printFailed, refundStuck, storesAccepting, printers, waitingByStore] = await Promise.all([
    db.order.groupBy({ by: ["source"], where: { createdAt: { gte: since } }, _count: { _all: true } }),
    db.order.count({ where: { awaitingPayment: true, status: { not: status.CANCELADO } } }),
    db.order.count({ where: { paidAt: { gte: since } } }),
    db.orderStatusHistory.count({ where: { status: status.CONCLUIDO, createdAt: { gte: since } } }),
    db.order.count({ where: { canceledAt: { gte: since } } }),
    db.order.count({ where: waitingWhere }),
    db.printJob.count({ where: { status: { in: ["PENDING", "CLAIMED"] }, createdAt: { lt: new Date(now - THRESHOLDS.printStuckMin * MINUTE), gte: new Date(now - 12 * 60 * MINUTE) } } }),
    db.printJob.count({ where: { status: "FAILED", updatedAt: { gte: since } } }),
    db.payment.count({ where: { status: "ESTORNO_PENDENTE", refundAttempts: { gte: MAX_REFUND_AUTO_ATTEMPTS }, refundAbandonedAt: null } }),
    db.store.count({ where: { acceptingOrders: true, platformSuspendedAt: null } }),
    db.deviceToken.findMany({ where: { revokedAt: null, lastSeenAt: { gte: new Date(now - 2 * MINUTE) } }, select: { storeId: true }, distinct: ["storeId"] }),
    db.order.groupBy({ by: ["storeId"], where: waitingWhere, _count: { _all: true }, orderBy: { _count: { storeId: "desc" } }, take: 5 }),
  ]);
  const created = (source: string) => bySource.find((row) => row.source === source)?._count._all ?? 0;
  const storeNames = waitingByStore.length
    ? await db.store.findMany({ where: { id: { in: waitingByStore.map((row) => row.storeId) } }, select: { id: true, name: true, slug: true } })
    : [];
  const value: BusinessStats = {
    created_storefront: created("CLIENTE"),
    created_table: created("QR_MESA"),
    created_panel: created("PAINEL"),
    created_ifood: created("IFOOD"),
    awaiting_payment: awaitingPayment,
    paid,
    pending_acceptance: waiting,
    print_pending: printPending,
    print_failed: printFailed,
    concluded,
    canceled,
    refund_stuck: refundStuck,
    storesAccepting,
    storesWithPrinterOnline: printers.length,
    waitingStores: waitingByStore.map((row) => {
      const store = storeNames.find((s) => s.id === row.storeId);
      return { name: store?.name ?? "—", slug: store?.slug ?? "", count: row._count._all };
    }),
    measuredAt: new Date(now).toISOString(),
  };
  businessCache.set(window, { at: now, value });
  return value;
}

/** Nível de um conjunto de rotas: 5xx frequente = falha; qualquer 5xx ou p95 lento = atenção; sem tráfego = sem dado. */
export function routesLevel(rows: Pick<RouteSummary, "count" | "outcomes" | "p95Ms">[]): { level: HealthLevel; reason: string | null } {
  const count = rows.reduce((a, r) => a + r.count, 0);
  if (count === 0) return { level: "idle", reason: null };
  const errors = rows.reduce((a, r) => a + r.outcomes.server_error, 0);
  const p95 = Math.max(0, ...rows.map((r) => r.p95Ms ?? 0));
  if (errors > 0 && count >= THRESHOLDS.minCountForRate && errors / count >= THRESHOLDS.serverErrorFailRate) {
    return { level: "fail", reason: `${errors} erro(s) 5xx em ${count} chamadas` };
  }
  if (errors > 0) return { level: "warn", reason: `${errors} erro(s) 5xx` };
  if (p95 > THRESHOLDS.slowP95Ms) return { level: "warn", reason: `lento: p95 acima de ${THRESHOLDS.slowP95Ms / 1000} s` };
  return { level: "ok", reason: null };
}

export function jobLevel(job: JobStats, enabled: boolean, now = Date.now()): HealthLevel {
  if (!enabled) return "idle";
  if (job.consecutiveFailures >= THRESHOLDS.jobFailStreak) return "fail";
  if (job.lastStatus === "failed") return "warn";
  if (job.lastRunAt === null) return "idle"; // ainda não rodou desde o boot
  const late = now - Date.parse(job.lastRunAt) > Math.max(3 * job.everyMs, 5 * MINUTE);
  return late ? "warn" : "ok";
}

function businessLevel(key: FlowBusinessKey | undefined, stats: BusinessStats): { level: HealthLevel; reason: string } | null {
  if (key === "pending_acceptance" && stats.pending_acceptance > 0) return { level: "warn", reason: `${stats.pending_acceptance} pedido(s) sem aceite há mais de ${THRESHOLDS.acceptanceWaitMin} min` };
  if (key === "print_pending" && stats.print_pending > 0) return { level: "warn", reason: `${stats.print_pending} tíquete(s) parados há mais de ${THRESHOLDS.printStuckMin} min` };
  if (key === "refund_stuck" && stats.refund_stuck > 0) return { level: "warn", reason: `${stats.refund_stuck} estorno(s) preso(s)` };
  return null;
}

export type HealthInputs = {
  db: Db;
  metrics: RouteMetrics;
  window: MetricsWindow;
  jobs: { enabled: boolean; list: JobStats[] };
  registered: (route: string) => boolean;
  production: boolean;
  now?: number;
};

export async function buildPlatformHealth(input: HealthInputs): Promise<PlatformHealth> {
  const now = input.now ?? Date.now();
  const metrics = input.metrics.snapshot(input.window, now);
  const byRoute = new Map(metrics.routes.map((r) => [r.route, r]));
  const started = Date.now();
  let database: PlatformHealth["server"]["database"];
  try {
    await input.db.$queryRaw`SELECT 1`;
    database = { ok: true, latencyMs: Date.now() - started };
  } catch {
    database = { ok: false, latencyMs: null };
  }
  const business = database.ok
    ? await businessStats(input.db, input.window, now)
    : { ...EMPTY_BUSINESS, storesAccepting: 0, storesWithPrinterOnline: 0, waitingStores: [], measuredAt: new Date(now).toISOString() };
  const realtime = connectionStats();
  const jobs = input.jobs.list.map((job) => ({ ...job, level: jobLevel(job, input.jobs.enabled, now) }));
  const processInfo = processHealth();

  const stages = ORDER_FLOW_STAGES.map((stage) => {
    const nodes = stage.nodes.map((node): FlowNodeHealth => {
      const rows = node.routes.map((route) => byRoute.get(route));
      const present = rows.filter((r): r is RouteSummary => r !== undefined);
      const http = routesLevel(present);
      const nodeJobs = jobs.filter((job) => node.jobs?.includes(job.name));
      const rt = node.realtime === "panel"
        ? { sockets: realtime.panelSockets, stores: realtime.storesWithPanel }
        : node.realtime === "device"
          ? { sockets: realtime.deviceSockets, stores: realtime.storesWithDevice }
          : null;
      const biz = businessLevel(node.business, business);
      const jobWorst = worst(nodeJobs.map((j) => j.level));
      const levels: HealthLevel[] = [http.level, jobWorst, biz?.level ?? "idle"];
      if (rt) levels.push(rt.sockets > 0 ? "ok" : "idle");
      if (node.business && business[node.business] > 0) levels.push("ok");
      const level = worst(levels);
      const reason = level === "fail" || level === "warn"
        ? (http.level === level ? http.reason : null) ?? (biz?.level === level ? biz.reason : null) ?? (jobWorst === level ? "trabalho automático falhando ou atrasado" : null)
        : null;
      const { routes: _routes, jobs: _jobs, business: _business, realtime: _realtime, ...def } = node;
      return {
        ...def,
        level,
        reason,
        count: present.reduce((a, r) => a + r.count, 0),
        serverErrors: present.reduce((a, r) => a + r.outcomes.server_error, 0),
        rejected: present.reduce((a, r) => a + r.outcomes.rejected, 0),
        p95Ms: present.length ? Math.max(...present.map((r) => r.p95Ms ?? 0)) || null : null,
        business: node.business ? { key: node.business, value: business[node.business] } : null,
        routes: node.routes.map((route, i) => ({
          route,
          count: rows[i]?.count ?? 0,
          serverErrors: rows[i]?.outcomes.server_error ?? 0,
          rejected: rows[i]?.outcomes.rejected ?? 0,
          p95Ms: rows[i]?.p95Ms ?? null,
          registered: input.registered(route),
        })),
        jobs: nodeJobs,
        realtime: rt,
      };
    });
    return { id: stage.id, title: stage.title, level: worst(nodes.map((n) => n.level)), nodes };
  });

  const alerts = buildAlerts({ metrics, business, database, process: processInfo, jobs, jobsEnabled: input.jobs.enabled, production: input.production, stages, mfa: { enforced: mfaEnforced(), emailConfigured: emailConfigured() } });
  const overall = worst([
    ...alerts.map((a) => (a.level === "info" ? "ok" : a.level) as HealthLevel),
    database.ok ? "ok" : "fail",
  ]);
  return {
    generatedAt: new Date(now).toISOString(),
    window: input.window,
    overall,
    metrics,
    flow: { stages, edges: ORDER_FLOW_EDGES },
    business,
    server: { process: processInfo, database, realtime, jobs: { enabled: input.jobs.enabled, list: jobs } },
    alerts,
    thresholds: THRESHOLDS,
  };
}

const EMPTY_BUSINESS: Record<FlowBusinessKey, 0> = {
  created_storefront: 0, created_table: 0, created_panel: 0, created_ifood: 0, awaiting_payment: 0, paid: 0,
  pending_acceptance: 0, print_pending: 0, print_failed: 0, concluded: 0, canceled: 0, refund_stuck: 0,
};

type AlertInput = {
  metrics: MetricsSnapshot;
  business: BusinessStats;
  database: PlatformHealth["server"]["database"];
  process: ProcessHealth;
  jobs: (JobStats & { level: HealthLevel })[];
  jobsEnabled: boolean;
  production: boolean;
  stages: PlatformHealth["flow"]["stages"];
  /** A7: confirmação por código ligada? Omitido = não avalia (testes antigos). */
  mfa?: { enforced: boolean; emailConfigured: boolean };
};

const LOG_HINT = "Copie o código do evento e procure nos logs da API: docker compose logs api | grep <código>.";

export function buildAlerts(input: AlertInput): HealthAlert[] {
  const alerts: HealthAlert[] = [];
  const { metrics, business, database, process: proc } = input;
  if (!database.ok) {
    alerts.push({ id: "db-down", level: "fail", title: "Banco de dados fora do ar", detail: "A API não conseguiu rodar SELECT 1.", action: "Veja o contêiner do postgres (docker compose ps; docker compose logs postgres) e o espaço em disco." });
  } else if ((database.latencyMs ?? 0) > THRESHOLDS.dbSlowMs) {
    alerts.push({ id: "db-slow", level: "warn", title: "Banco respondendo devagar", detail: `SELECT 1 levou ${database.latencyMs} ms (limite ${THRESHOLDS.dbSlowMs} ms).`, action: "Confira CPU e disco do servidor e consultas longas (pg_stat_activity)." });
  }
  const total = metrics.totals.count;
  const errors = metrics.totals.outcomes.server_error;
  if (errors > 0) {
    const top = metrics.routes.filter((r) => r.outcomes.server_error > 0).sort((a, b) => b.outcomes.server_error - a.outcomes.server_error).slice(0, 3);
    const failing = total >= THRESHOLDS.minCountForRate && errors / total >= THRESHOLDS.serverErrorFailRate;
    alerts.push({
      id: "server-errors",
      level: failing ? "fail" : "warn",
      title: `${errors} erro(s) do servidor (5xx)`,
      detail: `Mais afetadas: ${top.map((r) => `${r.route} (${r.outcomes.server_error})`).join("; ")}.`,
      action: LOG_HINT,
    });
  }
  const slow = metrics.routes.filter((r) => r.count >= 5 && (r.p95Ms ?? 0) > THRESHOLDS.slowP95Ms).slice(0, 3);
  if (slow.length) {
    alerts.push({ id: "slow-routes", level: "warn", title: "Rotas lentas", detail: slow.map((r) => `${r.route}: p95 ${r.p95Ms} ms`).join("; "), action: "Veja se a lentidão é do banco (alerta acima) ou de um provedor externo (Mercado Pago, WhatsApp)." });
  }
  const loop = proc.eventLoop.p99Ms;
  if (loop !== null && loop > THRESHOLDS.eventLoopWarnMs) {
    alerts.push({ id: "event-loop", level: loop > THRESHOLDS.eventLoopFailMs ? "fail" : "warn", title: "API engasgando (event loop)", detail: `Atraso p99 de ${loop} ms no último minuto.`, action: "Algum trabalho pesado está travando a API: veja os jobs e as rotas lentas; reinicie a API se não baixar." });
  }
  if (proc.memory.heapPercent >= THRESHOLDS.heapWarnPercent) {
    alerts.push({ id: "heap", level: proc.memory.heapPercent >= THRESHOLDS.heapFailPercent ? "fail" : "warn", title: "Memória da API quase cheia", detail: `${proc.memory.heapUsedMb} de ${proc.memory.heapLimitMb} MB (${proc.memory.heapPercent}%).`, action: "Reinicie a API em horário calmo e acompanhe se volta a subir (vazamento)." });
  }
  if (!input.jobsEnabled) {
    alerts.push({ id: "jobs-off", level: input.production ? "fail" : "info", title: "Trabalhos automáticos desligados", detail: "PIX não vence, estornos não são repetidos e agendados não entram.", action: "Ligue JOBS_ENABLED=true no .env da API e reinicie." });
  } else {
    for (const job of input.jobs.filter((j) => j.level === "fail" || j.level === "warn")) {
      alerts.push({
        id: `job-${job.name}`,
        level: job.level === "fail" ? "fail" : "warn",
        title: `Trabalho "${job.name}" ${job.consecutiveFailures > 0 ? `falhou ${job.consecutiveFailures}x seguidas` : "atrasado"}`,
        detail: job.lastRunAt ? `Última execução: ${job.lastRunAt}.` : "Ainda não rodou.",
        action: `Procure "job.fail" e "${job.name}" nos logs da API.`,
      });
    }
  }
  if (business.pending_acceptance > 0) {
    const lojas = business.waitingStores.map((s) => `${s.name} (${s.count})`).join(", ");
    alerts.push({ id: "waiting-acceptance", level: "warn", title: `${business.pending_acceptance} pedido(s) esperando aceite há mais de ${THRESHOLDS.acceptanceWaitMin} min`, detail: lojas ? `Lojas: ${lojas}.` : "", action: "Avise a loja: o painel pode estar fechado ou sem som." });
  }
  if (business.print_pending > 0) {
    alerts.push({ id: "print-stuck", level: "warn", title: `${business.print_pending} tíquete(s) parado(s) na fila de impressão`, detail: `Na fila há mais de ${THRESHOLDS.printStuckMin} min.`, action: "A impressora da loja pode estar desligada: veja a coluna Integrações na lista de lojas." });
  }
  if (business.refund_stuck > 0) {
    alerts.push({ id: "refund-stuck", level: "warn", title: `${business.refund_stuck} estorno(s) preso(s)`, detail: `Passaram de ${MAX_REFUND_AUTO_ATTEMPTS} tentativas automáticas.`, action: "O dono da loja precisa resolver em Conta (estorno manual ou encerrar sem estorno)." });
  }
  if (metrics.totals.outcomes.rate_limited >= THRESHOLDS.rateLimitedInfo) {
    alerts.push({ id: "rate-limited", level: "info", title: `${metrics.totals.outcomes.rate_limited} acessos barrados por excesso`, detail: "Pode ser abuso, robô ou um cliente com defeito repetindo chamadas.", action: "Veja os eventos recentes para saber a rota." });
  }
  if (metrics.totals.outcomes.not_found_route >= THRESHOLDS.notFoundInfo) {
    alerts.push({ id: "not-found", level: "info", title: `${metrics.totals.outcomes.not_found_route} chamadas a rotas inexistentes`, detail: "Normal em pequena quantidade (robôs varrendo). Muitas = app desatualizado chamando rota velha.", action: "Se crescer, confira se algum app (impressora, painel antigo) ficou numa versão velha." });
  }
  const unregistered = input.stages.flatMap((s) => s.nodes.flatMap((n) => n.routes.filter((r) => !r.registered).map((r) => r.route)));
  if (unregistered.length) {
    alerts.push({ id: "flow-drift", level: "warn", title: "Mapa do pedido cita rota inexistente", detail: unregistered.join("; "), action: "Atualize apps/api/src/lib/health/orderFlow.ts." });
  }
  if (input.mfa && !input.mfa.enforced) {
    alerts.push({
      id: "mfa-off",
      level: "warn",
      title: input.mfa.emailConfigured ? "Confirmação por código desligada (MFA_ENFORCED=false)" : "Confirmação por código desligada: e-mail não configurado",
      detail: "Estorno, troca de senha, remoção de usuário, cancelamento da assinatura e conexão de pagamento passam sem o código por e-mail.",
      action: input.mfa.emailConfigured ? "Remova MFA_ENFORCED=false do .env da API e reinicie." : "Configure RESEND_API_KEY (e EMAIL_FROM) no .env da API e reinicie: a confirmação liga sozinha.",
    });
  }
  const order: Record<HealthAlert["level"], number> = { fail: 0, warn: 1, info: 2 };
  return alerts.sort((a, b) => order[a.level] - order[b.level]);
}
