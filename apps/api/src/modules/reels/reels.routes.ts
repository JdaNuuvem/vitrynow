import multipart from "@fastify/multipart";
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { panelRoleSchema, reelEventSchema, reelUploadSchema, type ReelStatsView } from "@meucardapio/shared-types";
import { logAudit } from "../../lib/audit";
import { clientIpOf } from "../../lib/clientIp";
import { clientKey } from "../../lib/clientKey";
import { limited } from "../../lib/slidingLimit";
import { storeToday } from "../../lib/storeDay";
import { reelsEnabled, REEL_LIMITS } from "../../lib/reelConfig";
import { getRequestEntitlements, requireFeature } from "../../lib/subscription";
import { prisma } from "@meucardapio/db";
import { useDomainErrors } from "../../shared/errors";
import { reelError, type ReelsService } from "./reels.service";

// Borda HTTP dos Reels (ADR-0021; rotas d1 e d2 do plano). Autenticado pelo painel; a loja vem SEMPRE da sessão.
// O Content-Type e o nome do arquivo enviados são ignorados: o tipo e a duração saem dos bytes (mp4Sniff no envio, ffprobe no worker).
// Duas travas antes de qualquer rota: chave geral `REELS_ENABLED` (DESLIGADA por padrão) e recurso `reels` no plano da loja;
// funcionário (STAFF) só entra se o plano também tem equipe (`multi_user`, PRO).
const MULTIPART_OVERHEAD = 64 * 1024;

export function buildReelsRoutes(service: ReelsService): FastifyPluginAsync {
  return async (app) => {
    useDomainErrors(app);
    await app.register(multipart, { limits: { fileSize: REEL_LIMITS.maxUploadBytes, files: 1, fields: 2, parts: 3 } });

    const planGate = requireFeature("reels");
    const staffGate = requireFeature("multi_user");
    const gate = async (request: FastifyRequest, reply: FastifyReply) => {
      if (!reelsEnabled()) return reply.code(404).send({ error: "Recurso indisponível.", code: "REELS_DISABLED" });
      await planGate(request, reply);
      if (reply.sent) return reply;
      if (request.user.role === panelRoleSchema.enum.STAFF) await staffGate(request, reply);
      return reply.sent ? reply : undefined;
    };
    const auth = { preHandler: [app.requirePanelAuth, gate] };

    app.post("/api/reels", { ...auth, config: { rateLimit: { max: 10, timeWindow: "1 hour" } } }, async (request, reply) => {
      const parsed = reelUploadSchema.safeParse(request.query);
      if (!parsed.success) return reply.code(400).send({ error: "Escolha o produto do vídeo.", code: "INVALID_PRODUCT" });
      if (!request.isMultipart()) return reply.code(415).send({ error: "Envie o arquivo pelo formulário de envio.", code: "UNSUPPORTED_TYPE" });
      // Recusa ANTES de ler o corpo quando o tamanho declarado já passa do limite (CA-REEL-01: nada é gravado).
      const declared = Number(request.headers["content-length"]);
      if (Number.isFinite(declared) && declared > REEL_LIMITS.maxUploadBytes + MULTIPART_OVERHEAD) throw reelError("VIDEO_TOO_LARGE");

      const file = await request.file();
      if (!file) return reply.code(400).send({ error: "Escolha um arquivo para enviar.", code: "FILE_REQUIRED" });
      const body = await file.toBuffer().catch((error: { code?: string }) => {
        if (error?.code === "FST_REQ_FILE_TOO_LARGE") throw reelError("VIDEO_TOO_LARGE"); // respeita limits.fileSize
        throw error;
      });
      if (file.file.truncated) throw reelError("VIDEO_TOO_LARGE");

      const userId = request.user.userId;
      const reel = await service.upload({ storeId: request.user.storeId, userId }, parsed.data.productId, body);
      // Auditoria: quem, produto, duração e tamanho. Nunca o conteúdo.
      logAudit({ storeId: request.user.storeId, userId, action: "reel.upload", targetType: "Reel", targetId: reel.id, metadata: { productId: parsed.data.productId, bytes: body.length, durationMs: reel.durationMs } });
      return reply.code(202).send({ reelId: reel.id, status: "PROCESSING" });
    });

    app.get("/api/reels", auth, async (request) => ({ reels: await service.list(request.user.storeId) }));

    // REEL-2: publicar/tirar/remover mudam o cardápio público: só o DONO.
    const owner = { preHandler: [app.requirePanelAuth, gate, app.requireOwner] };
    for (const action of ["publish", "unpublish"] as const) {
      app.post(`/api/reels/:id/${action}`, owner, async (request) => {
        const { id } = request.params as { id: string };
        const reel = action === "publish" ? await service.publish(request.user.storeId, id) : await service.unpublish(request.user.storeId, id);
        logAudit({ storeId: request.user.storeId, userId: request.user.userId, action: `reel.${action}`, targetType: "Reel", targetId: id });
        return { reel };
      });
    }
    app.post("/api/reels/:id/remove", owner, async (request) => {
      const { id } = request.params as { id: string };
      await service.remove(request.user.storeId, id);
      logAudit({ storeId: request.user.storeId, userId: request.user.userId, action: "reel.remove", targetType: "Reel", targetId: id });
      return { ok: true };
    });

    // Público: feed do cardápio estilo Reels. Loja sem o recurso (chave geral ou plano) = lista vazia, nunca erro (a vitrine não quebra).
    app.get("/stores/:slug/reels", { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } }, async (request, reply) => {
      const { slug } = request.params as { slug: string };
      reply.header("Cache-Control", "public, max-age=30");
      const store = await prisma.store.findUnique({ where: { slug }, select: { id: true, platformSuspendedAt: true } });
      if (!store || store.platformSuspendedAt) return reply.code(404).send({ error: "Loja não encontrada.", code: "STORE_NOT_FOUND" });
      if (!reelsEnabled()) return { reels: [] };
      const entitlements = await getRequestEntitlements(request, store.id);
      if (!entitlements.features.includes("reels")) return { reels: [] };
      return { reels: await service.publicFeed(store.id) };
    });
    // MÉTRICAS (público): o cardápio avisa quando um vídeo começou a tocar, foi assistido até o fim ou levou o prato ao carrinho.
    // Só contadores por dia e origem (cardápio da loja ou da mesa); nada de quem assistiu. Um aviso por origem/vídeo/tipo/minuto
    // (o cardápio também só manda 1 por sessão); o excesso é aceito e não conta, para o vídeo nunca travar por causa da métrica.
    app.post("/stores/:slug/reels/:reelId/events", { config: { rateLimit: { max: 240, timeWindow: "1 minute" } } }, async (request, reply) => {
      const parsed = reelEventSchema.safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ error: "Corpo inválido.", code: "VALIDATION_ERROR" });
      const { slug, reelId } = request.params as { slug: string; reelId: string };
      if (!reelsEnabled() || reelId.length > 64) return reply.code(202).send({ counted: false });
      const { type, source } = parsed.data;
      if (limited(`reel-event:${reelId}:${type}:${source}:${clientKey(clientIpOf(request))}`, 1)) return reply.code(202).send({ counted: false });
      const reel = await prisma.reel.findFirst({
        where: { id: reelId, status: "PUBLISHED", takedownAt: null, store: { slug, platformSuspendedAt: null } },
        select: { id: true, storeId: true, store: { select: { timezone: true } } },
      });
      if (!reel) return reply.code(404).send({ error: "Vídeo não encontrado.", code: "REEL_NOT_FOUND" });
      const day = storeToday(new Date(), reel.store.timezone);
      const [views, completions, adds] = [Number(type === "view"), Number(type === "complete"), Number(type === "add")];
      await prisma.$executeRaw`
        INSERT INTO "ReelStat" ("reelId", "storeId", "day", "source", "views", "completions", "adds")
        VALUES (${reel.id}, ${reel.storeId}, ${day}::date, ${source}, ${views}, ${completions}, ${adds})
        ON CONFLICT ("reelId", "day", "source") DO UPDATE SET
          "views" = "ReelStat"."views" + EXCLUDED."views",
          "completions" = "ReelStat"."completions" + EXCLUDED."completions",
          "adds" = "ReelStat"."adds" + EXCLUDED."adds"`;
      return reply.code(202).send({ counted: true });
    });

    // Painel: totais de cada vídeo nos últimos `days` dias (padrão 30), no fuso da loja. "Na mesa" = vindo do cardápio da mesa.
    app.get("/api/reels/stats", auth, async (request) => {
      const raw = Number((request.query as { days?: string }).days);
      const days = Number.isInteger(raw) && raw >= 1 && raw <= 90 ? raw : 30;
      const { storeId } = request.user;
      const store = await prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: { timezone: true } });
      const from = storeToday(new Date(Date.now() - (days - 1) * 24 * 3600_000), store.timezone);
      const rows = await prisma.reelStat.groupBy({
        by: ["reelId", "source"],
        where: { storeId, day: { gte: new Date(`${from}T00:00:00.000Z`) } },
        _sum: { views: true, completions: true, adds: true },
      });
      const byReel = new Map<string, ReelStatsView>();
      for (const row of rows) {
        const stat = byReel.get(row.reelId) ?? { reelId: row.reelId, views: 0, completions: 0, adds: 0, tableViews: 0, tableAdds: 0 };
        stat.views += row._sum.views ?? 0;
        stat.completions += row._sum.completions ?? 0;
        stat.adds += row._sum.adds ?? 0;
        if (row.source === "TABLE") {
          stat.tableViews += row._sum.views ?? 0;
          stat.tableAdds += row._sum.adds ?? 0;
        }
        byReel.set(row.reelId, stat);
      }
      return { days, stats: [...byReel.values()] };
    });

    app.get("/api/reels/:id", auth, async (request) => {
      const { id } = request.params as { id: string };
      return { reel: await service.get(request.user.storeId, id) };
    });
  };
}
