import type { IconName } from "@/shared/icons/Icon";
import type { FlowActor, FlowEdge, FlowNode, FlowStage, HealthLevel, PlatformHealth } from "./healthApi";

// Modelo de desenho do fluxograma (posição em grade + nível + números), separado do componente para ser testável.
// "note" = caso registrado dentro do normal (ex.: algumas senhas erradas): neutro, nunca verde nem vermelho.
export type ChartLevel = HealthLevel | "note";
export type ChartNode = {
  id: string;
  col: number;
  row: number;
  title: string;
  subtitle: string;
  metric: string;
  level: ChartLevel;
  icon: IconName;
};
export type ChartEdge = { from: string; to: string; label?: string; kind: "main" | "alt" | "fail" };
export type ChartModel = { nodes: ChartNode[]; edges: ChartEdge[]; columns?: { col: number; title: string; level: HealthLevel }[] };

const integer = new Intl.NumberFormat("pt-BR");
export const formatCount = (n: number) => integer.format(n);
export const formatMs = (ms: number | null) => (ms === null ? "—" : ms > 10_000 ? "> 10 s" : ms >= 1000 ? `${(ms / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} s` : `${ms} ms`);

export const LEVEL_LABEL: Record<ChartLevel, string> = { ok: "Funcionando", warn: "Atenção", fail: "Falha", idle: "Sem dado", note: "Dentro do normal" };

// Ramo de desvio: vira "atenção" quando passa desta fração do tráfego (e de um mínimo de casos); abaixo disso é "dentro do normal".
export const BRANCH_LIMITS = {
  notFound: 0.2,
  rateLimited: 0.02,
  authFailed: 0.1,
  forbidden: 0.05,
  rejected: 0.15,
  aborted: 0.05,
} as const;
const MIN_BRANCH_CASES = 5;

function branchLevel(count: number, total: number, limit: number): ChartLevel {
  if (count === 0) return "idle";
  return count >= MIN_BRANCH_CASES && total > 0 && count / total >= limit ? "warn" : "note";
}

const pct = (part: number, total: number) => (total > 0 ? `${((part / total) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : "0%");

/** Aba "Requisição": o caminho de TODA requisição, deduzido do código HTTP final (como a própria tela avisa). */
export function requestPipeline(health: Pick<PlatformHealth, "metrics" | "server" | "thresholds">): ChartModel {
  const { totals } = health.metrics;
  const o = totals.outcomes;
  const total = totals.count;
  const routed = total - o.not_found_route;
  const edgePass = routed - o.rate_limited;
  const authPass = edgePass - o.auth_failed;
  const allowed = authPass - o.forbidden;
  const valid = allowed - o.rejected;
  const handled = valid - o.server_error;
  const answered = o.ok + o.redirect;
  const pass = (n: number): ChartLevel => (n > 0 ? "ok" : "idle");
  const minForRate = health.thresholds.minCountForRate ?? 20;
  const failRate = health.thresholds.serverErrorFailRate ?? 0.05;
  const logicLevel: ChartLevel = o.server_error === 0 ? pass(valid) : valid >= minForRate && o.server_error / Math.max(valid, 1) >= failRate ? "fail" : "warn";
  const db = health.server.database;
  const dbLevel: ChartLevel = !db.ok ? "fail" : (db.latencyMs ?? 0) > (health.thresholds.dbSlowMs ?? 250) ? "warn" : "ok";

  const nodes: ChartNode[] = [
    { id: "in", col: 0, row: 1, title: "Entrada HTTP", subtitle: "requisição recebida", metric: formatCount(total), level: pass(total), icon: "grid" },
    { id: "route", col: 1, row: 1, title: "Roteamento", subtitle: `${formatCount(health.metrics.routes.length)} rotas usadas`, metric: formatCount(routed), level: pass(routed), icon: "search" },
    { id: "edge", col: 2, row: 1, title: "Limite de acesso", subtitle: "excesso por IP e origem", metric: formatCount(edgePass), level: pass(edgePass), icon: "lock" },
    { id: "auth", col: 3, row: 1, title: "Autenticação", subtitle: "sessão, senha e 2FA", metric: formatCount(authPass), level: pass(authPass), icon: "eye" },
    { id: "authz", col: 4, row: 1, title: "Autorização", subtitle: "loja, papel e área", metric: formatCount(allowed), level: pass(allowed), icon: "team" },
    { id: "valid", col: 4, row: 2, title: "Validação", subtitle: "dados e regras do pedido", metric: formatCount(valid), level: pass(valid), icon: "check" },
    { id: "logic", col: 3, row: 2, title: "Lógica de negócio", subtitle: "pedido, pagamento, estoque", metric: formatCount(handled), level: logicLevel, icon: "settings" },
    { id: "db", col: 2, row: 2, title: "Banco de dados", subtitle: db.ok ? `resposta em ${formatMs(db.latencyMs)}` : "fora do ar", metric: db.ok ? "conectado" : "sem conexão", level: dbLevel, icon: "stock" },
    { id: "out", col: 1, row: 2, title: "Resposta HTTP", subtitle: `p95 ${formatMs(totals.p95Ms)}`, metric: formatCount(answered), level: pass(answered), icon: "arrowUp" },
    { id: "notFound", col: 1, row: 0, title: "Rota inexistente", subtitle: `404 · ${pct(o.not_found_route, total)}`, metric: formatCount(o.not_found_route), level: branchLevel(o.not_found_route, total, BRANCH_LIMITS.notFound), icon: "help" },
    { id: "rate", col: 2, row: 0, title: "Barrado por excesso", subtitle: `429 · ${pct(o.rate_limited, total)}`, metric: formatCount(o.rate_limited), level: branchLevel(o.rate_limited, total, BRANCH_LIMITS.rateLimited), icon: "clock" },
    { id: "login", col: 3, row: 0, title: "Falha de login/sessão", subtitle: `401 · 428 · ${pct(o.auth_failed, total)}`, metric: formatCount(o.auth_failed), level: branchLevel(o.auth_failed, total, BRANCH_LIMITS.authFailed), icon: "lock" },
    { id: "denied", col: 4, row: 0, title: "Acesso negado", subtitle: `403 · ${pct(o.forbidden, total)}`, metric: formatCount(o.forbidden), level: branchLevel(o.forbidden, total, BRANCH_LIMITS.forbidden), icon: "eyeOff" },
    { id: "rejected", col: 4, row: 3, title: "Dados recusados", subtitle: `400 · 404 · 409 · 422 · ${pct(o.rejected, total)}`, metric: formatCount(o.rejected), level: branchLevel(o.rejected, total, BRANCH_LIMITS.rejected), icon: "alert" },
    { id: "5xx", col: 3, row: 3, title: "Erro do servidor", subtitle: `5xx · ${pct(o.server_error, total)}`, metric: formatCount(o.server_error), level: o.server_error === 0 ? "idle" : logicLevel === "fail" ? "fail" : "warn", icon: "alert" },
    { id: "aborted", col: 1, row: 3, title: "Conexão abortada", subtitle: `cliente saiu antes · ${pct(o.aborted, total)}`, metric: formatCount(o.aborted), level: branchLevel(o.aborted, total, BRANCH_LIMITS.aborted), icon: "close" },
  ];
  const edges: ChartEdge[] = [
    { from: "in", to: "route", kind: "main" },
    { from: "route", to: "edge", kind: "main" },
    { from: "edge", to: "auth", kind: "main" },
    { from: "auth", to: "authz", kind: "main" },
    { from: "authz", to: "valid", kind: "main" },
    { from: "valid", to: "logic", kind: "main" },
    { from: "logic", to: "db", kind: "main" },
    { from: "db", to: "out", kind: "main" },
    { from: "route", to: "notFound", kind: "fail", label: formatCount(o.not_found_route) },
    { from: "edge", to: "rate", kind: "fail", label: formatCount(o.rate_limited) },
    { from: "auth", to: "login", kind: "fail", label: formatCount(o.auth_failed) },
    { from: "authz", to: "denied", kind: "fail", label: formatCount(o.forbidden) },
    { from: "valid", to: "rejected", kind: "fail", label: formatCount(o.rejected) },
    { from: "logic", to: "5xx", kind: "fail", label: formatCount(o.server_error) },
    { from: "out", to: "aborted", kind: "fail", label: formatCount(o.aborted) },
  ];
  return { nodes, edges };
}

const ACTOR_ICON: Record<FlowActor, IconName> = { cliente: "store", loja: "orders", impressora: "printer", provedor: "payments", sistema: "settings" };

export const BUSINESS_LABEL: Record<string, string> = {
  created_storefront: "pedidos criados",
  created_table: "pedidos da mesa",
  created_panel: "lançados no painel",
  created_ifood: "pedidos do iFood",
  awaiting_payment: "esperando PIX agora",
  paid: "pagos na janela",
  pending_acceptance: "sem aceite há +10 min",
  print_pending: "tíquetes parados",
  print_failed: "falhas de impressão",
  concluded: "concluídos",
  canceled: "cancelados",
  refund_stuck: "estornos presos",
};

export function nodeSubtitle(node: FlowNode): string {
  if (node.routes.length) return node.routes.length > 1 ? `${node.routes[0].route} +${node.routes.length - 1}` : node.routes[0].route;
  if (node.realtime) return node.actor === "impressora" ? "WS /ws/device" : "WS /ws/panel";
  if (node.jobs.length) return `trabalho ${node.jobs.map((j) => j.name).join(", ")}`;
  return node.detail;
}

export function nodeMetric(node: FlowNode): string {
  const parts: string[] = [];
  if (node.business) parts.push(`${formatCount(node.business.value)} ${BUSINESS_LABEL[node.business.key] ?? node.business.key}`);
  if (node.realtime) parts.push(`${formatCount(node.realtime.sockets)} conectados`);
  if (node.routes.length) parts.push(`${formatCount(node.count)} chamadas${node.p95Ms ? ` · p95 ${formatMs(node.p95Ms)}` : ""}`);
  if (!parts.length && node.jobs.length) {
    const last = node.jobs.map((j) => j.lastRunAt).filter(Boolean).sort().at(-1);
    parts.push(last ? "rodando" : "não rodou ainda");
  }
  return parts.join(" · ") || "—";
}

/** Aba "Caminho do pedido": uma coluna por etapa, os passos empilhados; arestas vindas da API. */
export function orderFlowModel(stages: FlowStage[], edges: FlowEdge[]): ChartModel {
  const nodes: ChartNode[] = stages.flatMap((stage, col) =>
    stage.nodes.map((node, row) => ({
      id: node.id,
      col,
      row,
      title: node.label,
      subtitle: nodeSubtitle(node),
      metric: nodeMetric(node),
      level: node.level,
      icon: ACTOR_ICON[node.actor],
    })),
  );
  return {
    nodes,
    edges: edges.map((edge) => ({ from: edge.from, to: edge.to, label: edge.label, kind: edge.kind ?? "main" })),
    columns: stages.map((stage, col) => ({ col, title: stage.title, level: stage.level })),
  };
}
