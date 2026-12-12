import type { FastifyPluginAsync } from "fastify";
import { prisma } from "@meucardapio/db";
import { requirePlatformRole } from "../plugins/platformAuth";
import { jobsConfigFromEnv } from "../jobs/runner";
import { buildPlatformHealth } from "../lib/health/platformHealth";
import { routeMetrics, type MetricsWindow } from "../lib/health/routeMetrics";

// SAÚDE DA PLATAFORMA (/plataforma/saude): só a equipe ADMIN da plataforma (os donos do SaaS). SUPPORT recebe 403.
// Sem dado pessoal na resposta: modelo de rota, contagens, latência, nome/slug de loja e estado do processo.
const WINDOWS: readonly MetricsWindow[] = ["15m", "1h", "24h"];

const platformHealthRoutes: FastifyPluginAsync = async (app) => {
  const adminOnly = { preHandler: [app.requirePlatformAdmin, requirePlatformRole("ADMIN")] };

  app.get("/api/platform/health", adminOnly, async (request, reply) => {
    const asked = (request.query as { window?: unknown }).window;
    const window = WINDOWS.find((w) => w === asked) ?? "1h";
    reply.header("cache-control", "no-store");
    return buildPlatformHealth({
      db: prisma,
      metrics: routeMetrics,
      window,
      jobs: { enabled: jobsConfigFromEnv().enabled, list: app.jobs.snapshot() },
      registered: (route) => {
        const [method, url] = route.split(" ");
        return app.hasRoute({ method: method as "GET", url });
      },
      production: process.env.NODE_ENV === "production",
    });
  });
};

export default platformHealthRoutes;
