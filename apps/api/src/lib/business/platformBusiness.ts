import {
  BUSINESS_GROUPS,
  BUSINESS_GROUP_KEYS,
  BUSINESS_SITUATIONS,
  type BusinessGroup,
  type BusinessMonth,
  type BusinessSituation,
  type PlatformAccountRow,
  type PlatformAccountsPage,
  type PlatformBusinessOverview,
} from "@meucardapio/shared-types";
import { phaseOf } from "../entitlements";

// GESTÃO DA PLATAFORMA: núcleo PURO (sem banco, relógio injetado). A rota (routes/platformBusiness.ts) lê o banco e chama estas funções.
// A situação de cada loja sai da MESMA regra de fase que libera ou bloqueia a loja (`phaseOf`, ADR-0003): o que a gestão chama de
// "devendo" é exatamente a loja que o sistema pôs em Consulta. Os números do dinheiro saem só de `Plan.priceCents` e das cobranças.

const DAY_MS = 24 * 60 * 60 * 1000;
const WINDOW_90 = 90 * DAY_MS;
const WINDOW_30 = 30 * DAY_MS;
const FORECAST_MS = 30 * DAY_MS;
const MONTHS = 12;

export type BusinessPlanInput = { code: string; name: string; priceCents: number; active: boolean };
export type BusinessStoreInput = {
  id: string;
  name: string;
  slug: string;
  createdAt: Date;
  whatsapp: string | null;
  ownerEmail: string | null;
  manualSuspended: boolean;
  subscription: {
    status: "TRIAL" | "ACTIVE" | "CANCELED";
    trialEndsAt: Date;
    currentPeriodEnd: Date | null;
    plan: { code: string; name: string; priceCents: number } | null;
  } | null;
};
export type BusinessPaymentInput = { storeId: string; amountCents: number; createdAt: Date };

export type BusinessInput = {
  now: Date;
  timeZone: string;
  dueDays: number;
  /** Dias de teste (TRIAL_DAYS): loja sem linha de assinatura ainda está no teste que começou no cadastro. */
  trialDays: number;
  /** Plano que vale no teste (preço usado na estimativa de conversão). */
  trialPlanCode: string;
  stores: BusinessStoreInput[];
  plans: BusinessPlanInput[];
  /** TODAS as cobranças de assinatura aprovadas (primeiro, último e total pago por loja). */
  approved: BusinessPaymentInput[];
  /** Cobranças devolvidas (reembolso, contestação) dos últimos meses. */
  refunded: BusinessPaymentInput[];
};

type Classified = {
  store: BusinessStoreInput;
  /** Situação mostrada (bloqueio manual vale acima de tudo). */
  situation: BusinessSituation;
  /** Situação pela assinatura, sem o bloqueio manual (taxas e "não renovaram"). */
  base: BusinessSituation;
  status: "TRIAL" | "ACTIVE" | "CANCELED";
  trialEndsAt: Date;
  currentPeriodEnd: Date | null;
  dueAt: Date | null;
  /** Quando o tempo pago (ou o teste) acabou; null enquanto corre. */
  lapsedAt: Date | null;
  priceCents: number | null;
  firstPaidAt: Date | null;
  lastPaidAt: Date | null;
  lastPaidCents: number | null;
  paidTotalCents: number;
};

type Ledger = { first: BusinessPaymentInput; last: BusinessPaymentInput; total: number; list: BusinessPaymentInput[] };

function ledgers(approved: BusinessPaymentInput[]): Map<string, Ledger> {
  const byStore = new Map<string, Ledger>();
  for (const payment of [...approved].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    const ledger = byStore.get(payment.storeId);
    if (ledger) {
      ledger.last = payment;
      ledger.total += payment.amountCents;
      ledger.list.push(payment);
    } else {
      byStore.set(payment.storeId, { first: payment, last: payment, total: payment.amountCents, list: [payment] });
    }
  }
  return byStore;
}

/** Situação de UMA loja em `now`. Exportada para o teste por tabela. */
export function classifyStore(
  store: BusinessStoreInput,
  now: Date,
  dueDays: number,
  trialDays: number,
): { situation: BusinessSituation; base: BusinessSituation; dueAt: Date | null; lapsedAt: Date | null; status: "TRIAL" | "ACTIVE" | "CANCELED"; trialEndsAt: Date; currentPeriodEnd: Date | null } {
  const sub = store.subscription ?? {
    status: "TRIAL" as const,
    trialEndsAt: new Date(store.createdAt.getTime() + trialDays * DAY_MS),
    currentPeriodEnd: null,
    plan: null,
  };
  const { phase } = phaseOf(sub, now);
  const soon = (at: Date | null) => at !== null && at.getTime() - now.getTime() <= dueDays * DAY_MS;
  const lapse = sub.status === "TRIAL" ? sub.trialEndsAt : (sub.currentPeriodEnd ?? sub.trialEndsAt);
  let base: BusinessSituation;
  let dueAt: Date | null;
  if (phase === "TRIAL") {
    base = soon(sub.trialEndsAt) ? "trial_ending" : "trial";
    dueAt = sub.trialEndsAt;
  } else if (phase === "ACTIVE") {
    base = sub.status === "CANCELED" ? "canceling" : soon(sub.currentPeriodEnd) ? "due_soon" : "paying";
    dueAt = sub.currentPeriodEnd;
  } else if (phase === "READ_ONLY") {
    base = sub.status === "TRIAL" ? "trial_expired" : sub.status === "ACTIVE" ? "overdue" : "churned";
    dueAt = lapse;
  } else {
    base = sub.status === "ACTIVE" ? "suspended" : "churned";
    dueAt = lapse;
  }
  const lapsedAt = phase === "READ_ONLY" || phase === "SUSPENDED" ? lapse : null;
  return {
    situation: store.manualSuspended ? "blocked" : base,
    base,
    dueAt,
    lapsedAt,
    status: sub.status,
    trialEndsAt: sub.trialEndsAt,
    currentPeriodEnd: sub.currentPeriodEnd,
  };
}

function classifyAll(input: BusinessInput): Classified[] {
  const paid = ledgers(input.approved);
  return input.stores.map((store) => {
    const ledger = paid.get(store.id);
    const result = classifyStore(store, input.now, input.dueDays, input.trialDays);
    return {
      ...result,
      store,
      // Sem plano na assinatura (não deveria acontecer em quem paga): vale o valor da última cobrança aprovada.
      priceCents: store.subscription?.plan?.priceCents ?? ledger?.last.amountCents ?? null,
      firstPaidAt: ledger?.first.createdAt ?? null,
      lastPaidAt: ledger?.last.createdAt ?? null,
      lastPaidCents: ledger?.last.amountCents ?? null,
      paidTotalCents: ledger?.total ?? 0,
    };
  });
}

// ---------- meses no fuso da operação ----------

const monthFormatters = new Map<string, Intl.DateTimeFormat>();
export function monthKey(at: Date, timeZone: string): string {
  let f = monthFormatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit" });
    monthFormatters.set(timeZone, f);
  }
  const parts = Object.fromEntries(f.formatToParts(at).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}`;
}

/** Os últimos `count` meses, do mais antigo ao atual. */
export function lastMonths(now: Date, timeZone: string, count = MONTHS): string[] {
  const [year, month] = monthKey(now, timeZone).split("-").map(Number);
  return Array.from({ length: count }, (_, index) => {
    const offset = count - 1 - index;
    const total = year * 12 + (month - 1) - offset;
    return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
  });
}

const inWindow = (at: Date | null, now: Date, windowMs: number) => at !== null && at <= now && now.getTime() - at.getTime() < windowMs;
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const ratio = (part: number, whole: number) => (whole > 0 ? part / whole : null);
/** "Não renovou": pagava (não é teste), o período acabou e a loja já saiu da Consulta, ou cancelou e venceu. */
const isLost = (row: Classified) => row.status !== "TRIAL" && (row.base === "suspended" || row.base === "churned");

export function buildBusinessOverview(input: BusinessInput): PlatformBusinessOverview {
  const { now, timeZone } = input;
  const rows = classifyAll(input);
  const counts = Object.fromEntries(BUSINESS_SITUATIONS.map((situation) => [situation, 0])) as Record<BusinessSituation, number>;
  for (const row of rows) counts[row.situation] += 1;
  const priceOf = (situations: BusinessSituation[]) => sum(rows.filter((row) => situations.includes(row.situation)).map((row) => row.priceCents ?? 0));

  // Receita é de quem PAGOU: loja ativa por cortesia (nenhuma cobrança aprovada) aparece na situação dela, mas não soma aqui.
  const paying = rows.filter((row) => (row.situation === "paying" || row.situation === "due_soon") && row.firstPaidAt !== null);
  const mrrCents = sum(paying.map((row) => row.priceCents ?? 0));

  // Série mensal
  const months = lastMonths(now, timeZone);
  const monthly = new Map<string, BusinessMonth>(
    months.map((month) => [month, { month, receivedCents: 0, payments: 0, refundedCents: 0, newStores: 0, newPaying: 0, lost: 0 }]),
  );
  const bucket = (at: Date | null) => (at ? monthly.get(monthKey(at, timeZone)) : undefined);
  for (const payment of input.approved) {
    const row = bucket(payment.createdAt);
    if (row) { row.receivedCents += payment.amountCents; row.payments += 1; }
  }
  for (const payment of input.refunded) {
    const row = bucket(payment.createdAt);
    if (row) row.refundedCents += payment.amountCents;
  }
  for (const row of rows) {
    const created = bucket(row.store.createdAt);
    if (created) created.newStores += 1;
    const firstPaid = bucket(row.firstPaidAt);
    if (firstPaid) firstPaid.newPaying += 1;
    if (isLost(row)) {
      const lost = bucket(row.lapsedAt);
      if (lost) lost.lost += 1;
    }
  }
  const series = months.map((month) => monthly.get(month)!);

  // Taxas (90 dias)
  const trialsEnded = rows.filter((row) => inWindow(row.trialEndsAt, now, WINDOW_90));
  const trialsConverted = trialsEnded.filter((row) => row.firstPaidAt !== null || row.status !== "TRIAL");
  const renewed90 = sum(
    [...ledgers(input.approved).values()].map((ledger) => ledger.list.slice(1).filter((payment) => inWindow(payment.createdAt, now, WINDOW_90)).length),
  );
  const lost90 = rows.filter((row) => isLost(row) && inWindow(row.lapsedAt, now, WINDOW_90)).length;
  const lost30 = rows.filter((row) => isLost(row) && inWindow(row.lapsedAt, now, WINDOW_30)).length;
  const trialConversion = ratio(trialsConverted.length, trialsEnded.length);
  const renewal = ratio(renewed90, renewed90 + lost90);

  // Estimativa dos próximos 30 dias
  const horizon = now.getTime() + FORECAST_MS;
  const renewalsDueRows = paying.filter((row) => row.currentPeriodEnd !== null && row.currentPeriodEnd.getTime() <= horizon);
  const renewalsDueCents = sum(renewalsDueRows.map((row) => row.priceCents ?? 0));
  const trialsEnding = rows.filter((row) => (row.situation === "trial" || row.situation === "trial_ending") && row.trialEndsAt.getTime() <= horizon).length;
  const trialPlan = input.plans.find((plan) => plan.code === input.trialPlanCode);
  const trialPlanPriceCents = trialPlan?.priceCents ?? 0;
  const renewalRateAssumed = renewal ?? 1;
  const conversionRateAssumed = trialConversion ?? 0;
  const renewalsExpectedCents = Math.round(renewalsDueCents * renewalRateAssumed);
  const conversionsExpected = trialsEnding * conversionRateAssumed;
  const conversionsExpectedCents = Math.round(conversionsExpected * trialPlanPriceCents);

  const currentMonth = series[series.length - 1];
  const previousMonth = series[series.length - 2];
  return {
    generatedAt: now.toISOString(),
    dueDays: input.dueDays,
    timezone: timeZone,
    counts: { ...counts, total: rows.length },
    money: {
      mrrCents,
      arrCents: mrrCents * 12,
      arpaCents: paying.length ? Math.round(mrrCents / paying.length) : 0,
      payingCount: paying.length,
      receivedThisMonthCents: currentMonth.receivedCents,
      receivedLastMonthCents: previousMonth?.receivedCents ?? 0,
      received12mCents: sum(series.map((month) => month.receivedCents)),
      dueSoonCents: sum(paying.filter((row) => row.situation === "due_soon").map((row) => row.priceCents ?? 0)),
      overdueCents: priceOf(["overdue"]),
      suspendedCents: priceOf(["suspended"]),
    },
    rates: {
      trialConversion,
      trialsEnded90: trialsEnded.length,
      trialsConverted90: trialsConverted.length,
      renewal,
      renewed90,
      lost90,
      lost30,
    },
    forecast: {
      next30Cents: renewalsExpectedCents + conversionsExpectedCents,
      renewalsDue: renewalsDueRows.length,
      renewalsDueCents,
      renewalsExpectedCents,
      trialsEnding,
      conversionsExpected: Math.round(conversionsExpected * 10) / 10,
      conversionsExpectedCents,
      trialPlanPriceCents,
      renewalRateAssumed,
      conversionRateAssumed,
    },
    monthly: series,
    plans: input.plans
      .map((plan) => {
        const onPlan = paying.filter((row) => row.store.subscription?.plan?.code === plan.code);
        return { code: plan.code, name: plan.name, priceCents: plan.priceCents, paying: onPlan.length, mrrCents: sum(onPlan.map((row) => row.priceCents ?? 0)) };
      })
      .filter((plan, index) => input.plans[index].active || plan.paying > 0),
  };
}

// ---------- lista de clientes ----------

function daysTo(at: Date | null, now: Date): number | null {
  if (!at) return null;
  const diff = at.getTime() - now.getTime();
  return diff >= 0 ? Math.ceil(diff / DAY_MS) : -Math.floor(-diff / DAY_MS);
}

const collator = new Intl.Collator("pt-BR", { sensitivity: "base" });
const time = (at: Date | null, missing: number) => (at ? at.getTime() : missing);

export function buildAccountsPage(
  input: BusinessInput,
  query: { group: BusinessGroup; q?: string; page: number; pageSize: number },
): PlatformAccountsPage {
  const rows = classifyAll(input);
  const groupCounts = Object.fromEntries(
    BUSINESS_GROUP_KEYS.map((group) => [group, rows.filter((row) => (BUSINESS_GROUPS[group] as readonly BusinessSituation[]).includes(row.situation)).length]),
  ) as Record<BusinessGroup, number>;

  const wanted = BUSINESS_GROUPS[query.group] as readonly BusinessSituation[];
  const needle = query.q?.trim().toLowerCase();
  const filtered = rows.filter((row) => wanted.includes(row.situation)
    && (!needle || [row.store.name, row.store.slug, row.store.ownerEmail ?? ""].some((text) => text.toLowerCase().includes(needle))));
  // Ordem de trabalho: quem deve há mais tempo / vence primeiro em cima; nas inativas, quem saiu por último (ainda dá para recuperar).
  filtered.sort((a, b) => {
    if (query.group === "all" || query.group === "blocked") return collator.compare(a.store.name, b.store.name);
    if (query.group === "inactive") return time(b.dueAt, 0) - time(a.dueAt, 0);
    return time(a.dueAt, Number.MAX_SAFE_INTEGER) - time(b.dueAt, Number.MAX_SAFE_INTEGER);
  });

  const start = (query.page - 1) * query.pageSize;
  const accounts: PlatformAccountRow[] = filtered.slice(start, start + query.pageSize).map((row) => ({
    storeId: row.store.id,
    name: row.store.name,
    slug: row.store.slug,
    ownerEmail: row.store.ownerEmail,
    whatsapp: row.store.whatsapp,
    createdAt: row.store.createdAt.toISOString(),
    situation: row.situation,
    planCode: row.store.subscription?.plan?.code ?? null,
    planName: row.store.subscription?.plan?.name ?? null,
    priceCents: row.priceCents,
    dueAt: row.dueAt?.toISOString() ?? null,
    daysToDue: daysTo(row.dueAt, input.now),
    lastPaymentAt: row.lastPaidAt?.toISOString() ?? null,
    lastPaymentCents: row.lastPaidCents,
    paidTotalCents: row.paidTotalCents,
  }));
  return { group: query.group, dueDays: input.dueDays, total: filtered.length, page: query.page, pageSize: query.pageSize, groupCounts, accounts };
}
