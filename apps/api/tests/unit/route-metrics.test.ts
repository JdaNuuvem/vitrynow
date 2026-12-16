// SAÚDE DA PLATAFORMA: o coletor em memória (lib/health/routeMetrics.ts) e as regras de nível/alerta (lib/health/platformHealth.ts).
import { describe, expect, it } from "vitest";
import { NOT_FOUND_ROUTE_KEY, RouteMetrics, classify, quantileFromHistogram } from "../../src/lib/health/routeMetrics";
import { buildAlerts, jobLevel, routesLevel, worst, THRESHOLDS, type BusinessStats } from "../../src/lib/health/platformHealth";

const T0 = Date.UTC(2026, 11, 12, 12, 0, 0);
const MIN = 60_000;

describe("classify: caminho deduzido pelo código final", () => {
  it.each([
    [200, true, false, "ok"],
    [204, true, false, "ok"],
    [302, true, false, "redirect"],
    [404, false, false, "not_found_route"],
    [404, true, false, "rejected"], // registro não encontrado numa rota que existe
    [429, true, false, "rate_limited"],
    [401, true, false, "auth_failed"],
    [428, true, false, "auth_failed"],
    [403, true, false, "forbidden"],
    [400, true, false, "rejected"],
    [409, true, false, "rejected"],
    [422, true, false, "rejected"],
    [500, true, false, "server_error"],
    [503, true, false, "server_error"],
    [200, true, true, "aborted"],
  ] as const)("%i (rota casou=%s, abortou=%s) → %s", (status, matched, aborted, expected) => {
    expect(classify(status, matched, aborted)).toBe(expected);
  });
});

describe("RouteMetrics", () => {
  it("agrupa pelo MODELO da rota e nunca guarda a URL real", () => {
    const m = new RouteMetrics(T0);
    m.record({ method: "post", route: "/api/orders/:id/transition", status: 200, ms: 30, at: T0 + 1000 });
    m.record({ method: "POST", route: "/api/orders/:id/transition", status: 500, ms: 80, at: T0 + 2000, requestId: "req-abc" });
    m.record({ method: "GET", route: null, status: 404, ms: 1, at: T0 + 3000 });
    const s = m.snapshot("15m", T0 + 5000);
    expect(s.totals.count).toBe(3);
    const t = s.routes.find((r) => r.route === "POST /api/orders/:id/transition")!;
    expect(t.count).toBe(2);
    expect(t.outcomes.server_error).toBe(1);
    expect(t.errorRate).toBe(0.5);
    expect(t.lastErrorAt).toBe(new Date(T0 + 2000).toISOString());
    expect(s.routes.find((r) => r.route === NOT_FOUND_ROUTE_KEY)?.outcomes.not_found_route).toBe(1);
    expect(s.events).toEqual([expect.objectContaining({ kind: "server_error", route: "POST /api/orders/:id/transition", status: 500, requestId: "req-abc" })]);
  });

  it("janelas: 15m não vê o que passou de 15 min; 1h vê; 24h usa os baldes de 10 min", () => {
    const m = new RouteMetrics(T0);
    m.record({ method: "GET", route: "/a", status: 200, ms: 10, at: T0 });
    m.record({ method: "GET", route: "/a", status: 200, ms: 10, at: T0 + 40 * MIN });
    const now = T0 + 45 * MIN;
    expect(m.snapshot("15m", now).totals.count).toBe(1);
    expect(m.snapshot("1h", now).totals.count).toBe(2);
    expect(m.snapshot("24h", now).totals.count).toBe(2);
    // depois de 2 h o balde de minuto foi reaproveitado; o de 10 min ainda guarda
    m.record({ method: "GET", route: "/a", status: 200, ms: 10, at: T0 + 120 * MIN });
    expect(m.snapshot("1h", T0 + 121 * MIN).totals.count).toBe(1);
    expect(m.snapshot("24h", T0 + 121 * MIN).totals.count).toBe(3);
  });

  it("perMinute traz uma linha por minuto com tráfego, em ordem", () => {
    const m = new RouteMetrics(T0);
    m.record({ method: "GET", route: "/a", status: 200, ms: 10, at: T0 + 2 * MIN });
    m.record({ method: "GET", route: "/a", status: 502, ms: 10, at: T0 + 2 * MIN + 5 });
    m.record({ method: "GET", route: "/a", status: 200, ms: 10, at: T0 });
    const rows = m.snapshot("15m", T0 + 3 * MIN).perMinute;
    expect(rows.map((r) => [r.count, r.serverErrors])).toEqual([[1, 0], [2, 1]]);
  });

  it("WebSocket e abortada contam, mas não entram na latência; lenta vira evento", () => {
    const m = new RouteMetrics(T0);
    m.record({ method: "GET", route: "/ws/panel", status: 200, ms: 600_000, websocket: true, at: T0 });
    m.record({ method: "GET", route: "/b", status: 499, ms: 0, aborted: true, at: T0 });
    m.record({ method: "GET", route: "/c", status: 200, ms: 4000, at: T0 });
    const s = m.snapshot("15m", T0 + 1000);
    expect(s.routes.find((r) => r.route === "GET /ws/panel")?.p95Ms).toBeNull();
    expect(s.routes.find((r) => r.route === "GET /b")?.outcomes.aborted).toBe(1);
    expect(s.events.map((e) => e.kind).sort()).toEqual(["aborted", "slow"]);
  });

  it("guarda no máximo 80 eventos e devolve os 40 mais novos", () => {
    const m = new RouteMetrics(T0);
    for (let i = 0; i < 120; i++) m.record({ method: "GET", route: "/x", status: 500, ms: 1, at: T0 + i });
    const s = m.snapshot("15m", T0 + 200);
    expect(s.events).toHaveLength(40);
    expect(s.events[0].at).toBe(new Date(T0 + 119).toISOString());
  });

  it("since nunca é anterior ao boot", () => {
    const m = new RouteMetrics(T0);
    expect(m.snapshot("24h", T0 + MIN).since).toBe(new Date(T0).toISOString());
  });
});

describe("quantil pelo histograma", () => {
  it("devolve o limite do balde onde o quantil cai", () => {
    const h = new Array(12).fill(0);
    h[3] = 90; // até 50 ms
    h[7] = 10; // até 1000 ms
    expect(quantileFromHistogram(h, 0.5)).toBe(50);
    expect(quantileFromHistogram(h, 0.95)).toBe(1000);
    expect(quantileFromHistogram(new Array(12).fill(0), 0.95)).toBeNull();
  });
});

const outcomes = (o: Partial<Record<string, number>> = {}) => ({ ok: 0, redirect: 0, not_found_route: 0, rate_limited: 0, auth_failed: 0, forbidden: 0, rejected: 0, server_error: 0, aborted: 0, ...o });

describe("níveis", () => {
  it("routesLevel: sem tráfego = sem dado; 5xx frequente = falha; um 5xx ou lento = atenção", () => {
    expect(routesLevel([]).level).toBe("idle");
    expect(routesLevel([{ count: 100, outcomes: outcomes({ ok: 100 }), p95Ms: 50 }]).level).toBe("ok");
    expect(routesLevel([{ count: 100, outcomes: outcomes({ ok: 99, server_error: 1 }), p95Ms: 50 }]).level).toBe("warn");
    expect(routesLevel([{ count: 100, outcomes: outcomes({ ok: 90, server_error: 10 }), p95Ms: 50 }]).level).toBe("fail");
    expect(routesLevel([{ count: 3, outcomes: outcomes({ server_error: 3 }), p95Ms: 50 }]).level).toBe("warn"); // amostra pequena
    expect(routesLevel([{ count: 10, outcomes: outcomes({ ok: 10 }), p95Ms: 2500 }]).level).toBe("warn");
  });

  it("jobLevel: desligado = sem dado; 3 falhas seguidas = falha; atrasado = atenção", () => {
    const base = { name: "payment.expire", everyMs: 30_000, lastRunAt: new Date(T0).toISOString(), lastStatus: "ok" as const, lastDurationMs: 5, lastProcessed: 0, lagMs: 0, consecutiveFailures: 0, running: false };
    expect(jobLevel(base, false, T0)).toBe("idle");
    expect(jobLevel(base, true, T0 + 1000)).toBe("ok");
    expect(jobLevel({ ...base, lastStatus: "failed", consecutiveFailures: 1 }, true, T0)).toBe("warn");
    expect(jobLevel({ ...base, lastStatus: "failed", consecutiveFailures: 3 }, true, T0)).toBe("fail");
    expect(jobLevel(base, true, T0 + 10 * MIN)).toBe("warn");
    expect(jobLevel({ ...base, lastRunAt: null, lastStatus: null }, true, T0)).toBe("idle");
  });

  it("worst escolhe o pior nível", () => {
    expect(worst(["ok", "idle", "warn"])).toBe("warn");
    expect(worst([])).toBe("idle");
  });
});

describe("alertas", () => {
  const business: BusinessStats = {
    created_storefront: 0, created_table: 0, created_panel: 0, created_ifood: 0, awaiting_payment: 0, paid: 0, pending_acceptance: 0,
    print_pending: 0, print_failed: 0, concluded: 0, canceled: 0, refund_stuck: 0, storesAccepting: 1, storesWithPrinterOnline: 0, waitingStores: [], measuredAt: "",
  };
  const proc = { uptimeSeconds: 1, version: null, node: "v20", memory: { rssMb: 1, heapUsedMb: 1, heapLimitMb: 100, heapPercent: 1 }, eventLoop: { p50Ms: 1, p99Ms: 5, maxMs: 9, measuredAt: null }, cpuPercent: 1 };
  const metrics = new RouteMetrics(T0).snapshot("1h", T0);
  const base = { metrics, business, database: { ok: true, latencyMs: 2 }, process: proc, jobs: [], jobsEnabled: true, production: true, stages: [] };

  it("tudo bem = nenhum alerta", () => {
    expect(buildAlerts(base)).toEqual([]);
  });

  it("banco fora, jobs desligados em produção e pedido sem aceite: falhas primeiro, cada uma com ação", () => {
    const alerts = buildAlerts({
      ...base,
      database: { ok: false, latencyMs: null },
      jobsEnabled: false,
      business: { ...business, pending_acceptance: 2, waitingStores: [{ name: "Ramen", slug: "ramen", count: 2 }] },
    });
    expect(alerts.map((a) => [a.id, a.level])).toEqual([["db-down", "fail"], ["jobs-off", "fail"], ["waiting-acceptance", "warn"]]);
    expect(alerts.every((a) => a.action.length > 10)).toBe(true);
    expect(alerts[2].detail).toContain("Ramen (2)");
  });

  it("A7: confirmação por código desligada vira atenção, com o motivo (e-mail não configurado x MFA_ENFORCED=false)", () => {
    expect(buildAlerts({ ...base, mfa: { enforced: true, emailConfigured: true } })).toEqual([]);
    const noEmail = buildAlerts({ ...base, mfa: { enforced: false, emailConfigured: false } });
    expect(noEmail).toEqual([expect.objectContaining({ id: "mfa-off", level: "warn", title: "Confirmação por código desligada: e-mail não configurado" })]);
    expect(buildAlerts({ ...base, mfa: { enforced: false, emailConfigured: true } })[0].title).toContain("MFA_ENFORCED=false");
  });

  it("5xx: atenção com pouca amostra, falha acima de 5%", () => {
    const m = new RouteMetrics(T0);
    for (let i = 0; i < THRESHOLDS.minCountForRate; i++) m.record({ method: "POST", route: "/stores/:slug/orders", status: i < 2 ? 500 : 201, ms: 10, at: T0 });
    const alerts = buildAlerts({ ...base, metrics: m.snapshot("1h", T0 + 1) });
    expect(alerts).toEqual([expect.objectContaining({ id: "server-errors", level: "fail" })]);
    expect(alerts[0].detail).toContain("POST /stores/:slug/orders (2)");
  });
});
