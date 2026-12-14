import { z } from "zod";

// GESTÃO DA PLATAFORMA (/plataforma/gestao, só ADMIN): clientes por situação, receita e estimativas.
// A SITUAÇÃO de cada loja é calculada SÓ no servidor (lib/business/platformBusiness.ts, a partir da fase da assinatura);
// o web só exibe. A lista abaixo é a fonte única dos nomes; os rótulos ficam no web (exibição).

/**
 * - paying: pagante em dia; due_soon: pagante que vence em até N dias ("perto de dever");
 * - canceling: cancelou, mas o período pago ainda corre;
 * - overdue: venceu e não pagou, em Consulta (até 7 dias); suspended: venceu há mais de 7 dias (loja suspensa por falta de pagamento);
 * - trial: em teste; trial_ending: teste termina em até N dias;
 * - trial_expired: teste acabou há até 7 dias sem assinar (ainda dá para converter); churned: saiu (cancelou e venceu, ou teste acabou há mais de 7 dias);
 * - blocked: suspensa à mão pela equipe da plataforma (vale acima de tudo).
 */
export const BUSINESS_SITUATIONS = [
  "paying",
  "due_soon",
  "canceling",
  "overdue",
  "suspended",
  "trial",
  "trial_ending",
  "trial_expired",
  "churned",
  "blocked",
] as const;
export type BusinessSituation = (typeof BUSINESS_SITUATIONS)[number];

/** Abas da lista de clientes: cada uma junta situações. */
export const BUSINESS_GROUPS = {
  overdue: ["overdue", "suspended"],
  due_soon: ["due_soon", "trial_ending"],
  trial: ["trial", "trial_ending"],
  paying: ["paying", "due_soon", "canceling"],
  inactive: ["trial_expired", "churned"],
  blocked: ["blocked"],
  all: [...BUSINESS_SITUATIONS],
} as const satisfies Record<string, readonly BusinessSituation[]>;
export type BusinessGroup = keyof typeof BUSINESS_GROUPS;
export const BUSINESS_GROUP_KEYS = Object.keys(BUSINESS_GROUPS) as BusinessGroup[];

/** "Perto de vencer": janela em dias (padrão 7; o mesmo D7 dos avisos de assinatura). */
export const BUSINESS_DUE_DAYS_OPTIONS = [3, 7, 15, 30] as const;

const dueDays = z.coerce.number().int().min(1).max(60).default(7);

export const platformBusinessQuerySchema = z.object({ dueDays });

export const platformBusinessAccountsQuerySchema = z.object({
  group: z.enum(BUSINESS_GROUP_KEYS as [BusinessGroup, ...BusinessGroup[]]).default("all"),
  dueDays,
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export type BusinessMonth = {
  /** "2026-12" no fuso padrão da operação. */
  month: string;
  /** Cobranças de assinatura APROVADAS pagas no mês (`paidAt`: aprovação do MP ou data do pagamento manual; sem ela, a criação). */
  receivedCents: number;
  payments: number;
  /** Cobranças do mês que voltaram (reembolso ou contestação). */
  refundedCents: number;
  newStores: number;
  /** Lojas cujo PRIMEIRO pagamento aprovado foi no mês. */
  newPaying: number;
  /** Lojas que pagavam, venceram no mês e não renovaram. */
  lost: number;
};

export type BusinessPlanRow = { code: string; name: string; priceCents: number; paying: number; mrrCents: number };

export type PlatformBusinessOverview = {
  generatedAt: string;
  dueDays: number;
  timezone: string;
  counts: Record<BusinessSituation, number> & { total: number };
  money: {
    /** Receita recorrente mensal: soma do preço do plano de quem paga e está em dia (não conta quem cancelou). */
    mrrCents: number;
    arrCents: number;
    /** Ticket médio por pagante. */
    arpaCents: number;
    payingCount: number;
    receivedThisMonthCents: number;
    receivedLastMonthCents: number;
    received12mCents: number;
    /** Preço do plano de quem vence em até `dueDays` dias. */
    dueSoonCents: number;
    /** Preço do plano de quem venceu e está em Consulta (ainda pode pagar). */
    overdueCents: number;
    /** Preço do plano de quem venceu há mais de 7 dias (suspensa). */
    suspendedCents: number;
  };
  rates: {
    /** Testes que terminaram nos últimos 90 dias e viraram pagantes / testes que terminaram. `null` = sem base. */
    trialConversion: number | null;
    trialsEnded90: number;
    trialsConverted90: number;
    /** Renovações / (renovações + não renovaram) nos últimos 90 dias. `null` = sem base. */
    renewal: number | null;
    renewed90: number;
    lost90: number;
    /** Pagantes que venceram nos últimos 30 dias e não renovaram. */
    lost30: number;
  };
  forecast: {
    /** Estimativa de entrada nos próximos 30 dias = renovações esperadas + conversões esperadas. */
    next30Cents: number;
    renewalsDue: number;
    renewalsDueCents: number;
    /** renewalsDueCents × taxa de renovação (100% sem histórico). */
    renewalsExpectedCents: number;
    trialsEnding: number;
    /** trialsEnding × taxa de conversão. */
    conversionsExpected: number;
    conversionsExpectedCents: number;
    /** Preço usado para a conversão (o plano do teste). */
    trialPlanPriceCents: number;
    renewalRateAssumed: number;
    conversionRateAssumed: number;
  };
  monthly: BusinessMonth[];
  plans: BusinessPlanRow[];
};

export type PlatformAccountRow = {
  storeId: string;
  name: string;
  slug: string;
  ownerEmail: string | null;
  /** WhatsApp da loja (só dígitos com DDI), para o contato de cobrança. */
  whatsapp: string | null;
  createdAt: string;
  situation: BusinessSituation;
  planCode: string | null;
  planName: string | null;
  priceCents: number | null;
  /** Data que decide a situação: fim do teste, do período pago ou da Consulta. */
  dueAt: string | null;
  /** Dias até `dueAt` (negativo = já passou). */
  daysToDue: number | null;
  lastPaymentAt: string | null;
  lastPaymentCents: number | null;
  paidTotalCents: number;
};

export type PlatformAccountsPage = {
  group: BusinessGroup;
  dueDays: number;
  total: number;
  page: number;
  pageSize: number;
  /** Quantas lojas há em cada aba (para os números nas abas). */
  groupCounts: Record<BusinessGroup, number>;
  accounts: PlatformAccountRow[];
};
