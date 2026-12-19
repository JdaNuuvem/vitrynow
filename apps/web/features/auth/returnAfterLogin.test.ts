import { afterEach, describe, expect, it, vi } from "vitest";
import { rememberReturnAfterLogin, takeReturnAfterLogin } from "./returnAfterLogin";

const KEY = "vitry:voltar-depois-do-login";
afterEach(() => { sessionStorage.clear(); vi.useRealTimers(); });

describe("voltar depois do login", () => {
  it("sem pedido guardado vai para o Início; com pedido do programa da impressora volta para ele, uma vez só", () => {
    expect(takeReturnAfterLogin()).toBe("/dashboard");
    rememberReturnAfterLogin("/conectar-impressora?porta=50123&estado=x");
    expect(takeReturnAfterLogin()).toBe("/conectar-impressora?porta=50123&estado=x");
    expect(takeReturnAfterLogin()).toBe("/dashboard");
  });

  it("nunca vira redirecionamento aberto, nem com o valor adulterado", () => {
    for (const path of ["https://golpe.com", "//golpe.com", "/\\golpe.com", "/dashboard/caixa", "/conectar-impressora/../x?", "javascript:alert(1)"]) {
      rememberReturnAfterLogin(path);
      expect(takeReturnAfterLogin(), path).toBe("/dashboard");
      sessionStorage.setItem(KEY, JSON.stringify({ path, at: Date.now() }));
      expect(takeReturnAfterLogin(), path).toBe("/dashboard");
    }
    sessionStorage.setItem(KEY, "{estragado");
    expect(takeReturnAfterLogin()).toBe("/dashboard");
  });

  it("pedido velho não sequestra um login de mais tarde", () => {
    vi.useFakeTimers();
    rememberReturnAfterLogin("/conectar-impressora?porta=50123");
    vi.advanceTimersByTime(11 * 60 * 1000);
    expect(takeReturnAfterLogin()).toBe("/dashboard");
  });
});
