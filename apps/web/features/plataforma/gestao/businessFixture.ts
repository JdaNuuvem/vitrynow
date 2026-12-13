import type { BusinessMonth, PlatformAccountRow, PlatformAccountsPage, PlatformBusinessOverview } from "@meucardapio/shared-types";

// Retrato de exemplo para os testes da tela de gestão (mesmo formato de GET /api/platform/business).
const month = (m: string, receivedCents: number, extra: Partial<BusinessMonth> = {}): BusinessMonth =>
  ({ month: m, receivedCents, payments: receivedCents ? Math.round(receivedCents / 18000) : 0, refundedCents: 0, newStores: 1, newPaying: 0, lost: 0, ...extra });

export function overviewFixture(over: Partial<PlatformBusinessOverview> = {}): PlatformBusinessOverview {
  return {
    generatedAt: "2026-12-13T15:00:00.000Z",
    dueDays: 7,
    timezone: "UTC",
    counts: { paying: 1, due_soon: 1, canceling: 0, overdue: 2, suspended: 1, trial: 2, trial_ending: 1, trial_expired: 1, churned: 2, blocked: 1, total: 12 },
    money: {
      mrrCents: 43000, arrCents: 516000, arpaCents: 21500, payingCount: 2,
      receivedThisMonthCents: 25000, receivedLastMonthCents: 54000, received12mCents: 115000,
      dueSoonCents: 25000, overdueCents: 36000, suspendedCents: 18000,
    },
    rates: { trialConversion: 0.75, trialsEnded90: 8, trialsConverted90: 6, renewal: 1 / 3, renewed90: 1, lost90: 2, lost30: 1 },
    forecast: {
      next30Cents: 54833, renewalsDue: 2, renewalsDueCents: 43000, renewalsExpectedCents: 14333,
      trialsEnding: 3, conversionsExpected: 2.25, conversionsExpectedCents: 40500, trialPlanPriceCents: 18000,
      renewalRateAssumed: 1 / 3, conversionRateAssumed: 0.75,
    },
    monthly: [
      month("2026-01", 0), month("2026-02", 0), month("2026-03", 0), month("2026-04", 0), month("2026-05", 0), month("2026-06", 0),
      month("2026-07", 0), month("2026-08", 0), month("2026-09", 18000), month("2026-10", 18000),
      month("2026-11", 54000, { refundedCents: 18000, newPaying: 2, lost: 1 }), month("2026-12", 25000),
    ],
    plans: [
      { code: "BASICO", name: "Básico", priceCents: 18000, paying: 1, mrrCents: 18000 },
      { code: "PREMIUM", name: "Premium", priceCents: 25000, paying: 1, mrrCents: 25000 },
    ],
    ...over,
  };
}

export const accountFixture = (over: Partial<PlatformAccountRow> = {}): PlatformAccountRow => ({
  storeId: "loja-g",
  name: "Pizzaria Gama",
  slug: "pizzaria-gama",
  ownerEmail: "dono@gama.test",
  whatsapp: "5511987654321",
  createdAt: "2026-06-01T15:00:00.000Z",
  situation: "overdue",
  planCode: "BASICO",
  planName: "Básico",
  priceCents: 18000,
  dueAt: "2026-12-10T15:00:00.000Z",
  daysToDue: -3,
  lastPaymentAt: "2026-11-10T15:00:00.000Z",
  lastPaymentCents: 18000,
  paidTotalCents: 36000,
  ...over,
});

export function accountsFixture(over: Partial<PlatformAccountsPage> = {}): PlatformAccountsPage {
  return {
    group: "overdue",
    dueDays: 7,
    total: 2,
    page: 1,
    pageSize: 20,
    groupCounts: { overdue: 3, due_soon: 2, trial: 3, paying: 2, inactive: 3, blocked: 1, all: 12 },
    accounts: [
      accountFixture({ storeId: "loja-s", name: "Sushi Sigma", slug: "sushi-sigma", situation: "suspended", daysToDue: -10, dueAt: "2026-12-03T15:00:00.000Z", whatsapp: null }),
      accountFixture(),
    ],
    ...over,
  };
}
