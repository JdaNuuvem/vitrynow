import type { PlatformPartnerCommission } from "@meucardapio/shared-types";
import { describe, expect, it } from "vitest";
import { commissionNote, pendingUntil, RATE_SUMMARY, untilFromInput } from "./partnersModel";

const commission = (over: Partial<PlatformPartnerCommission>): PlatformPartnerCommission => ({
  id: "c", kind: "MONTHLY", status: "pending", storeId: "s", storeName: "Loja", baseCents: 10000, rateBps: 500, amountCents: 500,
  earnedAt: "2026-12-10T15:00:00.000Z", payoutId: null, cancelReason: null, ...over,
});

describe("parceiros: contas de tela", () => {
  it("regra dos percentuais vem de shared-types", () => {
    expect(RATE_SUMMARY).toBe("30% da implementação e 5% de cada mensalidade");
  });

  it("'pagar até' = fim do dia no fuso da operação; hoje = agora", () => {
    expect(untilFromInput("2026-12-10", new Date("2026-12-14T15:00:00.000Z"))).toBe("2026-12-11T02:59:59.999Z");
    const now = new Date("2026-12-14T15:00:00.000Z");
    expect(untilFromInput("2026-12-14", now)).toBe(now.toISOString());
  });

  it("total a pagar: só as em aberto até a data, com estorno negativo descontado", () => {
    const list = [
      commission({ id: "a", amountCents: 45000, kind: "IMPLEMENTATION", earnedAt: "2026-12-01T15:00:00.000Z" }),
      commission({ id: "b", amountCents: -500, kind: "REVERSAL", earnedAt: "2026-12-05T15:00:00.000Z" }),
      commission({ id: "c", amountCents: 1250, earnedAt: "2026-12-12T15:00:00.000Z" }),
      commission({ id: "d", amountCents: 900, status: "paid", payoutId: "p", earnedAt: "2026-11-30T15:00:00.000Z" }),
      commission({ id: "e", amountCents: 700, status: "canceled", earnedAt: "2026-12-02T15:00:00.000Z" }),
    ];
    const upTo = pendingUntil(list, "2026-12-11T02:59:59.999Z");
    expect(upTo.items.map((c) => c.id)).toEqual(["a", "b"]);
    expect(upTo.totalCents).toBe(44500);
    expect(pendingUntil(list, "2026-12-14T00:00:00.000Z").totalCents).toBe(45750);
  });

  it("nota da situação: motivo do cancelamento ou o desconto do estorno", () => {
    expect(commissionNote(commission({ status: "canceled", cancelReason: "Mensalidade devolvida ao cliente" }))).toBe("Mensalidade devolvida ao cliente");
    expect(commissionNote(commission({ kind: "REVERSAL", amountCents: -500 }))).toBe("Descontado do próximo pagamento");
    expect(commissionNote(commission({}))).toBeNull();
  });
});
