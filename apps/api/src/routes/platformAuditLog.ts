import type { FastifyPluginAsync } from "fastify";
import { prisma, type Prisma } from "@meucardapio/db";
import {
  platformAuditActionsOf,
  platformAuditKindOf,
  platformAuditQuerySchema,
  type PlatformAuditEntry,
  type PlatformAuditPage,
} from "@meucardapio/shared-types";
import { requirePlatformRole } from "../plugins/platformAuth";
import { platformAudit } from "../lib/platformAudit";
import { endOfStoreDay } from "../lib/storeDay";
import { DEFAULT_STORE_TIMEZONE, parseLocalDate } from "../lib/storeTime";

// AUDITORIA DA PLATAFORMA (/plataforma/auditoria): leitura do PlatformAuditLog (imutável). Só ADMIN; abrir a tela também fica
// registrado ("platform_audit.view"). Datas = dias no fuso padrão da operação, o mesmo das outras telas da plataforma.

type Simple = string | number | boolean | null;

/** Só valores simples saem para a tela; objetos e listas no metadata ficam de fora. */
function simpleMetadata(value: Prisma.JsonValue | null): Record<string, Simple> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, Simple> = {};
  for (const [key, item] of Object.entries(value)) {
    if (item === null || typeof item === "string" || typeof item === "number" || typeof item === "boolean") out[key] = item;
  }
  return out;
}

const platformAuditLogRoutes: FastifyPluginAsync = async (app) => {
  const adminOnly = { preHandler: [app.requirePlatformAdmin, requirePlatformRole("ADMIN")] };

  app.get("/api/platform/audit", adminOnly, async (request, reply) => {
    const parsed = platformAuditQuerySchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const { kind, action, adminId, storeId, from, to, page, pageSize } = parsed.data;
    const since = from ? parseLocalDate(from, DEFAULT_STORE_TIMEZONE) : null;
    if (from && !since) return reply.code(400).send({ error: { fieldErrors: { from: ["data inexistente"] } } });
    if (to && !parseLocalDate(to, DEFAULT_STORE_TIMEZONE)) return reply.code(400).send({ error: { fieldErrors: { to: ["data inexistente"] } } });

    const where: Prisma.PlatformAuditLogWhereInput = {
      ...(action ? { action } : kind === "all" ? {} : { action: { in: platformAuditActionsOf(kind) } }),
      ...(adminId ? { adminId } : {}),
      ...(storeId ? { storeId } : {}),
      ...(since || to ? { createdAt: { ...(since ? { gte: since } : {}), ...(to ? { lte: endOfStoreDay(to, DEFAULT_STORE_TIMEZONE) } : {}) } } : {}),
    };

    await platformAudit({
      adminId: request.platformAdmin!.id,
      storeId: storeId ?? null,
      action: "platform_audit.view",
      metadata: { kind, action: action ?? null, byPerson: Boolean(adminId), from: from ?? null, to: to ?? null, page },
    });

    const [total, rows, staff, plans] = await Promise.all([
      prisma.platformAuditLog.count({ where }),
      prisma.platformAuditLog.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { admin: { select: { id: true, email: true, role: true } } },
      }),
      prisma.platformAdmin.findMany({ orderBy: { email: "asc" }, select: { id: true, email: true, role: true, disabledAt: true } }),
      prisma.plan.findMany({ select: { code: true, name: true } }),
    ]);

    // Sem FK para Store (o rastro sobrevive à loja): nomes buscados à parte; loja que sumiu fica com `store: null`.
    const storeIds = [...new Set([...rows.map((row) => row.storeId), storeId].filter((value): value is string => Boolean(value)))];
    const stores = new Map(
      (await prisma.store.findMany({ where: { id: { in: storeIds } }, select: { id: true, name: true, slug: true } })).map((store) => [store.id, store]),
    );

    const entries: PlatformAuditEntry[] = rows.map((row) => ({
      id: row.id,
      createdAt: row.createdAt.toISOString(),
      action: row.action,
      kind: platformAuditKindOf(row.action),
      reason: row.reason,
      metadata: simpleMetadata(row.metadata),
      admin: row.admin,
      storeId: row.storeId,
      store: row.storeId ? stores.get(row.storeId) ?? null : null,
    }));
    const body: PlatformAuditPage = {
      entries,
      total,
      page,
      pageSize,
      staff: staff.map((person) => ({ id: person.id, email: person.email, role: person.role, disabled: person.disabledAt !== null })),
      filteredStore: storeId ? stores.get(storeId) ?? null : null,
      planNames: Object.fromEntries(plans.map((plan) => [plan.code, plan.name])),
    };
    reply.header("cache-control", "no-store");
    return body;
  });
};

export default platformAuditLogRoutes;
