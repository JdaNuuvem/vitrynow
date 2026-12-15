import { z } from "zod";

// AUDITORIA DA PLATAFORMA (/plataforma/auditoria): o que a equipe (ADMIN/SUPPORT) fez. Toda ação gravada em PlatformAuditLog está
// aqui com o seu tipo; `platformAudit()` na API só aceita ações desta lista, então ação nova sem tipo não compila.
export const PLATFORM_AUDIT_KINDS = ["change", "read", "access"] as const;
export type PlatformAuditKind = (typeof PLATFORM_AUDIT_KINDS)[number];

export const PLATFORM_AUDIT_ACTIONS = {
  // Alterações: mudam loja, assinatura, créditos, avisos, a equipe ou os parceiros (sempre com motivo, quando a tela pede)
  "store.suspend": "change",
  "store.reactivate": "change",
  "subscription.extend_trial": "change",
  "subscription.manual_payment": "change",
  "subscription.change_plan": "change",
  "subscription.courtesy": "change",
  "subscription.cancel_by_platform": "change",
  "subscription.resume": "change",
  "credits.change": "change",
  "notice.publish": "change",
  "notice.delete": "change",
  "team.invite": "change",
  "team.change_role": "change",
  "team.disable": "change",
  "team.enable": "change",
  "team.reset_2fa": "change",
  "team.password_link": "change",
  "partner.create": "change",
  "partner.update": "change",
  "partner.disable": "change",
  "partner.enable": "change",
  "partner.payout": "change",
  "partner.portal_access": "change",
  "partner.portal_revoke": "change",
  "store.partner_link": "change",
  "store.implementation_payment": "change",
  // Consultas: dados de loja, de negócio, da equipe ou de um parceiro que alguém abriu
  "stores.list": "read",
  "store.view": "read",
  "credits.view": "read",
  "business.view": "read",
  "business.accounts": "read",
  "platform_audit.view": "read",
  "team.view": "read",
  "partner.view": "read",
  // Entradas (e a senha criada pelo link do convite / de senha nova, gravada em nome de quem criou)
  "platform.login": "access",
  "platform.totp_enabled": "access",
  "platform.password_set": "access",
} as const satisfies Record<string, PlatformAuditKind>;

export type PlatformAuditAction = keyof typeof PLATFORM_AUDIT_ACTIONS;
export const PLATFORM_AUDIT_ACTION_KEYS = Object.keys(PLATFORM_AUDIT_ACTIONS) as [PlatformAuditAction, ...PlatformAuditAction[]];

export function platformAuditKindOf(action: string): PlatformAuditKind | null {
  return (PLATFORM_AUDIT_ACTIONS as Record<string, PlatformAuditKind>)[action] ?? null;
}

/** Ações de um tipo, na ordem da lista acima. */
export function platformAuditActionsOf(kind: PlatformAuditKind): PlatformAuditAction[] {
  return PLATFORM_AUDIT_ACTION_KEYS.filter((action) => PLATFORM_AUDIT_ACTIONS[action] === kind);
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use AAAA-MM-DD");
const id = z.string().trim().min(1).max(64);

/** GET /api/platform/audit. `action` manda sobre `kind`; datas são dias no fuso padrão da operação, `to` inclusive. */
export const platformAuditQuerySchema = z
  .object({
    kind: z.enum(["all", ...PLATFORM_AUDIT_KINDS]).default("change"),
    action: z.enum(PLATFORM_AUDIT_ACTION_KEYS).optional(),
    adminId: id.optional(),
    storeId: id.optional(),
    from: day.optional(),
    to: day.optional(),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
  })
  .refine((query) => !query.from || !query.to || query.from <= query.to, { message: "a data inicial vem depois da final", path: ["from"] });
export type PlatformAuditQuery = z.infer<typeof platformAuditQuerySchema>;

export type PlatformAuditStaff = { id: string; email: string; role: "ADMIN" | "SUPPORT"; disabled: boolean };
export type PlatformAuditStore = { id: string; name: string; slug: string };

export type PlatformAuditEntry = {
  id: string;
  createdAt: string;
  action: string;
  /** null = ação antiga que não está mais na lista. */
  kind: PlatformAuditKind | null;
  reason: string | null;
  /** Só valores simples (texto, número, sim/não); o que não for simples fica de fora. */
  metadata: Record<string, string | number | boolean | null>;
  admin: { id: string; email: string; role: "ADMIN" | "SUPPORT" };
  /** Loja afetada; `storeId` sem `store` = a loja não existe mais (o rastro sobrevive a ela). */
  storeId: string | null;
  store: PlatformAuditStore | null;
};

export type PlatformAuditPage = {
  entries: PlatformAuditEntry[];
  total: number;
  page: number;
  pageSize: number;
  /** Toda a equipe, para o filtro "Pessoa" (inclui quem foi desativado). */
  staff: PlatformAuditStaff[];
  /** Loja do filtro `storeId`, para mostrar o nome; null sem filtro ou se não existe mais. */
  filteredStore: PlatformAuditStore | null;
  /** Código → nome dos planos, para mostrar "Pro" em vez de "PRO" nos detalhes. */
  planNames: Record<string, string>;
};
