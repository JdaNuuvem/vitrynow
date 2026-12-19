import type { FastifyPluginAsync } from "fastify";
import { authorizePrinterLinkSchema, createDeviceTokenSchema, exchangePrinterLinkSchema } from "@meucardapio/shared-types";
import { prisma } from "@meucardapio/db";
import { requireLimit } from "../../lib/subscription";
import { requireMfa } from "../../lib/mfaGate";
import { useDomainErrors } from "../../shared/errors";
import type { DeviceTokensService } from "./deviceTokens.service";

// Painel: emitir/revogar "chaves de impressora" (tokens de dispositivo) para o print-client.
export function buildDeviceTokenRoutes(service: DeviceTokensService): FastifyPluginAsync {
  return async (app) => {
    useDomainErrors(app);
    const ownerOnly = { preHandler: [app.requirePanelAuth, app.requireOwner] };

    // NG-06: só o dono vê as chaves de impressora (rótulo, 4 últimos caracteres, status), como criar e revogar.
    app.get("/api/device-tokens", ownerOnly, async (request) => {
      return { tokens: await service.list(request.user.storeId) };
    });

    // Limite de impressoras do plano (B10/RN-B10-02): conta chaves ATIVAS (não revogadas).
    const withinPrinterLimit = requireLimit("maxPrinters", (request) =>
      prisma.deviceToken.count({ where: { storeId: request.user.storeId, revokedAt: null } }),
    );

    app.post("/api/device-tokens", { preHandler: [...ownerOnly.preHandler, withinPrinterLimit, requireMfa("device_token_create")] }, async (request, reply) => {
      const parsed = createDeviceTokenSchema.safeParse(request.body ?? {});
      if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
      return { token: await service.create(request.user, parsed.data) };
    });

    // Login do programa da impressora pelo navegador (RFC 8252 + PKCE). Passo 1: o dono autoriza na página /conectar-impressora.
    // A chave que será substituída não conta no limite. Mesma confirmação de segurança de criar chave.
    const withinPrinterLimitReplacing = requireLimit("maxPrinters", (request) => {
      const replace = (request.body as { replaceTokenId?: unknown } | undefined)?.replaceTokenId;
      return prisma.deviceToken.count({
        where: { storeId: request.user.storeId, revokedAt: null, ...(typeof replace === "string" ? { id: { not: replace } } : {}) },
      });
    });
    app.post("/api/device-tokens/link", { preHandler: [...ownerOnly.preHandler, withinPrinterLimitReplacing, requireMfa("device_token_create")] }, async (request, reply) => {
      const parsed = authorizePrinterLinkSchema.safeParse(request.body ?? {});
      if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
      reply.header("cache-control", "no-store");
      return service.authorizeLink(request.user, parsed.data);
    });

    // Passo 2: o PROGRAMA (sem sessão) troca o código pela chave. O que protege: código de 256 bits, uso único, 5 min e o segredo do PKCE.
    app.post("/api/printer-link/exchange", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request, reply) => {
      const parsed = exchangePrinterLinkSchema.safeParse(request.body ?? {});
      if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
      reply.header("cache-control", "no-store");
      return service.exchangeLink(parsed.data);
    });

    app.post("/api/device-tokens/:id/revoke", { preHandler: [...ownerOnly.preHandler, requireMfa("device_token_revoke")] }, async (request) => {
      const { id } = request.params as { id: string };
      await service.revoke(request.user, id);
      return { ok: true };
    });
  };
}
