import {
  BUSINESS_GROUP_KEYS,
  MANUAL_PAYMENT_METHODS,
  PLATFORM_AUDIT_ACTION_KEYS,
  platformAuditActionsOf,
  type BusinessGroup,
  type ManualPaymentMethod,
  type PlatformAuditAction,
  type PlatformAuditEntry,
  type PlatformAuditKind,
} from "@meucardapio/shared-types";
import { formatCents } from "@/shared/format/money";
import { METHOD_LABEL } from "../cobranca/billingModel";
import { formatDay, GROUP_LABEL } from "../gestao/businessModel";
import { creditReasonLabel } from "../PlatformCreditAdjustment";

// AUDITORIA DA PLATAFORMA: textos e filtros de TELA. As frases são na voz da EQUIPE ("suspendeu a loja"), porque a linha mostra
// quem fez; core/domain/auditLabels.ts tem as mesmas ações na voz do DONO da loja, para a Auditoria do painel (outra tela).

export const PLATFORM_ACTION_LABEL: Record<PlatformAuditAction, string> = {
  "store.suspend": "suspendeu a loja",
  "store.reactivate": "reativou a loja",
  "subscription.extend_trial": "estendeu o teste grátis",
  "subscription.manual_payment": "registrou pagamento da assinatura",
  "subscription.change_plan": "trocou o plano",
  "subscription.courtesy": "concedeu cortesia do plano",
  "subscription.cancel_by_platform": "cancelou a assinatura",
  "subscription.resume": "desfez o cancelamento da assinatura",
  "credits.change": "alterou os créditos de IA",
  "notice.publish": "publicou um aviso",
  "notice.delete": "apagou um aviso",
  "team.invite": "convidou para a equipe",
  "team.change_role": "trocou o papel na equipe",
  "team.disable": "tirou o acesso à plataforma",
  "team.enable": "devolveu o acesso à plataforma",
  "team.reset_2fa": "zerou o app autenticador",
  "team.password_link": "mandou link de senha",
  "partner.create": "cadastrou um parceiro",
  "partner.update": "editou um parceiro",
  "partner.disable": "desativou um parceiro",
  "partner.enable": "reativou um parceiro",
  "partner.payout": "registrou pagamento ao parceiro",
  "partner.portal_access": "mandou acesso ao portal do parceiro",
  "partner.portal_revoke": "tirou o acesso de um parceiro ao portal",
  "store.partner_link": "mudou o parceiro da loja",
  "store.implementation_payment": "registrou a taxa de implementação",
  "stores.list": "consultou a lista de lojas",
  "store.view": "abriu a ficha da loja",
  "credits.view": "consultou os créditos da loja",
  "business.view": "abriu a Gestão (receita e clientes)",
  "business.accounts": "consultou a lista de clientes da Gestão",
  "platform_audit.view": "consultou a auditoria",
  "team.view": "abriu a lista da equipe",
  "partner.view": "abriu a ficha de um parceiro",
  "platform.login": "entrou na plataforma",
  "platform.totp_enabled": "ligou o app autenticador",
  "platform.password_set": "criou a senha pelo link",
};

export type AuditKindFilter = PlatformAuditKind | "all";

export const KIND_TABS: readonly { id: AuditKindFilter; label: string }[] = [
  { id: "change", label: "Alterações" },
  { id: "read", label: "Consultas" },
  { id: "access", label: "Entradas" },
  { id: "all", label: "Tudo" },
];

export const KIND_HINT: Record<AuditKindFilter, string> = {
  change: "O que a equipe mudou: suspensões, pagamentos, planos, créditos, avisos, parceiros e a própria equipe.",
  read: "Quem abriu dados de lojas, da Gestão, da equipe, de parceiros ou desta auditoria.",
  access: "Entradas na plataforma, senhas criadas pelo link e app autenticador ligado.",
  all: "Todos os registros, de todos os tipos.",
};

const KIND_LABEL = Object.fromEntries(KIND_TABS.map((tab) => [tab.id, tab.label])) as Record<AuditKindFilter, string>;

export function actionLabel(action: string): string {
  return (PLATFORM_ACTION_LABEL as Record<string, string>)[action] ?? `outra ação (${action})`;
}

/** Para o filtro "Ação": a frase com a primeira letra maiúscula ("Suspendeu a loja"). */
export function actionOptionLabel(action: PlatformAuditAction): string {
  const label = PLATFORM_ACTION_LABEL[action];
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function actionsForKind(kind: AuditKindFilter): PlatformAuditAction[] {
  return kind === "all" ? [...PLATFORM_AUDIT_ACTION_KEYS] : platformAuditActionsOf(kind);
}

export const ROLE_LABEL = { ADMIN: "Administrador", SUPPORT: "Suporte" } as const;
const roleText = (role: string | null) => (role === "ADMIN" || role === "SUPPORT" ? ROLE_LABEL[role] : null);

// ---------- Filtros na URL (?tipo=&acao=&pessoa=&loja=&de=&ate=&pagina=): o link da ficha da loja abre já filtrado ----------

export type AuditFilters = {
  kind: AuditKindFilter;
  action?: PlatformAuditAction;
  adminId?: string;
  storeId?: string;
  from?: string;
  to?: string;
  page: number;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const KINDS = KIND_TABS.map((tab) => tab.id);

export function readAuditFilters(params: URLSearchParams): AuditFilters {
  const kind = KINDS.find((value) => value === params.get("tipo")) ?? "change";
  const action = PLATFORM_AUDIT_ACTION_KEYS.find((value) => value === params.get("acao"));
  const page = Number(params.get("pagina"));
  const text = (name: string) => params.get(name)?.trim().slice(0, 64) || undefined;
  const day = (name: string) => { const value = params.get(name); return value && DAY.test(value) ? value : undefined; };
  return {
    kind,
    ...(action ? { action } : {}),
    ...(text("pessoa") ? { adminId: text("pessoa") } : {}),
    ...(text("loja") ? { storeId: text("loja") } : {}),
    ...(day("de") ? { from: day("de") } : {}),
    ...(day("ate") ? { to: day("ate") } : {}),
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

export function auditFiltersSearch(filters: AuditFilters): string {
  const params = new URLSearchParams();
  if (filters.kind !== "change") params.set("tipo", filters.kind);
  if (filters.action) params.set("acao", filters.action);
  if (filters.adminId) params.set("pessoa", filters.adminId);
  if (filters.storeId) params.set("loja", filters.storeId);
  if (filters.from) params.set("de", filters.from);
  if (filters.to) params.set("ate", filters.to);
  if (filters.page > 1) params.set("pagina", String(filters.page));
  return params.toString();
}

/** Link "o que a equipe fez nesta loja" (ficha da loja): todos os tipos, só desta loja. */
export function storeAuditHref(storeId: string): string {
  return `/plataforma/auditoria?${auditFiltersSearch({ kind: "all", storeId, page: 1 })}`;
}

// ---------- Detalhes de cada linha, a partir do metadata gravado pela API ----------

type Metadata = PlatformAuditEntry["metadata"];
const text = (metadata: Metadata, key: string) => (typeof metadata[key] === "string" ? (metadata[key] as string) : null);
const number = (metadata: Metadata, key: string) => (typeof metadata[key] === "number" ? (metadata[key] as number) : null);
const plural = (count: number, one: string, many: string) => `${count.toLocaleString("pt-BR")} ${count === 1 ? one : many}`;
const isMethod = (value: string | null): value is ManualPaymentMethod => MANUAL_PAYMENT_METHODS.includes(value as ManualPaymentMethod);
const isGroup = (value: string | null): value is BusinessGroup => BUSINESS_GROUP_KEYS.includes(value as BusinessGroup);
const page = (metadata: Metadata) => { const value = number(metadata, "page"); return value && value > 1 ? `página ${value}` : null; };
const join = (parts: (string | null | false | undefined)[]) => parts.filter(Boolean).join(" · ");

/** Resumo legível do que foi feito ("Pro, 3 meses, R$ 297,00 por Pix direto · …"); vazio quando não há o que contar. */
export function auditDetails(entry: Pick<PlatformAuditEntry, "action" | "metadata">, planNames: Record<string, string>): string {
  const m = entry.metadata;
  const plan = (code: string | null) => (code ? planNames[code] ?? code : null);
  switch (entry.action) {
    case "subscription.manual_payment": {
      const periods = number(m, "periods");
      const amount = number(m, "amountCents");
      const method = text(m, "method");
      return join([
        [plan(text(m, "planCode")), periods !== null && plural(periods, "mês", "meses"), amount !== null && formatCents(amount)].filter(Boolean).join(", ")
          + (isMethod(method) ? ` por ${METHOD_LABEL[method]}` : ""),
        text(m, "paidAt") && `pago em ${formatDay(text(m, "paidAt"))}`,
        text(m, "currentPeriodEnd") && `vale até ${formatDay(text(m, "currentPeriodEnd"))}`,
        number(m, "partnerCommissionCents") !== null && `comissão do parceiro ${formatCents(number(m, "partnerCommissionCents")!)}`,
      ]);
    }
    case "store.implementation_payment": {
      const amount = number(m, "amountCents");
      const method = text(m, "method");
      const commission = number(m, "partnerCommissionCents");
      return join([
        amount !== null && formatCents(amount) + (isMethod(method) ? ` por ${METHOD_LABEL[method]}` : ""),
        text(m, "paidAt") && `pago em ${formatDay(text(m, "paidAt"))}`,
        commission !== null ? `comissão do parceiro ${formatCents(commission)}` : "sem parceiro",
      ]);
    }
    case "store.partner_link":
      return `${text(m, "fromName") ?? "sem parceiro"} → ${text(m, "toName") ?? "sem parceiro"}`;
    case "partner.create":
      return join([text(m, "name"), text(m, "code") && `código ${text(m, "code")}`]);
    case "partner.update":
      return join([text(m, "name"), text(m, "changed") && `mudou: ${changedFields(text(m, "changed")!)}`]);
    case "partner.disable":
    case "partner.enable":
    case "partner.view":
    case "partner.portal_revoke":
      return text(m, "name") ?? "";
    case "partner.portal_access":
      return join([text(m, "name"), text(m, "purpose") === "reset" ? "link de senha nova" : "convite"]);
    case "partner.payout": {
      const amount = number(m, "amountCents");
      const count = number(m, "commissions");
      const method = text(m, "method");
      return join([
        text(m, "name"),
        amount !== null && formatCents(amount) + (isMethod(method) ? ` por ${METHOD_LABEL[method]}` : ""),
        count !== null && plural(count, "comissão", "comissões"),
        text(m, "until") && `ganhas até ${formatDay(text(m, "until"))}`,
      ]);
    }
    case "subscription.change_plan":
      return `${plan(text(m, "from")) ?? "sem plano"} → ${plan(text(m, "to")) ?? "?"}`;
    case "subscription.courtesy":
      return join([plan(text(m, "planCode")), text(m, "until") && `sem cobrança até ${formatDay(text(m, "until"))}`]);
    case "subscription.extend_trial": {
      const days = number(m, "days");
      return join([days !== null && `+${plural(days, "dia", "dias")}`, text(m, "trialEndsAt") && `teste até ${formatDay(text(m, "trialEndsAt"))}`]);
    }
    case "credits.change": {
      const delta = number(m, "delta");
      const reason = text(m, "reason");
      if (delta === null) return "";
      const signed = `${delta > 0 ? "+" : delta < 0 ? "−" : ""}${plural(Math.abs(delta), "crédito", "créditos")}`;
      return join([reason ? `${signed} (${creditReasonLabel(reason).toLowerCase()})` : signed, m.large === true && "valor alto"]);
    }
    case "business.view": {
      const dueDays = number(m, "dueDays");
      return dueDays === null ? "" : `vencimento em até ${plural(dueDays, "dia", "dias")}`;
    }
    case "business.accounts": {
      const group = text(m, "group");
      return join([isGroup(group) && `aba ${GROUP_LABEL[group]}`, m.hasQuery === true && "com busca", page(m)]);
    }
    case "stores.list":
      return join([m.hasQuery === true && "com busca", page(m)]);
    case "team.invite":
      return join([text(m, "email"), roleText(text(m, "role"))]);
    case "team.change_role":
      return join([text(m, "email"), `${roleText(text(m, "from")) ?? "?"} → ${roleText(text(m, "to")) ?? "?"}`]);
    case "team.disable":
    case "team.enable":
    case "team.reset_2fa":
      return text(m, "email") ?? "";
    case "team.password_link":
      return join([text(m, "email"), text(m, "purpose") === "invite" ? "convite" : "senha nova"]);
    case "platform.password_set":
      return text(m, "purpose") === "invite" ? "primeira senha (convite)" : "senha nova";
    case "platform_audit.view": {
      const kind = KINDS.find((value) => value === text(m, "kind"));
      const action = text(m, "action");
      const from = text(m, "from");
      const to = text(m, "to");
      return join([
        kind && `aba ${KIND_LABEL[kind]}`,
        action && `ação: ${actionLabel(action)}`,
        m.byPerson === true && "por pessoa",
        (from || to) && `período ${from ? formatDay(`${from}T12:00:00Z`) : "…"} a ${to ? formatDay(`${to}T12:00:00Z`) : "…"}`,
        page(m),
      ]);
    }
    default:
      return "";
  }
}

const PARTNER_FIELD_LABEL: Record<string, string> = { name: "nome", email: "e-mail", phone: "telefone", pixKey: "chave Pix", note: "observação" };
const changedFields = (list: string) => list.split(",").filter(Boolean).map((field) => PARTNER_FIELD_LABEL[field] ?? field).join(", ") || "nada";

const NOTE_ACTIONS: readonly string[] = ["subscription.manual_payment", "store.implementation_payment", "partner.payout"];

/** Rótulo do texto livre gravado junto: nos registros de dinheiro é a observação; nas outras ações, o motivo. */
export function reasonCaption(action: string): string {
  return NOTE_ACTIONS.includes(action) ? "Observação" : "Motivo";
}
