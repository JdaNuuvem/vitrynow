import { describe, expect, it } from "vitest";
import { normalizeTime, timezoneLabel } from "./timeInput";

describe("hora escrita do jeito do dono (FACIL)", () => {
  it("vira HH:MM", () => {
    expect(normalizeTime("11h")).toBe("11:00");
    expect(normalizeTime("9")).toBe("09:00");
    expect(normalizeTime("9:30")).toBe("09:30");
    expect(normalizeTime("11h30")).toBe("11:30");
    expect(normalizeTime("1130")).toBe("11:30");
    expect(normalizeTime(" 18 h ")).toBe("18:00");
    expect(normalizeTime("24:00")).toBe("24:00");
  });
  it("o que não é hora fica como está", () => {
    expect(normalizeTime("25h")).toBe("25h");
    expect(normalizeTime("9:75")).toBe("9:75");
    expect(normalizeTime("meio-dia")).toBe("meio-dia");
  });
  it("fuso em palavras", () => {
    expect(timezoneLabel("America/Sao_Paulo")).toBe("horário de Brasília");
    expect(timezoneLabel("Europe/Lisbon")).toBe("fuso Europe/Lisbon");
  });
});
