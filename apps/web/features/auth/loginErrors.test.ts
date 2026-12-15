import { describe, expect, it } from "vitest";
import { INVALID_CREDENTIALS_MESSAGE, SERVER_UNAVAILABLE_MESSAGE, loginErrorMessage, ticketIsDead } from "./loginErrors";

describe("loginErrorMessage (A19)", () => {
  it("só 401/400 é senha errada", () => {
    expect(loginErrorMessage({ status: 401, error: "credenciais inválidas" })).toBe(INVALID_CREDENTIALS_MESSAGE);
    expect(loginErrorMessage({ status: 400 })).toBe(INVALID_CREDENTIALS_MESSAGE);
  });
  it("servidor ocupado, fora do ar ou sem rede dizem o que aconteceu", () => {
    expect(loginErrorMessage({ status: 503, code: "SERVER_BUSY", error: "x" })).toBe("O sistema está ocupado agora. Tente de novo em instantes.");
    expect(loginErrorMessage({ status: 500, error: "Não foi possível concluir a ação. Tente de novo." })).toBe(SERVER_UNAVAILABLE_MESSAGE);
    expect(loginErrorMessage(null)).toBe(SERVER_UNAVAILABLE_MESSAGE);
  });
  it("429 usa o texto do bloqueio (catálogo ou API)", () => {
    expect(loginErrorMessage({ status: 429, code: "LOGIN_LOCKED", error: "x" })).toMatch(/Muitas tentativas de entrar/);
    expect(loginErrorMessage({ status: 429 })).toMatch(/Muitas tentativas/);
  });
  it("ticket vencido ou trancado manda de volta para a senha", () => {
    expect(ticketIsDead("TWO_FACTOR_LOCKED")).toBe(true);
    expect(ticketIsDead("TWO_FACTOR_TICKET_EXPIRED")).toBe(true);
    expect(ticketIsDead("TWO_FACTOR_CODE_INVALID")).toBe(false);
  });
});
