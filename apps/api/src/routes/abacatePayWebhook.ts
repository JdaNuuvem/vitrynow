import type { FastifyPluginAsync } from "fastify";
import { verifyAbacateWebhook } from "../lib/abacatePay";
import { paymentService } from "../modules/payments/payments.module";

// Aviso da AbacatePay (cobranças da PLATAFORMA: mensalidade e créditos). Cadastro no painel da AbacatePay:
//   URL  https://<app>/api/payments/abacatepay/webhook?webhookSecret=<ABACATEPAY_WEBHOOK_SECRET>
//   eventos  transparent.completed, transparent.refunded, transparent.disputed
// Plugin ENCAPSULADO: aqui o JSON chega CRU (a assinatura HMAC é sobre o corpo exatamente como veio); o resto da API usa o parser global.
type AbacateEvent = {
  event?: string;
  data?: { transparent?: { id?: unknown; externalId?: unknown; amount?: unknown } };
};
type RawJson = { raw: string; json: AbacateEvent | null };

const HANDLED = new Set(["transparent.completed", "transparent.refunded", "transparent.disputed"]);

const abacatePayWebhookRoutes: FastifyPluginAsync = async (app) => {
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser("application/json", { parseAs: "string" }, (_request, body, done) => {
    const raw = typeof body === "string" ? body : String(body ?? "");
    let json: AbacateEvent | null = null;
    try {
      json = raw ? (JSON.parse(raw) as AbacateEvent) : null;
    } catch {
      json = null;
    }
    done(null, { raw, json } satisfies RawJson);
  });

  app.post("/api/payments/abacatepay/webhook", { config: { rateLimit: { max: 600, timeWindow: "1 minute" } } }, async (request, reply) => {
    const { raw, json } = (request.body ?? { raw: "", json: null }) as RawJson;
    const query = (request.query ?? {}) as { webhookSecret?: unknown };
    const secret = (request.headers["x-webhook-secret"] as string | undefined) ?? (typeof query.webhookSecret === "string" ? query.webhookSecret : undefined);
    const valid = verifyAbacateWebhook({ rawBody: raw, signature: request.headers["x-webhook-signature"] as string | undefined, secret });
    if (!valid) {
      app.log.warn("aviso da abacatepay recusado: segredo ou assinatura inválidos (ou ABACATEPAY_WEBHOOK_SECRET ausente)");
      return reply.code(401).send({ error: "assinatura inválida" });
    }
    const charge = json?.data?.transparent;
    const id = typeof charge?.id === "string" ? charge.id : null;
    // Evento que não é de cobrança (ou sem id): 200 sem efeito, para não ficar em reenvio.
    if (!id || !json?.event || !HANDLED.has(json.event)) return reply.code(200).send({ ok: true });
    try {
      await paymentService.handlePlatformCharge(id, {
        externalId: typeof charge?.externalId === "string" ? charge.externalId : null,
        amountCents: typeof charge?.amount === "number" ? charge.amount : null,
      });
    } catch (error) {
      app.log.error({ err: error }, "falha ao processar o aviso da abacatepay");
      return reply.code(503).send({ error: "falha transitória" }); // a AbacatePay reenvia
    }
    return reply.code(200).send({ ok: true });
  });
};

export default abacatePayWebhookRoutes;
