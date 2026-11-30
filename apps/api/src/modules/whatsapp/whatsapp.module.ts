import { prisma } from "@meucardapio/db";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { clientIpOf } from "../../lib/clientIp";
import { clientKey } from "../../lib/clientKey";
import { evolutionConfig, WHATSAPP_WEBHOOK_HEADER, whatsappNumber, webhookTokenMatches } from "./evolution";
import { queueWelcome } from "./notifications";

// API-41: webhook do Evolution (mensagem recebida ⇒ primeira mensagem com o cardápio da loja).
// O Evolution POSTA para cá em TUDO que acontece na instância (qrcode, status, conexões…): só `messages.upsert`
// interessa e o resto é 204 sem custo. Sem `EVOLUTION_WEBHOOK_TOKEN` configurado o recurso está desligado
// (204 silencioso); token divergente ⇒ 401 (nunca processar corpo de quem não é o nosso Evolution).

const WhatsAppWebhookRoutes: FastifyPluginAsync = async (app) => {
  app.post(
    "/api/whatsapp/webhook",
    {
      bodyLimit: 2 * 1024 * 1024, // eventos de mídia trazem base64 no payload; ninguém aqui precisa dele
      config: {
        rateLimit: { max: 60, timeWindow: "1 minute", keyGenerator: (request: FastifyRequest) => "whatsapp-webhook:" + clientKey(clientIpOf(request)) },
      },
    },
    async (request, reply) => {
      const cfg = evolutionConfig();
      if (!cfg) return reply.code(204).send(); // modo fake: nada para autenticar
      if (!webhookTokenMatches(request.headers[WHATSAPP_WEBHOOK_HEADER], cfg.webhookToken)) {
        return reply.code(401).send({ error: "Token do webhook inválido.", code: "WEBHOOK_TOKEN_INVALID" });
      }
      const body = request.body as Record<string, unknown> | undefined;
      const event = typeof body?.event === "string" ? body.event.toLowerCase().replace(/[-_]/g, ".") : "";
      if (event !== "messages.upsert" || typeof body?.data !== "object" || body.data === null) return reply.code(204).send();
      const data = body.data as Record<string, unknown>;
      const key = (typeof data.key === "object" && data.key !== null ? data.key : {}) as Record<string, unknown>;
      if (key.fromMe === true) return reply.code(204).send(); // resposta da própria loja/lojista
      const instance = data.instance;
      const remoteJid = key.remoteJid;
      if (typeof instance !== "string" || typeof remoteJid !== "string" || !remoteJid.endsWith("@s.whatsapp.net")) return reply.code(204).send();
      // A instância do Evolution é o SLUG da loja (whatsappInstanceOf): não existe loja com esse slug ⇒ não é nosso.
      const store = await prisma.store.findUnique({ where: { slug: instance }, select: { id: true, whatsapp: true } });
      if (!store?.whatsapp) return reply.code(204).send();
      const to = whatsappNumber(remoteJid.split("@")[0]);
      if (!to) return reply.code(204).send();
      queueWelcome(store.id, to);
      return reply.code(204).send();
    },
  );
};

export default WhatsAppWebhookRoutes;
