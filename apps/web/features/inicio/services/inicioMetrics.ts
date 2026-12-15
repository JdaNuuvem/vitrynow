import type { ReportDay, ReportRange, ReportSummary, ReportTopProduct } from "@/core/domain/reports";
import type { Order } from "@/core/domain/orders";
import { applySaleDefinition, awaitingInRange } from "./salesDefinition";
import { toDateInput, toReportRange } from "@/features/relatorios/dateRange";

export type DayPoint = { date: string; orderCount: number | null; revenueCents: number | null };
export const periodLabels = { today: "Hoje", week: "Últimos 7 dias", month: "Este mês" } as const;
export type SalesPeriod = keyof typeof periodLabels;

export type InicioMetrics = {
  revenueCents?: number;
  tipCents?: number;
  awaiting: { count: number; cents?: number };
  awaitingKnown: boolean;
  chartExact: boolean;
  orderCount: number;
  customerCount: number;
  averageTicketCents?: number;
  week: { orderCount: number; revenueCents?: number };
  orderTypes: { delivery: number; table: number; pickup: number };
  topProducts: ReportTopProduct[];
  monthSeries: DayPoint[];
};

// SSOT D1: períodos e séries no calendário da LOJA (`timeZone`; sem ele, o fuso padrão).
export function todayRange(now: Date, timeZone?: string): ReportRange {
  const today = toDateInput(now, timeZone);
  // O servidor inclui o último dia inteiro a partir de "to".
  return toReportRange({ from: today, to: today }, timeZone);
}

export function monthRange(now: Date, timeZone?: string): ReportRange {
  const today = toDateInput(now, timeZone);
  return toReportRange({ from: today.slice(0, 8) + "01", to: today }, timeZone);
}

export function weekRange(now: Date, timeZone?: string): ReportRange {
  const to = toDateInput(now, timeZone);
  const first = new Date(to + "T00:00:00Z");
  first.setUTCDate(first.getUTCDate() - 6);
  return toReportRange({ from: first.toISOString().slice(0, 10), to }, timeZone);
}

export function buildPeriodSeries(byDay: ReportDay[], range: ReportRange, timeZone?: string): DayPoint[] {
  const first = toDateInput(range.from, timeZone);
  const last = toDateInput(range.to, timeZone);
  const byDate = new Map(byDay.map((entry) => [entry.date, entry]));
  const series: DayPoint[] = [];
  // Percorre datas do calendário da loja, inclusive na virada do mês e do ano.
  const cursor = new Date(first + "T00:00:00Z");
  const end = new Date(last + "T00:00:00Z");
  while (cursor <= end) {
    const date = cursor.toISOString().slice(0, 10);
    const entry = byDate.get(date);
    series.push({ date, orderCount: entry?.orderCount ?? null, revenueCents: entry?.revenueCents ?? null });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return series;
}

export function buildMonthSeries(byDay: ReportDay[], now: Date, timeZone?: string): DayPoint[] {
  return buildPeriodSeries(byDay, monthRange(now, timeZone), timeZone);
}

export function buildPeriodMetrics(summary: ReportSummary, range: ReportRange, orders: Order[] | null, timeZone?: string) {
  const current = summary.openCount !== undefined || summary.ruleChangedAt !== undefined;
  const awaiting = !current && orders ? awaitingInRange(orders, range) : null;
  const legacy = !current && summary.revenueCents !== undefined
    ? applySaleDefinition({ ...summary, revenueCents: summary.revenueCents }, awaiting, timeZone)
    : undefined;
  const countOf = (type: string) => Math.max(0, (summary.byType[type]?.count ?? 0) - (legacy && awaiting ? awaiting.filter((order) => order.type === type).length : 0));
  return {
    revenueCents: legacy?.revenueCents ?? summary.revenueCents,
    tipCents: legacy?.tipCents ?? summary.tipCents,
    orderCount: legacy?.salesCount ?? summary.orderCount,
    averageTicketCents: legacy?.averageTicketCents ?? summary.averageTicketCents,
    awaiting: legacy?.awaiting ?? { count: summary.openCount ?? 0, cents: summary.openCents },
    awaitingKnown: legacy?.awaitingKnown ?? (summary.openCount !== undefined),
    chartExact: legacy?.chartExact ?? true,
    byDay: legacy?.byDay ?? summary.byDay,
    orderTypes: { delivery: countOf("DELIVERY"), table: countOf("MESA"), pickup: countOf("BALCAO") },
  };
}

export function buildInicioMetrics(month: ReportSummary, week: ReportSummary, now: Date, orders: Order[] | null = null, timeZone?: string): InicioMetrics {
  const monthSales = buildPeriodMetrics(month, monthRange(now, timeZone), orders, timeZone);
  const weekSales = buildPeriodMetrics(week, weekRange(now, timeZone), orders, timeZone);
  return {
    ...monthSales,
    customerCount: month.customerCount,
    week: { orderCount: weekSales.orderCount, revenueCents: weekSales.revenueCents },
    topProducts: month.topProducts,
    monthSeries: buildMonthSeries(monthSales.byDay, now, timeZone),
  };
}
