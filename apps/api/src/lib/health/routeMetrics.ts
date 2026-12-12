// SAÚDE DA PLATAFORMA: contador em memória das requisições por ROTA (o modelo registrado, ex. "POST /api/orders/:id/transition"), nunca a URL
// real: nada de id, slug, token ou query aqui (dado pessoal e cardinalidade sem teto). Um processo só (a API roda em uma instância, ADR-0011);
// zera quando a API reinicia, e a tela diz "desde <boot>". Memória limitada: 60 baldes de 1 min + 144 baldes de 10 min, cada um com um mapa por rota.

export type Outcome =
  | "ok" // 2xx
  | "redirect" // 3xx
  | "not_found_route" // nenhuma rota casou (404 do roteador: varredura, link velho, cliente desatualizado)
  | "rate_limited" // 429
  | "auth_failed" // 401 (sessão ausente/vencida, senha errada) e 428 (2FA pedido)
  | "forbidden" // 403 (papel, loja, origem)
  | "rejected" // 400, 404 de registro, 409, 410, 413, 415, 422 e demais 4xx: o pedido chegou mas foi recusado pela validação/regra
  | "server_error" // 5xx
  | "aborted"; // o cliente fechou a conexão antes da resposta

export const OUTCOMES: readonly Outcome[] = ["ok", "redirect", "not_found_route", "rate_limited", "auth_failed", "forbidden", "rejected", "server_error", "aborted"];

/** Classifica pelo código HTTP final (o caminho é DEDUZIDO do código: um 401 no meio da lógica conta como "autenticação"). */
export function classify(status: number, matchedRoute: boolean, aborted: boolean): Outcome {
  if (aborted) return "aborted";
  if (!matchedRoute && status === 404) return "not_found_route";
  if (status >= 500) return "server_error";
  if (status === 429) return "rate_limited";
  if (status === 401 || status === 428) return "auth_failed";
  if (status === 403) return "forbidden";
  if (status >= 400) return "rejected";
  if (status >= 300) return "redirect";
  return "ok";
}

// Limites (ms) do histograma de latência. p50/p95 são estimados pelo balde (limite superior), com precisão suficiente para "está lento?".
export const LATENCY_BOUNDS_MS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000] as const;

type RouteCell = {
  count: number;
  outcomes: Record<Outcome, number>;
  latency: number[]; // LATENCY_BOUNDS_MS.length + 1 (o último = acima de 10 s)
  latencySamples: number; // quantas entraram no histograma (WebSocket e abortadas não entram)
  totalMs: number;
  lastErrorAt: number | null; // 5xx
  lastStatus: number;
};

type Bucket = { start: number; routes: Map<string, RouteCell> };

export type RecordInput = {
  method: string;
  route: string | null; // null = nenhuma rota casou
  status: number;
  ms: number;
  aborted?: boolean;
  websocket?: boolean;
  at?: number;
  requestId?: string;
};

export type MetricsEvent = {
  at: string;
  kind: "server_error" | "rate_limited" | "aborted" | "slow";
  route: string;
  status: number;
  ms: number;
  requestId: string | null;
};

export type RouteSummary = {
  route: string; // "MÉTODO /modelo"
  count: number;
  outcomes: Record<Outcome, number>;
  errorRate: number; // 5xx / total (0..1)
  p50Ms: number | null;
  p95Ms: number | null;
  avgMs: number | null;
  lastErrorAt: string | null;
  lastStatus: number;
};

export type MetricsWindow = "15m" | "1h" | "24h";
export const WINDOW_MS: Record<MetricsWindow, number> = { "15m": 15 * 60_000, "1h": 60 * 60_000, "24h": 24 * 60 * 60_000 };

export type MetricsSnapshot = {
  window: MetricsWindow;
  since: string; // começo efetivo da janela (o boot, se a API subiu depois)
  bootedAt: string;
  totals: { count: number; outcomes: Record<Outcome, number>; p95Ms: number | null };
  routes: RouteSummary[];
  perMinute: { at: string; count: number; serverErrors: number }[]; // só para 15m/1h
  events: MetricsEvent[];
};

export const NOT_FOUND_ROUTE_KEY = "* (rota inexistente)";
export const SLOW_REQUEST_MS = 3000;
const MINUTE = 60_000;
const TEN_MINUTES = 10 * MINUTE;
const MINUTE_SLOTS = 60;
const TEN_MINUTE_SLOTS = 144;
const MAX_EVENTS = 80;
// Teto de rotas distintas por balde: as rotas são finitas (~280), mas o teto protege a memória se algo registrar rotas dinamicamente.
const MAX_ROUTES_PER_BUCKET = 600;

const emptyOutcomes = (): Record<Outcome, number> => Object.fromEntries(OUTCOMES.map((o) => [o, 0])) as Record<Outcome, number>;
const emptyCell = (): RouteCell => ({
  count: 0,
  outcomes: emptyOutcomes(),
  latency: new Array(LATENCY_BOUNDS_MS.length + 1).fill(0),
  latencySamples: 0,
  totalMs: 0,
  lastErrorAt: null,
  lastStatus: 0,
});

function latencySlot(ms: number): number {
  const i = LATENCY_BOUNDS_MS.findIndex((bound) => ms <= bound);
  return i === -1 ? LATENCY_BOUNDS_MS.length : i;
}

/** Quantil estimado pelo histograma: o limite superior do balde onde o quantil cai (acima de 10 s devolve 10 s+1). */
export function quantileFromHistogram(histogram: number[], q: number): number | null {
  const total = histogram.reduce((a, b) => a + b, 0);
  if (total === 0) return null;
  const target = Math.ceil(total * q);
  let seen = 0;
  for (let i = 0; i < histogram.length; i++) {
    seen += histogram[i];
    if (seen >= target) return i < LATENCY_BOUNDS_MS.length ? LATENCY_BOUNDS_MS[i] : LATENCY_BOUNDS_MS[LATENCY_BOUNDS_MS.length - 1] + 1;
  }
  return null;
}

function merge(into: RouteCell, from: RouteCell) {
  into.count += from.count;
  for (const o of OUTCOMES) into.outcomes[o] += from.outcomes[o];
  for (let i = 0; i < into.latency.length; i++) into.latency[i] += from.latency[i];
  into.latencySamples += from.latencySamples;
  into.totalMs += from.totalMs;
  if (from.lastErrorAt !== null && (into.lastErrorAt === null || from.lastErrorAt > into.lastErrorAt)) into.lastErrorAt = from.lastErrorAt;
  into.lastStatus = from.lastStatus || into.lastStatus;
}

export class RouteMetrics {
  private minutes: (Bucket | null)[] = new Array(MINUTE_SLOTS).fill(null);
  private tens: (Bucket | null)[] = new Array(TEN_MINUTE_SLOTS).fill(null);
  private events: MetricsEvent[] = [];
  readonly bootedAt: number;

  constructor(now: number = Date.now()) {
    this.bootedAt = now;
  }

  private bucket(ring: (Bucket | null)[], size: number, at: number): Bucket {
    const start = Math.floor(at / size) * size;
    const slot = Math.floor(start / size) % ring.length;
    let bucket = ring[slot];
    if (!bucket || bucket.start !== start) {
      bucket = { start, routes: new Map() };
      ring[slot] = bucket;
    }
    return bucket;
  }

  record(input: RecordInput): void {
    const at = input.at ?? Date.now();
    const route = input.route ? `${input.method.toUpperCase()} ${input.route}` : NOT_FOUND_ROUTE_KEY;
    const outcome = classify(input.status, input.route !== null, input.aborted === true);
    const measured = !input.websocket && !input.aborted;
    for (const bucket of [this.bucket(this.minutes, MINUTE, at), this.bucket(this.tens, TEN_MINUTES, at)]) {
      let cell = bucket.routes.get(route);
      if (!cell) {
        if (bucket.routes.size >= MAX_ROUTES_PER_BUCKET) continue;
        cell = emptyCell();
        bucket.routes.set(route, cell);
      }
      cell.count += 1;
      cell.outcomes[outcome] += 1;
      cell.lastStatus = input.status;
      if (measured) {
        cell.latency[latencySlot(input.ms)] += 1;
        cell.latencySamples += 1;
        cell.totalMs += input.ms;
      }
      if (outcome === "server_error") cell.lastErrorAt = at;
    }
    const kind: MetricsEvent["kind"] | null =
      outcome === "server_error" || outcome === "rate_limited" || outcome === "aborted" ? outcome : measured && input.ms >= SLOW_REQUEST_MS ? "slow" : null;
    if (kind) {
      this.events.unshift({ at: new Date(at).toISOString(), kind, route, status: input.status, ms: Math.round(input.ms), requestId: input.requestId ?? null });
      if (this.events.length > MAX_EVENTS) this.events.length = MAX_EVENTS;
    }
  }

  snapshot(window: MetricsWindow, now: number = Date.now()): MetricsSnapshot {
    const span = WINDOW_MS[window];
    const useMinutes = window !== "24h";
    const size = useMinutes ? MINUTE : TEN_MINUTES;
    const ring = useMinutes ? this.minutes : this.tens;
    const from = now - span;
    const merged = new Map<string, RouteCell>();
    const perMinute: MetricsSnapshot["perMinute"] = [];
    for (const bucket of ring) {
      if (!bucket || bucket.start + size <= from || bucket.start > now) continue;
      let count = 0;
      let serverErrors = 0;
      for (const [route, cell] of bucket.routes) {
        let into = merged.get(route);
        if (!into) merged.set(route, (into = emptyCell()));
        merge(into, cell);
        count += cell.count;
        serverErrors += cell.outcomes.server_error;
      }
      if (useMinutes) perMinute.push({ at: new Date(bucket.start).toISOString(), count, serverErrors });
    }
    perMinute.sort((a, b) => a.at.localeCompare(b.at));

    const total = emptyCell();
    const routes: RouteSummary[] = [];
    for (const [route, cell] of merged) {
      merge(total, cell);
      routes.push({
        route,
        count: cell.count,
        outcomes: cell.outcomes,
        errorRate: cell.count ? cell.outcomes.server_error / cell.count : 0,
        p50Ms: quantileFromHistogram(cell.latency, 0.5),
        p95Ms: quantileFromHistogram(cell.latency, 0.95),
        avgMs: cell.latencySamples ? Math.round(cell.totalMs / cell.latencySamples) : null,
        lastErrorAt: cell.lastErrorAt === null ? null : new Date(cell.lastErrorAt).toISOString(),
        lastStatus: cell.lastStatus,
      });
    }
    routes.sort((a, b) => b.count - a.count || a.route.localeCompare(b.route));
    return {
      window,
      since: new Date(Math.max(from, this.bootedAt)).toISOString(),
      bootedAt: new Date(this.bootedAt).toISOString(),
      totals: { count: total.count, outcomes: total.outcomes, p95Ms: quantileFromHistogram(total.latency, 0.95) },
      routes,
      perMinute,
      events: this.events.filter((e) => Date.parse(e.at) >= from).slice(0, 40),
    };
  }
}

/** O coletor do processo (o plugin grava, a rota da plataforma lê). */
export const routeMetrics = new RouteMetrics();
