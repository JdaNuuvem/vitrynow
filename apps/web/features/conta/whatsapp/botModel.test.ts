import { describe, expect, it } from "vitest";
import { type BotStatus, formatPairingCode, formatWhatsappNumber, overallBadge, secondsUntil, testDestination } from "./botModel";

const base: BotStatus = {
  feature: { available: true },
  serverConfigured: true,
  provisionable: true,
  instanceName: "loja",
  connection: { state: "open", number: "5521999999999", connectedNumber: "5521999999999", profileName: "Loja", sameNumber: true },
};

describe("overallBadge", () => {
  it("segue plano, servidor e conexão nessa ordem", () => {
    expect(overallBadge({ ...base, feature: { available: false } }).label).toBe("Indisponível no plano");
    expect(overallBadge({ ...base, serverConfigured: false }).label).toBe("Aguardando servidor");
    expect(overallBadge(base)).toEqual({ tone: "success", label: "Conectado" });
    expect(overallBadge({ ...base, connection: { ...base.connection, state: "connecting" } }).label).toBe("Conectando");
    expect(overallBadge({ ...base, connection: { ...base.connection, state: "close" } }).tone).toBe("danger");
    expect(overallBadge({ ...base, connection: { ...base.connection, state: null } }).label).toBe("Desconectado");
  });
});

describe("formatWhatsappNumber", () => {
  it("mostra o número do Brasil com DDD", () => {
    expect(formatWhatsappNumber("5521999999999")).toBe("(21) 99999-9999");
    expect(formatWhatsappNumber("552133334444")).toBe("(21) 3333-4444");
    expect(formatWhatsappNumber("21999999999")).toBe("(21) 99999-9999");
  });
  it("fora do padrão mostra os dígitos com +; vazio fica vazio", () => {
    expect(formatWhatsappNumber("14155550100")).toBe("(14) 15555-0100");
    expect(formatWhatsappNumber("351912345678")).toBe("+351912345678");
    expect(formatWhatsappNumber(null)).toBe("");
  });
});

describe("formatPairingCode", () => {
  it("separa o código de 8 em dois blocos", () => {
    expect(formatPairingCode("wzyeh1yy")).toBe("WZYE-H1YY");
    expect(formatPairingCode("WZYE-H1YY")).toBe("WZYE-H1YY");
    expect(formatPairingCode(null)).toBe("");
  });
});

describe("testDestination", () => {
  it("aceita só DDD + número e põe o 55", () => {
    expect(testDestination("(21) 99999-9999")).toBe("5521999999999");
    expect(testDestination("5521999999999")).toBe("5521999999999");
    expect(testDestination("99999")).toBeNull();
  });
});

describe("secondsUntil", () => {
  it("arredonda para cima e não fica negativo", () => {
    expect(secondsUntil(10_500, 0)).toBe(11);
    expect(secondsUntil(0, 5_000)).toBe(0);
  });
});
