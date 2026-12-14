import type { FastifyPluginAsync } from "fastify";
import { panelRoleSchema, platformBusinessAccountsQuerySchema, platformBusinessQuerySchema } from "@meucardapio/shared-types";
import { prisma } from "@meucardapio/db";
import { requirePlatformRole } from "../plugins/platformAuth";
import { platformAudit } from "../lib/platformAudit";
import { DEFAULT_STORE_TIMEZONE } from "../lib/storeTime";
import { TRIAL_PLAN_CODE, trialDays } from "../lib/subscription";
import { buildAccountsPage, buildBusinessOverview, type BusinessInput } from "../lib/business/platformBusiness";

// GESTÃO DA PLATAFORMA (/plataforma/gestao): clientes por situação, receita, taxas e estimativas. Só a equipe ADMIN (dinheiro do
// SaaS); SUPPORT recebe 403. As contas são feitas em memória sobre TODAS as lojas (lib/business/platformBusiness.ts): simples e
// exato enquanto a base é pequena. Passando de alguns milhares de lojas, levar a classificação para SQL (a regra é a de `phaseOf`).

const REFUND_MONTHS = 13;

async function loadBusinessInput(now: Date, dueDays: number): Promise<BusinessInput> {
  const refundSince = new Date(now.getTime() - REFUND_MONTHS * 31 * 24 * 60 * 60 * 1000);
  const [stores, plans, approved, refunded] = await Promise.all([
    prisma.store.findMany({
      select: {
        id: true,
        name: true,
        slug: true,
        createdAt: true,
        whatsapp: true,
        platformSuspendedAt: true,
        users: { where: { role: panelRoleSchema.enum.OWNER }, select: { email: true }, orderBy: { createdAt: "asc" }, take: 1 },
        subscription: { select: { status: true, trialEndsAt: true, currentPeriodEnd: true, plan: { select: { code: true, name: true, priceCents: true } } } },
      },
    }),
    prisma.plan.findMany({ orderBy: [{ position: "asc" }, { priceCents: "asc" }], select: { code: true, name: true, priceCents: true, active: true } }),
    prisma.subscriptionPayment.findMany({
      where: { status: "APROVADO" },
      select: { amountCents: true, createdAt: true, paidAt: true, subscription: { select: { storeId: true } } },
    }),
    prisma.subscriptionPayment.findMany({
      where: { status: { in: ["REEMBOLSADO", "CONTESTADO"] }, createdAt: { gte: refundSince } },
      select: { amountCents: true, createdAt: true, paidAt: true, subscription: { select: { storeId: true } } },
    }),
  ]);
  // O mês conta por QUANDO O DINHEIRO ENTROU (`paidAt`: aprovação do MP ou data do pagamento manual); sem ela, a criação da cobrança.
  const payment = (row: { amountCents: number; createdAt: Date; paidAt: Date | null; subscription: { storeId: string } }) => ({
    storeId: row.subscription.storeId,
    amountCents: row.amountCents,
    createdAt: row.paidAt ?? row.createdAt,
  });
  return {
    now,
    timeZone: DEFAULT_STORE_TIMEZONE,
    dueDays,
    trialDays: trialDays(),
    trialPlanCode: TRIAL_PLAN_CODE,
    stores: stores.map((store) => ({
      id: store.id,
      name: store.name,
      slug: store.slug,
      createdAt: store.createdAt,
      whatsapp: store.whatsapp,
      ownerEmail: store.users[0]?.email ?? null,
      manualSuspended: store.platformSuspendedAt !== null,
      subscription: store.subscription,
    })),
    plans,
    approved: approved.map(payment),
    refunded: refunded.map(payment),
  };
}

const platformBusinessRoutes: FastifyPluginAsync = async (app) => {
  const adminOnly = { preHandler: [app.requirePlatformAdmin, requirePlatformRole("ADMIN")] };

  app.get("/api/platform/business", adminOnly, async (request, reply) => {
    const parsed = platformBusinessQuerySchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    await platformAudit({ adminId: request.platformAdmin!.id, action: "business.view", metadata: { dueDays: parsed.data.dueDays } });
    reply.header("cache-control", "no-store");
    return buildBusinessOverview(await loadBusinessInput(new Date(), parsed.data.dueDays));
  });

  app.get("/api/platform/business/accounts", adminOnly, async (request, reply) => {
    const parsed = platformBusinessAccountsQuerySchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const { group, dueDays, q, page, pageSize } = parsed.data;
    await platformAudit({ adminId: request.platformAdmin!.id, action: "business.accounts", metadata: { group, hasQuery: Boolean(q), page } });
    reply.header("cache-control", "no-store");
    return buildAccountsPage(await loadBusinessInput(new Date(), dueDays), { group, q, page, pageSize });
  });
};

export default platformBusinessRoutes;
