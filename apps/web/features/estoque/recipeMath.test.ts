import { describe, expect, it } from "vitest";
import { costShare, lineCostCents } from "./recipeMath";

describe("contas da receita", () => {
  it("custo da linha: quantidade base × custo médio (milésimos de centavo)", () => {
    expect(lineCostCents(180, 4_000)).toBe(720); // 180 g a R$ 40/kg = R$ 7,20
    expect(lineCostCents(null, 4_000)).toBe(0);
    expect(lineCostCents(10, undefined)).toBe(0);
  });
  it("peso do custo no preço com faixas", () => {
    expect(costShare(1000, 4000)).toEqual({ percent: 25, tone: "ok" });
    expect(costShare(1600, 4000).tone).toBe("warn");
    expect(costShare(2000, 4000).tone).toBe("danger");
    expect(costShare(0, 4000)).toEqual({ percent: null, tone: "none" });
    expect(costShare(100, undefined).tone).toBe("none");
  });
});
