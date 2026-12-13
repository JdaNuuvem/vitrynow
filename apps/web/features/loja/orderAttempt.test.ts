import { describe, expect, it } from "vitest";
import { attemptFor, keepsAttempt, newAttemptKey } from "./orderAttempt";

describe("chave da tentativa de pedido (S-05/C2)", () => {
  it("formato aceito pela API (8 a 100 caracteres, sem espaço) e diferente a cada tentativa", () => {
    const a = newAttemptKey();
    expect(a).toMatch(/^[A-Za-z0-9._:-]{8,100}$/);
    expect(newAttemptKey()).not.toBe(a);
  });

  it("mesmo conteúdo reusa a chave; conteúdo mudou ganha chave nova", () => {
    const first = attemptFor(null, "{a}");
    expect(attemptFor(first, "{a}")).toBe(first);
    expect(attemptFor(first, "{b}").key).not.toBe(first.key);
  });

  it("só guarda a chave quando o resultado é desconhecido (rede caiu) ou o 1º envio ainda está em andamento", () => {
    expect(keepsAttempt({ ok: false, status: 503 })).toBe(true);
    expect(keepsAttempt({ ok: false, status: 0 })).toBe(true);
    expect(keepsAttempt({ ok: false, status: 504 })).toBe(true);
    expect(keepsAttempt({ ok: false, status: 409, code: "ORDER_IN_PROGRESS" })).toBe(true);
    expect(keepsAttempt({ ok: true })).toBe(false);
    expect(keepsAttempt({ ok: false, status: 409, code: "STORE_CLOSED" })).toBe(false);
    expect(keepsAttempt({ ok: false, status: 400 })).toBe(false);
    expect(keepsAttempt({ ok: false, status: 503, code: "STORE_UNAVAILABLE" })).toBe(false);
  });
});
