import { randomInt } from "node:crypto";
import type { FastifyPluginAsync, FastifyReply } from "fastify";
import { prisma, type ImplementationPayment, type PartnerCommission, type PartnerPayout, type Prisma } from "@meucardapio/db";
import {
  brPhoneDigits,
  errorMessages,
  platformImplementationPaymentSchema,
  platformPartnerAccessSchema,
  platformPartnerCreateSchema,
  platformPartnerPayoutSchema,
  platformPartnerRevokeSchema,
  platformPartnerStatusSchema,
  platformPartnerUpdateSchema,
  platformStorePartnerSchema,
  type ManualPaymentMethod,
  type PartnerCommissionStatus,
  type PartnerLinkSource,
  type PlatformImplementationPayment,
  type PlatformPartnerCommission,
  type PlatformPartnerDetail,
  type PlatformPartnerList,
  type PlatformPartnerPayout,
  type PlatformPartnerSummary,
  type PlatformStorePartner,
} from "@meucardapio/shared-types";
import { requirePlatformRole } from "../plugins/platformAuth";
import { platformAudit } from "../lib/platformAudit";
import { confirmPlatformIdentity } from "../lib/platformReauth";
import { accrueImplementationCommission } from "../lib/partnerCommission";
import { partnerReferralUrl } from "../lib/partnerReferral";
import { issuePartnerLink, partnerPortalView, sendPartnerLink } from "../lib/partnerPortalAccess";

// PARCEIROS (/plataforma/parceiros, só ADMIN, 14/12/2026): vendedores que trazem lojas e ganham comissão (lib/partnerCommission).
// - cadastro do parceiro (com o código do link de indicação, que não muda depois), editar, desativar (fecha o link) e reativar;
// - vincular uma loja a um parceiro, trocar ou tirar (vale para o dinheiro que entrar depois);
// - registrar a TAXA DE IMPLEMENTAÇÃO recebida de uma loja (gera a comissão dela);
// - registrar o PAGAMENTO AO PARCEIRO: quita as comissões em aberto até uma data, conferindo o total que a pessoa revisou.
// Toda mudança pede a senha de quem faz + código por e-mail ("platform_partner"; a implementação, como o pagamento manual, "platform_billing")
// e fica na auditoria, na MESMA transação.
// - acesso ao PORTAL do parceiro (/parceiro): mandar o convite (ou um link de senha nova) e tirar o acesso.

const DAY_MS = 24 * 60 * 60 * 1000;
const PAID_AT_FUTURE_TOLERANCE_MS = 5 * 60 * 1000;
const PAID_AT_MAX_AGE_MS = 366 * DAY_MS;
/** Comissões já pagas ou canceladas mostradas na ficha (as em aberto vêm todas). */
const SETTLED_SHOWN = 100;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sem 0/O e 1/I: o código é ditado por telefone

type ErrorCode = keyof typeof errorMessages;
type Extra = Record<string, unknown>;
const fail = (reply: FastifyReply, status: number, code: ErrorCode, extra: Extra = {}) => reply.code(status).send({ error: errorMessages[code].message, code, ...extra });

/** Recusa decidida DENTRO da transação: desfaz tudo e vira a resposta. */
class PartnerRefusal extends Error {
  constructor(readonly status: number, readonly code: ErrorCode, readonly extra: Record<string, unknown> = {}) {
    super(code);
  }
}

const uniqueTarget = (error: unknown): string | null => {
  const e = error as { code?: string; meta?: { target?: string[] | string } };
  if (e?.code !== "P2002") return null;
  const target = e.meta?.target;
  return Array.isArray(target) ? target.join(",") : (target ?? "");
};

/** Código a partir do nome: "Maria Souza" → "MARIA-7K3P". Sem acento, até 10 letras do primeiro nome + 4 sorteadas. */
export function suggestPartnerCode(name: string): string {
  const first = name.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9 ]/g, "").trim().split(/\s+/)[0] ?? "";
  const head = (first.length >= 2 ? first : "PARCEIRO").slice(0, 10);
  const tail = Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
  return `${head}-${tail}`;
}

const paidAtProblem = (paidAt: Date, now: Date) =>
  paidAt.getTime() > now.getTime() + PAID_AT_FUTURE_TOLERANCE_MS || paidAt.getTime() < now.getTime() - PAID_AT_MAX_AGE_MS;

const commissionStatus = (row: Pick<PartnerCommission, "payoutId" | "canceledAt">): PartnerCommissionStatus =>
  row.canceledAt ? "canceled" : row.payoutId ? "paid" : "pending";

function commissionView(row: PartnerCommission & { store: { name: string } | null }): PlatformPartnerCommission {
  return {
    id: row.id,
    kind: row.kind,
    status: commissionStatus(row),
    storeId: row.storeId,
    storeName: row.store?.name ?? null,
    baseCents: row.baseCents,
    rateBps: row.rateBps,
    amountCents: row.amountCents,
    earnedAt: row.earnedAt.toISOString(),
    payoutId: row.payoutId,
    cancelReason: row.cancelReason,
  };
}

function payoutView(row: PartnerPayout & { recordedBy: { email: string } | null; _count: { commissions: number } }): PlatformPartnerPayout {
  return {
    id: row.id,
    amountCents: row.amountCents,
    method: row.method as ManualPaymentMethod,
    paidAt: row.paidAt.toISOString(),
    reference: row.reference,
    note: row.note,
    recordedBy: row.recordedBy?.email ?? null,
    commissionCount: row._count.commissions,
  };
}

function implementationView(
  row: ImplementationPayment & { recordedBy: { email: string } | null; partnerCommission: { amountCents: number } | null },
): PlatformImplementationPayment {
  return {
    id: row.id,
    amountCents: row.amountCents,
    method: row.method as ManualPaymentMethod,
    paidAt: row.paidAt.toISOString(),
    reference: row.reference,
    note: row.note,
    recordedBy: row.recordedBy?.email ?? null,
    commissionCents: row.partnerCommission?.amountCents ?? null,
  };
}

const PENDING = { payoutId: null, canceledAt: null } as const;

async function summaries(where: Prisma.PartnerWhereInput = {}): Promise<PlatformPartnerSummary[]> {
  const partners = await prisma.partner.findMany({ where, orderBy: [{ disabledAt: { sort: "asc", nulls: "first" } }, { name: "asc" }], include: { _count: { select: { stores: true } } } });
  const ids = partners.map((p) => p.id);
  const [pending, paid] = await Promise.all([
    prisma.partnerCommission.groupBy({ by: ["partnerId"], where: { partnerId: { in: ids }, ...PENDING }, _sum: { amountCents: true } }),
    prisma.partnerPayout.groupBy({ by: ["partnerId"], where: { partnerId: { in: ids } }, _sum: { amountCents: true } }),
  ]);
  const sum = (rows: { partnerId: string; _sum: { amountCents: number | null } }[], id: string) => rows.find((r) => r.partnerId === id)?._sum.amountCents ?? 0;
  return partners.map((p) => ({
    id: p.id,
    name: p.name,
    email: p.email,
    code: p.code,
    disabled: Boolean(p.disabledAt),
    createdAt: p.createdAt.toISOString(),
    storeCount: p._count.stores,
    pendingCents: sum(pending, p.id),
    paidCents: sum(paid, p.id),
  }));
}

const platformPartnersRoutes: FastifyPluginAsync = async (app) => {
  const adminOnly = { preHandler: [app.requirePlatformAdmin, requirePlatformRole("ADMIN")] };
  const adminWrite = { ...adminOnly, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } };
  app.addHook("onSend", (_request, reply, payload, done) => {
    reply.header("Cache-Control", "no-store");
    done(null, payload);
  });

  const refusal = (reply: FastifyReply, error: unknown) => {
    if (error instanceof PartnerRefusal) return fail(reply, error.status, error.code, error.extra);
    throw error;
  };

  // ───────────── Parceiros ─────────────

  app.get("/api/platform/partners", adminOnly, async (): Promise<PlatformPartnerList> => ({ partners: await summaries() }));

  app.post("/api/platform/partners", adminWrite, async (request, reply) => {
    const parsed = platformPartnerCreateSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const { password, code: chosen, ...fields } = parsed.data;
    if (await prisma.partner.findUnique({ where: { email: fields.email }, select: { id: true } })) return fail(reply, 409, "PARTNER_EMAIL_TAKEN");
    if (chosen && (await prisma.partner.findUnique({ where: { code: chosen }, select: { id: true } }))) return fail(reply, 409, "PARTNER_CODE_TAKEN");
    if (!(await confirmPlatformIdentity(request, reply, password, "platform_partner"))) return reply;

    const admin = request.platformAdmin!;
    // Código sorteado colidiu (raro): sorteia de novo. Código escolhido pela pessoa que colidiu na corrida: recusa.
    for (let attempt = 0; ; attempt++) {
      const code = chosen ?? suggestPartnerCode(fields.name);
      try {
        const created = await prisma.$transaction(async (tx) => {
          const partner = await tx.partner.create({
            data: { name: fields.name, email: fields.email, phone: brPhoneDigits(fields.phone), pixKey: fields.pixKey ?? null, note: fields.note ?? null, code },
          });
          await platformAudit({ adminId: admin.id, action: "partner.create", metadata: { partnerId: partner.id, name: partner.name, code } }, tx);
          return partner;
        });
        const [summary] = await summaries({ id: created.id });
        return reply.code(201).send({ partner: summary });
      } catch (error) {
        const target = uniqueTarget(error);
        if (target === null) throw error;
        if (target.includes("email")) return fail(reply, 409, "PARTNER_EMAIL_TAKEN");
        if (chosen || attempt >= 4) return fail(reply, 409, "PARTNER_CODE_TAKEN");
      }
    }
  });

  app.get("/api/platform/partners/:id", adminOnly, async (request, reply) => {
    const { id } = request.params as { id: string };
    const partner = await prisma.partner.findUnique({
      where: { id },
      include: { passwordLinks: { where: { usedAt: null }, orderBy: { createdAt: "desc" }, take: 1, select: { expiresAt: true, usedAt: true, purpose: true } } },
    });
    if (!partner) return fail(reply, 404, "PARTNER_NOT_FOUND");
    const commissionInclude = { store: { select: { name: true } } } as const;
    const [stores, pending, settled, payouts, paid] = await Promise.all([
      prisma.store.findMany({
        where: { partnerId: id },
        orderBy: { partnerLinkedAt: "desc" },
        select: { id: true, name: true, slug: true, partnerLinkedAt: true, partnerSource: true, subscription: { select: { status: true, plan: { select: { name: true } } } } },
      }),
      prisma.partnerCommission.findMany({ where: { partnerId: id, ...PENDING }, orderBy: [{ earnedAt: "desc" }, { id: "desc" }], include: commissionInclude }),
      prisma.partnerCommission.findMany({
        where: { partnerId: id, OR: [{ payoutId: { not: null } }, { canceledAt: { not: null } }] },
        orderBy: [{ earnedAt: "desc" }, { id: "desc" }],
        take: SETTLED_SHOWN,
        include: commissionInclude,
      }),
      prisma.partnerPayout.findMany({
        where: { partnerId: id },
        orderBy: [{ paidAt: "desc" }, { id: "desc" }],
        include: { recordedBy: { select: { email: true } }, _count: { select: { commissions: true } } },
      }),
      prisma.partnerPayout.aggregate({ where: { partnerId: id }, _sum: { amountCents: true } }),
    ]);
    // Abriu a ficha (com a chave Pix): fica na auditoria ANTES de o dado sair (RN-BKO-03).
    await platformAudit({ adminId: request.platformAdmin!.id, action: "partner.view", metadata: { partnerId: id, name: partner.name } });
    const body: PlatformPartnerDetail = {
      partner: {
        id: partner.id,
        name: partner.name,
        email: partner.email,
        phone: partner.phone,
        pixKey: partner.pixKey,
        note: partner.note,
        code: partner.code,
        disabledAt: partner.disabledAt?.toISOString() ?? null,
        createdAt: partner.createdAt.toISOString(),
        referralUrl: partnerReferralUrl(partner.code),
      },
      stores: stores.map((s) => ({
        id: s.id,
        name: s.name,
        slug: s.slug,
        linkedAt: s.partnerLinkedAt?.toISOString() ?? null,
        source: (s.partnerSource as PartnerLinkSource | null) ?? null,
        planName: s.subscription?.plan?.name ?? null,
        subscriptionStatus: s.subscription?.status ?? null,
      })),
      commissions: [...pending, ...settled].map(commissionView).sort((a, b) => b.earnedAt.localeCompare(a.earnedAt) || b.id.localeCompare(a.id)),
      payouts: payouts.map(payoutView),
      totals: { pendingCents: pending.reduce((total, c) => total + c.amountCents, 0), paidCents: paid._sum.amountCents ?? 0 },
      portal: partnerPortalView(partner, new Date()),
    };
    return body;
  });

  app.post("/api/platform/partners/:id/update", adminWrite, async (request, reply) => {
    const parsed = platformPartnerUpdateSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const { id } = request.params as { id: string };
    const { password, ...fields } = parsed.data;
    const current = await prisma.partner.findUnique({ where: { id } });
    if (!current) return fail(reply, 404, "PARTNER_NOT_FOUND");
    const clash = await prisma.partner.findUnique({ where: { email: fields.email }, select: { id: true } });
    if (clash && clash.id !== id) return fail(reply, 409, "PARTNER_EMAIL_TAKEN");
    if (!(await confirmPlatformIdentity(request, reply, password, "platform_partner"))) return reply;

    const next = { name: fields.name, email: fields.email, phone: brPhoneDigits(fields.phone), pixKey: fields.pixKey ?? null, note: fields.note ?? null };
    const changed = (Object.keys(next) as (keyof typeof next)[]).filter((key) => (current[key] ?? null) !== next[key]);
    try {
      await prisma.$transaction(async (tx) => {
        // E-mail novo = login novo no portal: as sessões abertas caem.
        await tx.partner.update({ where: { id }, data: { ...next, ...(next.email !== current.email ? { tokenVersion: { increment: 1 } } : {}) } });
        // Só QUAIS campos mudaram (a chave Pix nova não vai para a auditoria; quem precisa, abre a ficha).
        await platformAudit({ adminId: request.platformAdmin!.id, action: "partner.update", metadata: { partnerId: id, name: next.name, changed: changed.join(",") } }, tx);
      });
    } catch (error) {
      if (uniqueTarget(error)?.includes("email")) return fail(reply, 409, "PARTNER_EMAIL_TAKEN");
      throw error;
    }
    const [summary] = await summaries({ id });
    return { partner: summary };
  });

  for (const action of ["disable", "enable"] as const) {
    app.post(`/api/platform/partners/:id/${action}`, adminWrite, async (request, reply) => {
      const parsed = platformPartnerStatusSchema.safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
      const { id } = request.params as { id: string };
      const current = await prisma.partner.findUnique({ where: { id }, select: { name: true, disabledAt: true } });
      if (!current) return fail(reply, 404, "PARTNER_NOT_FOUND");
      if (action === "disable" && current.disabledAt) return fail(reply, 409, "PARTNER_ALREADY_DISABLED");
      if (action === "enable" && !current.disabledAt) return fail(reply, 409, "PARTNER_NOT_DISABLED");
      if (!(await confirmPlatformIdentity(request, reply, parsed.data.password, "platform_partner"))) return reply;
      try {
        await prisma.$transaction(async (tx) => {
          // Condicional: dois cliques ao mesmo tempo mudam uma vez só.
          const moved = await tx.partner.updateMany({
            where: { id, disabledAt: action === "disable" ? null : { not: null } },
            data: { disabledAt: action === "disable" ? new Date() : null },
          });
          if (moved.count !== 1) throw new PartnerRefusal(409, action === "disable" ? "PARTNER_ALREADY_DISABLED" : "PARTNER_NOT_DISABLED");
          await platformAudit(
            { adminId: request.platformAdmin!.id, action: action === "disable" ? "partner.disable" : "partner.enable", reason: parsed.data.reason, metadata: { partnerId: id, name: current.name } },
            tx,
          );
        });
      } catch (error) {
        return refusal(reply, error);
      }
      return { ok: true };
    });
  }

  // ───────────── Acesso ao portal do parceiro ─────────────

  // Convite (sem senha ainda) ou link de senha nova (já tem acesso). O link anterior, se houver, deixa de valer.
  app.post("/api/platform/partners/:id/portal-access", adminWrite, async (request, reply) => {
    const parsed = platformPartnerAccessSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const { id } = request.params as { id: string };
    const partner = await prisma.partner.findUnique({ where: { id }, select: { name: true, email: true, passwordHash: true } });
    if (!partner) return fail(reply, 404, "PARTNER_NOT_FOUND");
    if (!(await confirmPlatformIdentity(request, reply, parsed.data.password, "platform_partner"))) return reply;
    const purpose = partner.passwordHash ? "reset" : "invite";
    const { token, expiresAt } = await prisma.$transaction(async (tx) => {
      const link = await issuePartnerLink(tx, id, purpose, new Date());
      await platformAudit({ adminId: request.platformAdmin!.id, action: "partner.portal_access", metadata: { partnerId: id, name: partner.name, purpose } }, tx);
      return link;
    });
    return { purpose, expiresAt: expiresAt.toISOString(), emailSent: await sendPartnerLink(partner.email, token, purpose) };
  });

  // Tirar o acesso: apaga a senha e os links e derruba as sessões. O parceiro continua (comissões e pagamentos seguem); a equipe pode
  // mandar um convite novo depois.
  app.post("/api/platform/partners/:id/portal-revoke", adminWrite, async (request, reply) => {
    const parsed = platformPartnerRevokeSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const { id } = request.params as { id: string };
    const now = new Date();
    const hasAccess = { OR: [{ passwordHash: { not: null } }, { passwordLinks: { some: { usedAt: null, expiresAt: { gt: now } } } }] };
    const partner = await prisma.partner.findUnique({ where: { id }, select: { name: true } });
    if (!partner) return fail(reply, 404, "PARTNER_NOT_FOUND");
    if (!(await prisma.partner.count({ where: { id, ...hasAccess } }))) return fail(reply, 409, "PARTNER_PORTAL_NO_ACCESS");
    if (!(await confirmPlatformIdentity(request, reply, parsed.data.password, "platform_partner"))) return reply;
    try {
      await prisma.$transaction(async (tx) => {
        // Condicional: dois cliques ao mesmo tempo tiram uma vez só.
        const moved = await tx.partner.updateMany({ where: { id, ...hasAccess }, data: { passwordHash: null, tokenVersion: { increment: 1 } } });
        if (moved.count !== 1) throw new PartnerRefusal(409, "PARTNER_PORTAL_NO_ACCESS");
        await tx.partnerPasswordLink.deleteMany({ where: { partnerId: id, usedAt: null } });
        await platformAudit({ adminId: request.platformAdmin!.id, action: "partner.portal_revoke", reason: parsed.data.reason, metadata: { partnerId: id, name: partner.name } }, tx);
      });
    } catch (error) {
      return refusal(reply, error);
    }
    return { ok: true };
  });

  app.post("/api/platform/partners/:id/payouts", adminWrite, async (request, reply) => {
    const parsed = platformPartnerPayoutSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const { id: partnerId } = request.params as { id: string };
    const input = parsed.data;
    const partner = await prisma.partner.findUnique({ where: { id: partnerId }, select: { name: true } });
    if (!partner) return fail(reply, 404, "PARTNER_NOT_FOUND");
    const key = { partnerId_idempotencyKey: { partnerId, idempotencyKey: input.idempotencyKey } };
    const include = { recordedBy: { select: { email: true } }, _count: { select: { commissions: true } } } as const;
    // Repetição da MESMA chave (clique duplo, rede caiu): devolve o pagamento já gravado.
    const already = await prisma.partnerPayout.findUnique({ where: key, include });
    if (already) return reply.code(200).send({ payout: payoutView(already), idempotent: true });
    const now = new Date();
    const paidAt = new Date(input.paidAt);
    if (paidAtProblem(paidAt, now)) return fail(reply, 400, "PAID_AT_INVALID");
    const until = new Date(input.until);
    if (!(await confirmPlatformIdentity(request, reply, input.password, "platform_partner"))) return reply;

    try {
      const payout = await prisma.$transaction(async (tx) => {
        // Trava as comissões em aberto (mesma ordem sempre): um estorno que chega agora espera e vira estorno negativo, nunca some.
        const rows = await tx.$queryRaw<{ id: string; amountCents: number }[]>`
          SELECT "id", "amountCents" FROM "PartnerCommission"
          WHERE "partnerId" = ${partnerId} AND "payoutId" IS NULL AND "canceledAt" IS NULL AND "earnedAt" <= ${until}
          ORDER BY "id" FOR UPDATE`;
        const total = rows.reduce((sum, row) => sum + row.amountCents, 0);
        // `details.currentCents`: o total de agora, para a tela mostrar e pedir a confirmação de novo.
        if (total <= 0) throw new PartnerRefusal(409, "PARTNER_NOTHING_TO_PAY", { details: { currentCents: total } });
        if (total !== input.expectedCents) throw new PartnerRefusal(409, "PARTNER_PAYOUT_CHANGED", { details: { currentCents: total } });
        const created = await tx.partnerPayout.create({
          data: {
            partnerId, amountCents: total, method: input.method, paidAt, reference: input.reference ?? null, note: input.note ?? null,
            recordedById: request.platformAdmin!.id, idempotencyKey: input.idempotencyKey,
          },
        });
        await tx.partnerCommission.updateMany({ where: { id: { in: rows.map((row) => row.id) }, payoutId: null }, data: { payoutId: created.id } });
        await platformAudit(
          {
            adminId: request.platformAdmin!.id,
            action: "partner.payout",
            reason: input.note ?? null,
            metadata: { partnerId, name: partner.name, payoutId: created.id, amountCents: total, commissions: rows.length, method: input.method, paidAt: paidAt.toISOString(), until: until.toISOString() },
          },
          tx,
        );
        return tx.partnerPayout.findUniqueOrThrow({ where: { id: created.id }, include });
      });
      return reply.code(201).send({ payout: payoutView(payout) });
    } catch (error) {
      if (uniqueTarget(error) !== null) {
        const existing = await prisma.partnerPayout.findUnique({ where: key, include });
        if (existing) return reply.code(200).send({ payout: payoutView(existing), idempotent: true });
      }
      return refusal(reply, error);
    }
  });

  // ───────────── Ficha da loja: parceiro e implementação ─────────────

  app.get("/api/platform/stores/:id/partner", adminOnly, async (request, reply) => {
    const { id } = request.params as { id: string };
    const store = await prisma.store.findUnique({
      where: { id },
      select: { partnerLinkedAt: true, partnerSource: true, partner: { select: { id: true, name: true, code: true, disabledAt: true } } },
    });
    if (!store) return reply.code(404).send({ error: "Loja não encontrada." });
    const [implementationPayments, commissions] = await Promise.all([
      prisma.implementationPayment.findMany({
        where: { storeId: id },
        orderBy: [{ paidAt: "desc" }, { id: "desc" }],
        include: { recordedBy: { select: { email: true } }, partnerCommission: { select: { amountCents: true } } },
      }),
      prisma.partnerCommission.findMany({ where: { storeId: id }, orderBy: [{ earnedAt: "desc" }, { id: "desc" }], take: SETTLED_SHOWN, include: { store: { select: { name: true } } } }),
    ]);
    const body: PlatformStorePartner = {
      partner: store.partner ? { id: store.partner.id, name: store.partner.name, code: store.partner.code, disabled: Boolean(store.partner.disabledAt) } : null,
      linkedAt: store.partnerLinkedAt?.toISOString() ?? null,
      source: (store.partnerSource as PartnerLinkSource | null) ?? null,
      implementationPayments: implementationPayments.map(implementationView),
      commissions: commissions.map(commissionView),
    };
    return body;
  });

  app.post("/api/platform/stores/:id/partner", adminWrite, async (request, reply) => {
    const parsed = platformStorePartnerSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const { id: storeId } = request.params as { id: string };
    const { partnerId, reason, password } = parsed.data;
    const store = await prisma.store.findUnique({ where: { id: storeId }, select: { partnerId: true, partner: { select: { name: true } } } });
    if (!store) return reply.code(404).send({ error: "Loja não encontrada." });
    let toName: string | null = null;
    if (partnerId) {
      const partner = await prisma.partner.findUnique({ where: { id: partnerId }, select: { name: true, disabledAt: true } });
      if (!partner) return fail(reply, 404, "PARTNER_NOT_FOUND");
      if (partner.disabledAt) return fail(reply, 409, "PARTNER_DISABLED");
      toName = partner.name;
    }
    if (store.partnerId === partnerId) return fail(reply, 409, "STORE_PARTNER_UNCHANGED");
    if (!(await confirmPlatformIdentity(request, reply, password, "platform_partner"))) return reply;

    try {
      await prisma.$transaction(async (tx) => {
        // Condicional sobre o parceiro lido: duas trocas ao mesmo tempo não se sobrepõem em silêncio.
        const moved = await tx.store.updateMany({
          where: { id: storeId, partnerId: store.partnerId },
          data: partnerId ? { partnerId, partnerLinkedAt: new Date(), partnerSource: "PLATFORM" } : { partnerId: null, partnerLinkedAt: null, partnerSource: null },
        });
        if (moved.count !== 1) throw new PartnerRefusal(409, "STORE_PARTNER_UNCHANGED");
        // Recheca DENTRO da transação: o parceiro pode ter sido desativado entre a checagem e aqui.
        if (partnerId && (await tx.partner.findUnique({ where: { id: partnerId }, select: { disabledAt: true } }))?.disabledAt) {
          throw new PartnerRefusal(409, "PARTNER_DISABLED");
        }
        await platformAudit({ adminId: request.platformAdmin!.id, storeId, action: "store.partner_link", reason, metadata: { from: store.partnerId, fromName: store.partner?.name ?? null, to: partnerId, toName } }, tx);
      });
    } catch (error) {
      return refusal(reply, error);
    }
    return { ok: true };
  });

  app.post("/api/platform/stores/:id/implementation-payments", adminWrite, async (request, reply) => {
    const parsed = platformImplementationPaymentSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const { id: storeId } = request.params as { id: string };
    const input = parsed.data;
    if (!(await prisma.store.findUnique({ where: { id: storeId }, select: { id: true } }))) return reply.code(404).send({ error: "Loja não encontrada." });
    const key = { storeId_idempotencyKey: { storeId, idempotencyKey: input.idempotencyKey } };
    const include = { recordedBy: { select: { email: true } }, partnerCommission: { select: { amountCents: true } } } as const;
    const already = await prisma.implementationPayment.findUnique({ where: key, include });
    if (already) return reply.code(200).send({ payment: implementationView(already), idempotent: true });
    const now = new Date();
    const paidAt = new Date(input.paidAt);
    if (paidAtProblem(paidAt, now)) return fail(reply, 400, "PAID_AT_INVALID");
    if (!(await confirmPlatformIdentity(request, reply, input.password, "platform_billing"))) return reply;

    try {
      const payment = await prisma.$transaction(async (tx) => {
        const created = await tx.implementationPayment.create({
          data: {
            storeId, amountCents: input.amountCents, method: input.method, paidAt, reference: input.reference ?? null, note: input.note,
            recordedById: request.platformAdmin!.id, idempotencyKey: input.idempotencyKey,
          },
        });
        const commission = await accrueImplementationCommission(tx, created);
        await platformAudit(
          {
            adminId: request.platformAdmin!.id,
            storeId,
            action: "store.implementation_payment",
            reason: input.note,
            metadata: {
              paymentId: created.id, amountCents: input.amountCents, method: input.method, paidAt: paidAt.toISOString(),
              partnerId: commission?.partnerId ?? null, partnerCommissionCents: commission?.amountCents ?? null,
            },
          },
          tx,
        );
        return tx.implementationPayment.findUniqueOrThrow({ where: { id: created.id }, include });
      });
      return reply.code(201).send({ payment: implementationView(payment) });
    } catch (error) {
      if (uniqueTarget(error) !== null) {
        const existing = await prisma.implementationPayment.findUnique({ where: key, include });
        if (existing) return reply.code(200).send({ payment: implementationView(existing), idempotent: true });
      }
      throw error;
    }
  });
};

export default platformPartnersRoutes;
