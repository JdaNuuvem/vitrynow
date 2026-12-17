// Achados da auditoria de 16/12/2026 (os números BUG-0xx são os dela) que não tinham casa em outro arquivo de teste.
import { describe, expect, it } from "vitest";
import { registerStoreSchema, STORE_SLUG_PATTERN } from "@meucardapio/shared-types";
import { buildBusinessOverview, type BusinessInput } from "../src/lib/business/platformBusiness";
import { tableLabelOf } from "../src/lib/printable";
import { visibleTimeline } from "../src/routes/storefront";

describe("achados da auditoria", () => {
  it("BUG-002: endereço só com hífens, ou com hífen nas pontas, é recusado (também no cadastro)", () => {
    for (const bad of ["---", "-", "-loja", "loja-", "Loja", "lo ja", "", "a".repeat(81)]) expect(STORE_SLUG_PATTERN.test(bad), bad).toBe(false);
    for (const good of ["a", "7", "loja", "minha-loja-2", "a--b", "a".repeat(80)]) expect(STORE_SLUG_PATTERN.test(good), good).toBe(true);
    expect(registerStoreSchema.shape.slug.safeParse("---").success).toBe(false);
  });

  it("BUG-042: loja ativa que nunca pagou (cortesia) não soma em receita nem em pagantes", () => {
    const now = new Date("2026-12-17T12:00:00Z");
    const plan = { code: "PREMIUM", name: "Premium", priceCents: 25000 };
    const store = (id: string) => ({
      id, name: id, slug: id, createdAt: new Date("2026-10-01T12:00:00Z"), whatsapp: null, ownerEmail: null, manualSuspended: false,
      subscription: { status: "ACTIVE" as const, trialEndsAt: new Date("2026-10-15T12:00:00Z"), currentPeriodEnd: new Date("2026-12-20T12:00:00Z"), plan },
    });
    const input: BusinessInput = {
      now, timeZone: "America/Sao_Paulo", dueDays: 7, trialDays: 7, trialPlanCode: "PREMIUM", plans: [{ ...plan, active: true }],
      stores: [store("cortesia"), store("pagou")], approved: [{ storeId: "pagou", amountCents: 25000, createdAt: new Date("2026-11-20T12:00:00Z") }], refunded: [],
    };
    const { money, counts, forecast } = buildBusinessOverview(input);
    expect(money).toMatchObject({ mrrCents: 25000, arrCents: 300000, arpaCents: 25000, payingCount: 1, dueSoonCents: 25000 });
    expect(forecast.renewalsDue).toBe(1);
    expect(counts.total).toBe(2);
    expect(buildBusinessOverview({ ...input, approved: [] }).money).toMatchObject({ mrrCents: 0, arpaCents: 0, payingCount: 0 });
  });

  it("BUG-006: o nome da mesa não repete 'Mesa'", () => {
    expect(["12", "Mesa 1", "mesa 4", "Varanda"].map(tableLabelOf)).toEqual(["Mesa 12", "Mesa 1", "mesa 4", "Mesa Varanda"]);
  });

  it("BUG-014: linha do tempo com desfazer, refazer e cancelar", () => {
    const h = (...entries: string[]) => entries.map((e) => ({ kind: e.split(":")[0], status: e.split(":")[1] }));
    const steps = (...entries: string[]) => visibleTimeline(h(...entries)).map((e) => e.status);
    expect(steps("ADVANCE:CONFIRMADO", "ADVANCE:EM_PREPARO", "UNDO:CONFIRMADO", "ADVANCE:EM_PREPARO")).toEqual(["CONFIRMADO", "EM_PREPARO"]);
    expect(steps("ADVANCE:CONFIRMADO", "UNDO:PENDENTE")).toEqual([]);
    expect(steps("ADVANCE:CONFIRMADO", "ADVANCE:EM_PREPARO", "ADVANCE:PRONTO", "ADVANCE:PRONTO", "CANCEL:CANCELADO")).toEqual(["CONFIRMADO", "EM_PREPARO", "PRONTO", "CANCELADO"]);
  });
});
