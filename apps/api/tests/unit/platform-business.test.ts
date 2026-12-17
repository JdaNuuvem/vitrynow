import { describe, expect, it } from "vitest";
import {
  buildAccountsPage,
  buildBusinessOverview,
  classifyStore,
  lastMonths,
  monthKey,
  type BusinessInput,
  type BusinessStoreInput,
} from "../../src/lib/business/platformBusiness";
import { DEFAULT_STORE_TIMEZONE } from "../../src/lib/storeTime";

// GESTÃO DA PLATAFORMA: a situação de cada loja, o dinheiro e as estimativas, por tabela (função pura, relógio fixo).
const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-13T15:00:00Z");
const at = (days: number) => new Date(NOW.getTime() + days * DAY);
const BASICO = { code: "BASICO", name: "Básico", priceCents: 18000 };
const PREMIUM = { code: "PREMIUM", name: "Premium", priceCents: 25000 };

function store(id: string, sub: BusinessStoreInput["subscription"], extra: Partial<BusinessStoreInput> = {}): BusinessStoreInput {
  return { id, name: `Loja ${id}`, slug: `loja-${id.toLowerCase()}`, createdAt: at(-120), whatsapp: null, ownerEmail: `${id.toLowerCase()}@teste.com`, manualSuspended: false, subscription: sub, ...extra };
}
const trial = (endsIn: number) => ({ status: "TRIAL" as const, trialEndsAt: at(endsIn), currentPeriodEnd: null, plan: null });
const active = (trialEnded: number, periodEnd: number, plan = BASICO) => ({ status: "ACTIVE" as const, trialEndsAt: at(trialEnded), currentPeriodEnd: at(periodEnd), plan });
const canceled = (trialEnded: number, periodEnd: number, plan = BASICO) => ({ status: "CANCELED" as const, trialEndsAt: at(trialEnded), currentPeriodEnd: at(periodEnd), plan });

// Uma loja por situação (dueDays = 7, teste de 7 dias):
const STORES: BusinessStoreInput[] = [
  store("A", trial(10)), //                 em teste
  store("B", trial(3)), //                  teste termina em 3 dias
  store("C", active(-60, 20)), //           pagante em dia
  store("D", active(-15, 6, PREMIUM)), //   pagante que vence em 6 dias (perto de dever)
  store("E", canceled(-100, 10)), //        cancelou, período ainda corre
  store("F", active(-40, -3)), //           devendo há 3 dias (Consulta)
  store("G", active(-50, -10)), //          devendo há 10 dias (suspensa)
  store("H", trial(-2)), //                 teste acabou há 2 dias, sem assinar
  store("I", trial(-20)), //                teste acabou há 20 dias: saiu
  store("J", canceled(-80, -1)), //         cancelou e venceu: saiu
  store("K", active(-30, 25), { manualSuspended: true, whatsapp: "5521999990000" }), // bloqueada pela equipe
  store("L", null, { createdAt: at(-2) }), // sem linha de assinatura: teste desde o cadastro (termina em 5 dias)
];

const pay = (storeId: string, iso: string, amountCents = 18000) => ({ storeId, amountCents, createdAt: new Date(iso) });

function input(overrides: Partial<BusinessInput> = {}): BusinessInput {
  return {
    now: NOW,
    timeZone: DEFAULT_STORE_TIMEZONE,
    dueDays: 7,
    trialDays: 7,
    trialPlanCode: "BASICO",
    stores: STORES,
    plans: [{ ...BASICO, active: true }, { ...PREMIUM, active: true }, { code: "ANTIGO", name: "Antigo", priceCents: 9900, active: false }],
    approved: [
      pay("C", "2026-10-14T15:00:00Z"),
      pay("C", "2026-11-13T15:00:00Z"), // renovação (não é o 1º pagamento) dentro de 90 dias
      pay("D", "2026-12-01T15:00:00Z", 25000),
      pay("F", "2026-11-10T15:00:00Z"),
      pay("G", "2026-11-03T15:00:00Z"),
      pay("J", "2026-10-01T15:00:00Z"),
    ],
    refunded: [pay("C", "2026-12-02T15:00:00Z", 5000)],
    ...overrides,
  };
}

describe("gestão da plataforma: situação de cada loja", () => {
  it.each([
    ["A", "trial"], ["B", "trial_ending"], ["C", "paying"], ["D", "due_soon"], ["E", "canceling"], ["F", "overdue"],
    ["G", "suspended"], ["H", "trial_expired"], ["I", "churned"], ["J", "churned"], ["K", "blocked"], ["L", "trial_ending"],
  ])("loja %s → %s", (id, expected) => {
    const subject = STORES.find((candidate) => candidate.id === id)!;
    expect(classifyStore(subject, NOW, 7, 7).situation).toBe(expected);
  });

  it("o bloqueio manual não esconde a situação da assinatura (usada nas taxas)", () => {
    expect(classifyStore(STORES.find((s) => s.id === "K")!, NOW, 7, 7).base).toBe("paying");
  });

  it("a janela de 'perto de vencer' muda com dueDays", () => {
    expect(classifyStore(STORES.find((s) => s.id === "D")!, NOW, 3, 7).situation).toBe("paying");
    expect(classifyStore(STORES.find((s) => s.id === "A")!, NOW, 15, 7).situation).toBe("trial_ending");
  });
});

describe("gestão da plataforma: resumo", () => {
  const overview = buildBusinessOverview(input());

  it("conta cada loja numa situação só (a soma fecha com o total)", () => {
    const { total, ...bySituation } = overview.counts;
    expect(total).toBe(12);
    expect(Object.values(bySituation).reduce((a, b) => a + b, 0)).toBe(12);
    expect(bySituation).toMatchObject({ paying: 1, due_soon: 1, canceling: 1, overdue: 1, suspended: 1, trial: 1, trial_ending: 2, trial_expired: 1, churned: 2, blocked: 1 });
  });

  it("dinheiro: MRR só de quem paga e está em dia (sem cancelado nem bloqueado); atraso separado por fase", () => {
    expect(overview.money).toMatchObject({
      mrrCents: 43000, arrCents: 516000, arpaCents: 21500, payingCount: 2,
      receivedThisMonthCents: 25000, receivedLastMonthCents: 54000, received12mCents: 115000,
      dueSoonCents: 25000, overdueCents: 18000, suspendedCents: 18000,
    });
  });

  it("taxas de 90 dias: conversão do teste e renovação", () => {
    // terminaram o teste em 90 dias: C D F G H I J K (8); viraram pagantes: C D F G J K (6)
    expect(overview.rates).toMatchObject({ trialsEnded90: 8, trialsConverted90: 6, trialConversion: 0.75, renewed90: 1, lost90: 2, lost30: 2 });
    expect(overview.rates.renewal).toBeCloseTo(1 / 3);
  });

  it("estimativa de 30 dias = renovações × taxa de renovação + testes terminando × conversão × preço do plano do teste", () => {
    expect(overview.forecast).toMatchObject({
      renewalsDue: 2, renewalsDueCents: 43000, renewalsExpectedCents: 14333,
      trialsEnding: 3, conversionsExpected: 2.3, conversionsExpectedCents: 40500, trialPlanPriceCents: 18000,
      next30Cents: 54833,
    });
  });

  it("sem histórico: renovação conta 100% e conversão 0% (a estimativa não inventa cliente)", () => {
    const empty = buildBusinessOverview(input({ approved: [pay("C", "2026-11-13T15:00:00Z")], stores: STORES.filter((s) => ["A", "C"].includes(s.id)) }));
    // nenhuma renovação nem perda em 90 dias: sem base para a taxa
    expect(empty.rates.renewal).toBeNull();
    expect(empty.forecast.renewalRateAssumed).toBe(1);
    expect(empty.forecast.renewalsExpectedCents).toBe(18000);
    const noTrials = buildBusinessOverview(input({ approved: [], stores: [STORES[0]] }));
    expect(noTrials.rates.trialConversion).toBeNull();
    expect(noTrials.forecast.conversionRateAssumed).toBe(0);
    expect(noTrials.forecast.next30Cents).toBe(0);
  });

  it("série de 12 meses no fuso da operação: recebido, devolvido, lojas novas, novos pagantes e quem não renovou", () => {
    expect(overview.monthly).toHaveLength(12);
    expect(overview.monthly[0].month).toBe("2026-01");
    const byMonth = Object.fromEntries(overview.monthly.map((m) => [m.month, m]));
    expect(byMonth["2026-10"]).toMatchObject({ receivedCents: 36000, payments: 2, newPaying: 2 });
    expect(byMonth["2026-11"]).toMatchObject({ receivedCents: 54000, payments: 3, newPaying: 2 });
    expect(byMonth["2026-12"]).toMatchObject({ receivedCents: 25000, payments: 1, newPaying: 1, refundedCents: 5000, lost: 2, newStores: 1 });
  });

  it("planos: pagantes e MRR por plano; plano inativo sem pagante some", () => {
    expect(overview.plans).toEqual([
      { code: "BASICO", name: "Básico", priceCents: 18000, paying: 1, mrrCents: 18000 },
      { code: "PREMIUM", name: "Premium", priceCents: 25000, paying: 1, mrrCents: 25000 },
    ]);
  });

  it("mês no fuso: 02:00 UTC do dia 1º ainda é o mês anterior em Brasília; a virada do ano fecha 12 meses", () => {
    expect(monthKey(new Date("2026-12-01T02:00:00Z"), DEFAULT_STORE_TIMEZONE)).toBe("2026-11");
    const months = lastMonths(new Date("2027-01-15T12:00:00Z"), DEFAULT_STORE_TIMEZONE);
    expect(months[0]).toBe("2026-02");
    expect(months.at(-1)).toBe("2027-01");
  });
});

describe("gestão da plataforma: lista de clientes", () => {
  it("devendo: quem deve há mais tempo primeiro, com dias de atraso e último pagamento", () => {
    const page = buildAccountsPage(input(), { group: "overdue", page: 1, pageSize: 20 });
    expect(page.accounts.map((row) => [row.storeId, row.situation, row.daysToDue])).toEqual([["G", "suspended", -10], ["F", "overdue", -3]]);
    expect(page.accounts[1]).toMatchObject({ lastPaymentCents: 18000, paidTotalCents: 18000, planCode: "BASICO", priceCents: 18000 });
  });

  it("abas: contagem de cada uma; perto de vencer junta pagante e teste", () => {
    const page = buildAccountsPage(input(), { group: "due_soon", page: 1, pageSize: 20 });
    expect(page.groupCounts).toEqual({ overdue: 2, due_soon: 3, trial: 3, paying: 3, inactive: 3, blocked: 1, all: 12 });
    expect(page.accounts.map((row) => row.storeId)).toEqual(["B", "L", "D"]);
  });

  it("inativas: quem saiu por último primeiro (ainda dá para recuperar)", () => {
    const page = buildAccountsPage(input(), { group: "inactive", page: 1, pageSize: 20 });
    expect(page.accounts.map((row) => row.storeId)).toEqual(["J", "H", "I"]);
  });

  it("busca por nome, slug ou e-mail; paginação", () => {
    expect(buildAccountsPage(input(), { group: "all", q: "loja-k", page: 1, pageSize: 20 }).accounts.map((row) => [row.storeId, row.whatsapp])).toEqual([["K", "5521999990000"]]);
    expect(buildAccountsPage(input(), { group: "all", q: "F@TESTE", page: 1, pageSize: 20 }).total).toBe(1);
    const second = buildAccountsPage(input(), { group: "all", page: 2, pageSize: 5 });
    expect(second.total).toBe(12);
    expect(second.accounts).toHaveLength(5);
  });
});
