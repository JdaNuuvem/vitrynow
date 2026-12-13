import fp from "fastify-plugin";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { routeMetrics, type RouteMetrics } from "../lib/health/routeMetrics";
import { startProcessMonitor, stopProcessMonitor } from "../lib/health/serverHealth";

// SAÚDE DA PLATAFORMA: alimenta o coletor em memória (lib/health/routeMetrics.ts) com o MODELO da rota, o código final e o tempo.
// Fora da conta: OPTIONS (pré-voo do CORS, ruído) e GET /health (é a sonda do Docker/monitor, não tráfego de gente).
// Hook SÍNCRONO (com `done`): roda depois da resposta enviada e não pode atrasar nada.

const IGNORED = new Set(["GET /health", "HEAD /health"]);
// Código que o painel mostra para "o cliente fechou a conexão" (convenção do nginx; nunca sai na rede).
export const CLIENT_CLOSED_STATUS = 499;

function routeOf(request: FastifyRequest): string | null {
  const is404 = (request as { is404?: boolean }).is404 === true;
  const url = request.routeOptions?.url;
  return is404 || !url ? null : url;
}

export function routeMetricsHooks(metrics: RouteMetrics): FastifyPluginAsync {
  return async (app) => {
    app.addHook("onReady", async () => startProcessMonitor());
    app.addHook("onClose", async () => stopProcessMonitor());
    const aborted = new WeakSet<FastifyRequest>();
    app.addHook("onRequestAbort", (request, done) => {
      aborted.add(request);
      const route = routeOf(request);
      if (request.method !== "OPTIONS" && !IGNORED.has(`${request.method} ${route}`)) {
        metrics.record({ method: request.method, route, status: CLIENT_CLOSED_STATUS, ms: 0, aborted: true, requestId: request.id });
      }
      done();
    });
    app.addHook("onResponse", (request, reply, done) => {
      const route = routeOf(request);
      if (request.method !== "OPTIONS" && !aborted.has(request) && !IGNORED.has(`${request.method} ${route}`)) {
        metrics.record({
          method: request.method,
          route,
          status: reply.statusCode,
          ms: reply.elapsedTime,
          websocket: (request as { ws?: boolean }).ws === true,
          requestId: request.id,
        });
      }
      done();
    });
  };
}

export default fp(routeMetricsHooks(routeMetrics), { name: "route-metrics" });
