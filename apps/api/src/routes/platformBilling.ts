import type { FastifyPluginAsync, FastifyReply } from "fastify";
import { prisma, type Prisma, type Subscription, type SubscriptionPayment } from "@meucardapio/db";
import {
  errorMessages,
  COURTESY_MAX_DAYS,
  platformChangePlanSchema,
  platformGrantCourtesySchema,
  platformManualPaymentSchema,
  platformReasonSchema,
  type ManualPaymentMethod,
  type PlatformPlanOption,
  type PlatformSubscriptionPayment,
} from "@meucardapio/shared-types";
import { requirePlatformRole } from "../plugins/platformAuth";
import { platformAudit } from "../lib/platformAudit";
import { activateSubscription, getStoreSubscription } from "../lib/subscription";
import { accrueMonthlyCommission } from "../lib/partnerCommission";
import { spendProof } from "../lib/mfa";
import { clientIpOf } from "../lib/clientIp";
import { clientKey } from "../lib/clientKey";
import { ServerBusyError, sendServerBusy } from "../shared/errors";
import { DUMMY_HASH, bcryptPasswordHasher as passwordHasher } from "../shared/passwordHasher";

// COBRANÇA DA LOJA pelo back-office (14/12/2026, só ADMIN): fecha o ciclo "devendo → quitou" sem depender do Mercado Pago.
// - registrar pagamento recebido por fora (PIX direto, transferência…): grava a cobrança APROVADA e renova pela MESMA regra do PIX
//   (activateSubscription). Mexe com dinheiro: senha de novo + código por e-mail (propósito "platform_billing") e chave de idempotência;
// - trocar o plano (com período pago em curso), cancelar e desfazer o cancelamento: sempre com motivo.
// Tudo com a assinatura travada (FOR UPDATE) e a auditoria na MESMA transação.

const DAY_MS = 24 * 60 * 60 * 1000;
const PAID_AT_FUTURE_TOLERANCE_MS = 5 * 60 * 1000;
const PAID_AT_MAX_AGE_MS = 366 * DAY_MS;

const fail = (reply: FastifyReply, status: number, code: keyof typeof errorMessages) => reply.code(status).send({ error: errorMessages[code].message, code });

type PaymentRow = SubscriptionPayment & { recordedBy?: { email: string } | null };

export function paymentView(row: PaymentRow, planName: string | null = null): PlatformSubscriptionPayment {
  return {
    id: row.id,
    planCode: row.planCode,
    planName,
    status: row.status,
    amountCents: row.amountCents,
    createdAt: row.createdAt.toISOString(),
    paidAt: row.paidAt?.toISOString() ?? null,
    manual: row.manual,
    method: (row.method as ManualPaymentMethod | null) ?? null,
    reference: row.reference,
    note: row.note,
    periods: row.periods,
    recordedBy: row.recordedBy?.email ?? null,
  };
}

/** Assinatura da loja travada até o fim da transação (storeId é único: 1 linha). */
async function lockSubscription(tx: Prisma.TransactionClient, storeId: string): Promise<(Subscription & { plan: { code: string } | null }) | null> {
  await tx.$queryRaw`SELECT id FROM "Subscription" WHERE "storeId" = ${storeId} ORDER BY id FOR UPDATE`;
  return tx.subscription.findUnique({ where: { storeId }, include: { plan: { select: { code: true } } } });
}

const paidPeriodRunning = (subscription: Subscription, now: Date) =>
  subscription.status !== "TRIAL" && subscription.currentPeriodEnd !== null && subscription.currentPeriodEnd > now;

const platformBillingRoutes: FastifyPluginAsync = async (app) => {
  const adminOnly = { preHandler: [app.requirePlatformAdmin, requirePlatformRole("ADMIN")] };
  app.addHook("onSend", (_request, reply, payload, done) => {
    reply.header("Cache-Control", "no-store");
    done(null, payload);
  });

  const storeExists = async (id: string) => Boolean(await prisma.store.findUnique({ where: { id }, select: { id: true } }));

  // Planos para os formulários (inclui os desativados: a loja pode estar num plano antigo).
  app.get("/api/platform/plans", adminOnly, async () => {
    const plans = await prisma.plan.findMany({ orderBy: { position: "asc" }, select: { code: true, name: true, priceCents: true, active: true } });
    return { plans: plans satisfies PlatformPlanOption[] };
  });

  app.post("/api/platform/stores/:id/subscription/payments", { ...adminOnly, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request, reply) => {
    const parsed = platformManualPaymentSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const input = parsed.data;
    const { id: storeId } = request.params as { id: string };
    const admin = request.platformAdmin!;
    if (!(await storeExists(storeId))) return reply.code(404).send({ error: "loja não encontrada" });

    const subscription = await getStoreSubscription(storeId); // loja sem linha de assinatura (teste "virtual") ganha a sua aqui
    const key = { subscriptionId_idempotencyKey: { subscriptionId: subscription.id, idempotencyKey: input.idempotencyKey } };
    const include = { recordedBy: { select: { email: true } } } as const;
    // Repetição da MESMA chave: devolve o que já foi gravado, sem novo comprovante e sem renovar de novo.
    const already = await prisma.subscriptionPayment.findUnique({ where: key, include });
    if (already) return reply.code(200).send({ payment: paymentView(already), idempotent: true });

    const now = new Date();
    const paidAt = new Date(input.paidAt);
    if (paidAt.getTime() > now.getTime() + PAID_AT_FUTURE_TOLERANCE_MS || paidAt.getTime() < now.getTime() - PAID_AT_MAX_AGE_MS) {
      return fail(reply, 400, "PAID_AT_INVALID");
    }
    const plan = await prisma.plan.findUnique({ where: { code: input.planCode } });
    if (!plan || (!plan.active && plan.id !== subscription.planId)) return fail(reply, 422, "PLAN_NOT_AVAILABLE");

    // Reautenticação: senha de novo + comprovante de uso único do código por e-mail.
    const adminRow = await prisma.platformAdmin.findUnique({ where: { id: admin.id }, select: { passwordHash: true } });
    let passwordOk: boolean;
    try {
      passwordOk = await passwordHasher.verify(input.password, adminRow?.passwordHash ?? DUMMY_HASH, clientKey(clientIpOf(request)));
    } catch (error) {
      if (error instanceof ServerBusyError) return sendServerBusy(reply);
      throw error;
    }
    if (!passwordOk) return reply.code(403).send({ error: "Senha incorreta.", code: "REAUTH_FAILED" });
    const challengeId = request.headers["x-mfa-challenge"];
    if (typeof challengeId !== "string" || !(await spendProof(admin.id, challengeId, "platform_billing"))) {
      return reply.code(403).send({ error: "Confirmação de segurança necessária.", code: "MFA_REQUIRED", purpose: "platform_billing" });
    }

    try {
      const result = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Subscription" WHERE "id" = ${subscription.id} FOR UPDATE`;
        const created = await tx.subscriptionPayment.create({
          data: {
            subscriptionId: subscription.id,
            planCode: plan.code,
            status: "APROVADO",
            amountCents: input.amountCents,
            paidAt,
            manual: true,
            method: input.method,
            reference: input.reference ?? null,
            note: input.note,
            periods: input.periods,
            recordedById: admin.id,
            idempotencyKey: input.idempotencyKey,
          },
          include,
        });
        const renewed = await activateSubscription({ subscriptionId: subscription.id, planCode: plan.code, now, periods: input.periods }, tx);
        const commission = await accrueMonthlyCommission(tx, created.id); // parte do parceiro da loja (lib/partnerCommission)
        await platformAudit(
          {
            adminId: admin.id,
            storeId,
            action: "subscription.manual_payment",
            reason: input.note,
            metadata: {
              paymentId: created.id, planCode: plan.code, amountCents: input.amountCents, periods: input.periods, method: input.method,
              paidAt: paidAt.toISOString(), currentPeriodEnd: renewed.currentPeriodEnd?.toISOString() ?? null,
              partnerCommissionCents: commission?.amountCents ?? null,
            },
          },
          tx,
        );
        return { created, currentPeriodEnd: renewed.currentPeriodEnd };
      });
      return reply.code(201).send({ payment: paymentView(result.created, plan.name), currentPeriodEnd: result.currentPeriodEnd });
    } catch (error) {
      if ((error as { code?: string })?.code === "P2002") {
        const existing = await prisma.subscriptionPayment.findUnique({ where: key, include });
        if (existing) return reply.code(200).send({ payment: paymentView(existing), idempotent: true });
      }
      throw error;
    }
  });

  app.post("/api/platform/stores/:id/subscription/plan", adminOnly, async (request, reply) => {
    const parsed = platformChangePlanSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const { id: storeId } = request.params as { id: string };
    if (!(await storeExists(storeId))) return reply.code(404).send({ error: "loja não encontrada" });
    const plan = await prisma.plan.findUnique({ where: { code: parsed.data.planCode } });
    if (!plan || !plan.active) return fail(reply, 422, "PLAN_NOT_AVAILABLE");

    const outcome = await prisma.$transaction(async (tx) => {
      const subscription = await lockSubscription(tx, storeId);
      if (!subscription || !paidPeriodRunning(subscription, new Date())) return "NO_PAID_PERIOD" as const;
      if (subscription.planId === plan.id) return "SAME_PLAN" as const;
      await tx.subscription.update({ where: { id: subscription.id }, data: { planId: plan.id } });
      await platformAudit(
        { adminId: request.platformAdmin!.id, storeId, action: "subscription.change_plan", reason: parsed.data.reason, metadata: { from: subscription.plan?.code ?? null, to: plan.code } },
        tx,
      );
      return "OK" as const;
    });
    if (outcome === "NO_PAID_PERIOD") return fail(reply, 409, "NO_PAID_PERIOD");
    if (outcome === "SAME_PLAN") return fail(reply, 409, "SAME_PLAN");
    return { ok: true, planCode: plan.code };
  });

  // CORTESIA (15/12/2026, só ADMIN): a loja fica no plano escolhido, sem cobrança, até a data escolhida (teste ou ativa).
  // Não registra pagamento (não gera comissão de parceiro). Nunca encurta um período já pago. Senha + código por e-mail.
  app.post("/api/platform/stores/:id/subscription/courtesy", { ...adminOnly, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request, reply) => {
    const parsed = platformGrantCourtesySchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const input = parsed.data;
    const { id: storeId } = request.params as { id: string };
    const admin = request.platformAdmin!;
    if (!(await storeExists(storeId))) return reply.code(404).send({ error: "loja não encontrada" });

    const now = new Date();
    const until = new Date(input.until);
    if (until.getTime() <= now.getTime() || until.getTime() > now.getTime() + COURTESY_MAX_DAYS * DAY_MS) return fail(reply, 400, "COURTESY_UNTIL_INVALID");
    const plan = await prisma.plan.findUnique({ where: { code: input.planCode } });
    if (!plan || !plan.active) return fail(reply, 422, "PLAN_NOT_AVAILABLE");

    const adminRow = await prisma.platformAdmin.findUnique({ where: { id: admin.id }, select: { passwordHash: true } });
    let passwordOk: boolean;
    try {
      passwordOk = await passwordHasher.verify(input.password, adminRow?.passwordHash ?? DUMMY_HASH, clientKey(clientIpOf(request)));
    } catch (error) {
      if (error instanceof ServerBusyError) return sendServerBusy(reply);
      throw error;
    }
    if (!passwordOk) return reply.code(403).send({ error: "Senha incorreta.", code: "REAUTH_FAILED" });
    const challengeId = request.headers["x-mfa-challenge"];
    if (typeof challengeId !== "string" || !(await spendProof(admin.id, challengeId, "platform_billing"))) {
      return reply.code(403).send({ error: "Confirmação de segurança necessária.", code: "MFA_REQUIRED", purpose: "platform_billing" });
    }

    await getStoreSubscription(storeId); // loja sem linha de assinatura ganha a sua aqui
    const outcome = await prisma.$transaction(async (tx) => {
      const subscription = await lockSubscription(tx, storeId);
      if (!subscription) return { error: "COURTESY_UNTIL_INVALID" as const };
      if (paidPeriodRunning(subscription, now) && subscription.currentPeriodEnd! >= until) return { error: "COURTESY_UNTIL_INVALID" as const };
      await tx.subscription.update({ where: { id: subscription.id }, data: { status: "ACTIVE", planId: plan.id, canceledAt: null, currentPeriodEnd: until } });
      await platformAudit(
        {
          adminId: admin.id,
          storeId,
          action: "subscription.courtesy",
          reason: input.reason,
          metadata: {
            fromPlan: subscription.plan?.code ?? null, fromStatus: subscription.status, fromPeriodEnd: subscription.currentPeriodEnd?.toISOString() ?? null,
            planCode: plan.code, until: until.toISOString(),
          },
        },
        tx,
      );
      return { error: null };
    });
    if (outcome.error) return fail(reply, 409, outcome.error);
    return { ok: true, planCode: plan.code, currentPeriodEnd: until.toISOString() };
  });

  app.post("/api/platform/stores/:id/subscription/cancel", adminOnly, async (request, reply) => {
    const parsed = platformReasonSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const { id: storeId } = request.params as { id: string };
    if (!(await storeExists(storeId))) return reply.code(404).send({ error: "loja não encontrada" });

    const done = await prisma.$transaction(async (tx) => {
      const subscription = await lockSubscription(tx, storeId);
      if (!subscription || subscription.status !== "ACTIVE") return false;
      // Igual ao cancelamento feito pela loja: o período pago continua até o fim; depois, Consulta e Suspensão.
      await tx.subscription.update({ where: { id: subscription.id }, data: { status: "CANCELED", canceledAt: new Date() } });
      await platformAudit({ adminId: request.platformAdmin!.id, storeId, action: "subscription.cancel_by_platform", reason: parsed.data.reason }, tx);
      return true;
    });
    if (!done) return fail(reply, 409, "SUBSCRIPTION_NOT_ACTIVE");
    return { ok: true };
  });

  app.post("/api/platform/stores/:id/subscription/resume", adminOnly, async (request, reply) => {
    const parsed = platformReasonSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const { id: storeId } = request.params as { id: string };
    if (!(await storeExists(storeId))) return reply.code(404).send({ error: "loja não encontrada" });

    const outcome = await prisma.$transaction(async (tx) => {
      const subscription = await lockSubscription(tx, storeId);
      if (!subscription || subscription.status !== "CANCELED") return "SUBSCRIPTION_NOT_CANCELED" as const;
      if (!paidPeriodRunning(subscription, new Date())) return "PAID_PERIOD_OVER" as const;
      await tx.subscription.update({ where: { id: subscription.id }, data: { status: "ACTIVE", canceledAt: null } });
      await platformAudit({ adminId: request.platformAdmin!.id, storeId, action: "subscription.resume", reason: parsed.data.reason }, tx);
      return "OK" as const;
    });
    if (outcome !== "OK") return fail(reply, 409, outcome);
    return { ok: true };
  });
};

export default platformBillingRoutes;
