import type { FastifyPluginAsync } from "fastify";
import { prisma } from "@meucardapio/db";
import { checkoutPlanSchema, errorMessages } from "@meucardapio/shared-types";
import { requireVerifiedEmail } from "../lib/emailVerification";
import { logAudit } from "../lib/audit";
import { requireMfa } from "../lib/mfaGate";
import { abacatePayConfigured, createPlatformPix } from "../lib/abacatePay";
import { PIX_EXPIRATION_MINUTES } from "../lib/mercadopago";
import { isFeature, isProFeature } from "../lib/features";
import { isOnStandBy } from "../lib/entitlements";
import { getEntitlements, getStoreSubscription, getSubscriptionView } from "../lib/subscription";

// Planos e assinatura da loja. Cobrança por PIX (Mercado Pago, conta da plataforma);
// a confirmação chega pelo webhook em routes/payments.ts, que ativa o período de 30 dias.
const subscriptionRoutes: FastifyPluginAsync = async (app) => {
  app.get("/api/plans", { preHandler: app.requirePanelAuth }, async () => {
    const plans = await prisma.plan.findMany({
      where: { active: true },
      orderBy: { position: "asc" },
      select: { code: true, name: true, priceCents: true, features: true, limits: true },
    });
    // Recurso em stand-by (prato 3D com DISH3D_ENABLED desligada) não é vendido: some da lista, continua gravado no plano.
    return { plans: plans.map((plan) => ({ ...plan, features: plan.features.filter((key) => !isOnStandBy(key)) })) };
  });

  app.get("/api/store/subscription", { preHandler: app.requirePanelAuth }, async (request) => {
    // A20: a suspensão pela PLATAFORMA (suporte) é outra coisa que a do plano; vai junto para a faixa não confundir as duas.
    const [view, store] = await Promise.all([
      getSubscriptionView(request.user.storeId),
      prisma.store.findUnique({ where: { id: request.user.storeId }, select: { platformSuspendedAt: true } }),
    ]);
    return { subscription: { ...view, platformSuspended: Boolean(store?.platformSuspendedAt) } };
  });

  // "Quero ser avisado" (RN-B10-05): grava o interesse da loja num recurso que o plano não tem.
  // Idempotente (um registro por loja e recurso) e sem prometer data nem preço.
  app.post(
    "/api/store/feature-interest",
    { preHandler: app.requirePanelAuth, config: { rateLimit: { max: 20, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const { storeId, userId } = request.user;
      const { feature } = (request.body ?? {}) as { feature?: unknown };
      if (typeof feature !== "string" || !isFeature(feature)) {
        return reply.code(400).send({ error: "Recurso desconhecido.", code: "VALIDATION_ERROR", details: { field: "feature" } });
      }
      // Recurso do BASICO (ex.: QR de mesa) já é do plano do lojista: não há o que "ser avisado" sobre upgrade.
      if (!isProFeature(feature) || (await getEntitlements(storeId)).features.includes(feature)) {
        return reply.code(409).send({ error: "Seu plano já inclui este recurso.", code: "FEATURE_ALREADY_AVAILABLE" });
      }

      const existing = await prisma.featureInterest.findUnique({ where: { storeId_feature: { storeId, feature } } });
      if (!existing) {
        await prisma.featureInterest.upsert({ where: { storeId_feature: { storeId, feature } }, update: {}, create: { storeId, feature } });
        logAudit({ storeId, userId, action: "feature_interest.create", targetType: "FeatureInterest", targetId: feature });
      }
      return { ok: true };
    },
  );

  app.post(
    "/api/store/subscription/checkout",
    { preHandler: [app.requirePanelAuth, app.requireOwner, requireVerifiedEmail], config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const { storeId, userId } = request.user;
      const parsed = checkoutPlanSchema.safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

      const plan = await prisma.plan.findFirst({ where: { code: parsed.data.planCode, active: true } });
      if (!plan) return reply.code(404).send({ error: "Plano não encontrado." });
      // Sem a chave da AbacatePay (conta da plataforma) o Pix não sai: avisa ANTES de criar qualquer registro (antes: 502 genérico na hora de pagar).
      if (!abacatePayConfigured()) {
        return reply.code(503).send({ error: errorMessages.PLATFORM_PIX_UNAVAILABLE.message, code: "PLATFORM_PIX_UNAVAILABLE" });
      }

      const [subscription, store] = await Promise.all([
        getStoreSubscription(storeId),
        prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: { name: true } }),
      ]);

      const payment = await prisma.subscriptionPayment.create({
        data: { subscriptionId: subscription.id, planCode: plan.code, amountCents: plan.priceCents },
      });

      try {
        const pix = await createPlatformPix({
          externalId: payment.id, // repetir depois de uma queda devolve o MESMO Pix pendente (sem segunda cobrança)
          amountCents: plan.priceCents,
          description: `Assinatura Vitry ${plan.name} - ${store.name}`,
          expiresInSeconds: PIX_EXPIRATION_MINUTES * 60,
          metadata: { kind: "subscription", storeId },
        });
        const updated = await prisma.subscriptionPayment.update({
          where: { id: payment.id },
          data: {
            providerPaymentId: pix.providerPaymentId,
            pixQrCode: pix.pixQrCode,
            pixQrCodeBase64: pix.pixQrCodeBase64,
            expiresAt: pix.expiresAt,
          },
        });
        logAudit({ storeId, userId, action: "subscription.checkout", targetType: "Plan", targetId: plan.code });
        return reply.code(201).send({
          payment: {
            id: updated.id,
            amountCents: updated.amountCents,
            pixQrCode: updated.pixQrCode,
            pixQrCodeBase64: updated.pixQrCodeBase64,
            expiresAt: updated.expiresAt,
          },
        });
      } catch (error) {
        app.log.error({ err: error }, "falha ao gerar o pagamento PIX da assinatura");
        await prisma.subscriptionPayment.delete({ where: { id: payment.id } });
        return reply.code(502).send({ error: "não foi possível gerar o pagamento PIX, tente novamente" });
      }
    },
  );

  // Consultado pela tela de planos enquanto aguarda a confirmação do PIX.
  app.get("/api/store/subscription/payments/:id", { preHandler: app.requirePanelAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const subscription = await getStoreSubscription(request.user.storeId);
    const payment = await prisma.subscriptionPayment.findFirst({ where: { id, subscriptionId: subscription.id } });
    if (!payment) return reply.code(404).send({ error: "Pagamento não encontrado." });
    return { status: payment.status, subscription: await getSubscriptionView(request.user.storeId) };
  });

  app.post("/api/store/subscription/cancel", { preHandler: [app.requirePanelAuth, app.requireOwner, requireMfa("cancel_subscription")] }, async (request, reply) => {
    const { storeId, userId } = request.user;
    const subscription = await getStoreSubscription(storeId);
    if (subscription.status !== "ACTIVE") {
      return reply.code(409).send({ error: "só é possível cancelar uma assinatura ativa" });
    }

    await prisma.subscription.update({ where: { id: subscription.id }, data: { status: "CANCELED", canceledAt: new Date() } });
    logAudit({ storeId, userId, action: "subscription.cancel", targetType: "Subscription", targetId: subscription.id });
    return { subscription: await getSubscriptionView(storeId) };
  });
};

export default subscriptionRoutes;
