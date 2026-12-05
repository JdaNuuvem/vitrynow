import { describe, expect, it } from "vitest";
import { firstPendingStep, normalizeClock, weekFromSimpleHours } from "./setupWizard";

const ALL = [true, true, true, true, true, true, true];

describe("assistente da primeira entrada", () => {
  it("continua do primeiro passo que falta", () => {
    expect(firstPendingStep({ STORE: true, ADDRESS: false, AREA: false, PAYMENT: false, APPEARANCE: true, HOURS: false })).toBe("ADDRESS");
    expect(firstPendingStep({ STORE: true, ADDRESS: true, AREA: false, PAYMENT: true, APPEARANCE: true, HOURS: true })).toBe("AREA");
    expect(firstPendingStep({ STORE: true, ADDRESS: true, AREA: true, PAYMENT: true, APPEARANCE: true, HOURS: true })).toBe("DONE");
  });

  it("entende a hora do jeito que o dono escreve", () => {
    expect(normalizeClock("9")).toBe("09:00");
    expect(normalizeClock("18h30")).toBe("18:30");
    expect(normalizeClock("1830")).toBe("18:30");
    expect(normalizeClock("23:5")).toBe("23:50");
    expect(normalizeClock("25")).toBe("25");
  });

  it("grade simples no mesmo dia", () => {
    const week = weekFromSimpleHours([false, true, true, true, true, true, false], "11:00", "15:00")!;
    expect(week[0]).toEqual([]);
    expect(week[1]).toEqual([{ start: "11:00", end: "15:00" }]);
    expect(week[6]).toEqual([]);
  });

  it("fechar depois da meia-noite passa para o dia seguinte (e sábado vira domingo)", () => {
    const week = weekFromSimpleHours([false, false, false, false, false, true, true], "18:00", "02:00")!;
    expect(week[5]).toEqual([{ start: "18:00", end: "24:00" }]);
    expect(week[6]).toEqual([{ start: "00:00", end: "02:00" }, { start: "18:00", end: "24:00" }]);
    expect(week[0]).toEqual([{ start: "00:00", end: "02:00" }]);
    expect(weekFromSimpleHours(ALL, "18:00", "00:00")![3]).toEqual([{ start: "18:00", end: "24:00" }]);
  });

  it("recusa hora inválida ou abrir e fechar na mesma hora", () => {
    expect(weekFromSimpleHours(ALL, "18:00", "18:00")).toBeNull();
    expect(weekFromSimpleHours(ALL, "9", "18:00")).toBeNull();
  });
});
