import { afterEach, describe, expect, it, vi } from "vitest";
import { ATTEMPT_MAX_AGE_MS, attemptFor, attemptStorageKey, beginAttempt, keepsAttempt, newAttemptKey, readAttempt, settleAttempt } from "./orderAttempt";

describe("chave da tentativa de pedido (S-05/C2)", () => {
  it("formato aceito pela API (8 a 100 caracteres, sem espaço) e diferente a cada tentativa", () => {
    const a = newAttemptKey();
    expect(a).toMatch(/^[A-Za-z0-9._:-]{8,100}$/);
    expect(a).toMatch(/^vitrine-/);
    expect(newAttemptKey("mesa")).toMatch(/^mesa-[0-9a-f]{32}$/);
    expect(newAttemptKey()).not.toBe(a);
  });

  it("mesmo conteúdo reusa a chave; conteúdo mudou ganha chave nova", () => {
    const first = attemptFor(null, "{a}");
    expect(attemptFor(first, "{a}")).toBe(first);
    expect(attemptFor(first, "{b}").key).not.toBe(first.key);
  });

  it("tentativa mais velha que a janela do servidor (24 h) não é reusada", () => {
    const first = attemptFor(null, "{a}", "vitrine", 1_000);
    expect(attemptFor(first, "{a}", "vitrine", 1_000 + ATTEMPT_MAX_AGE_MS).key).not.toBe(first.key);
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

describe("tentativa guardada na aba (P3: sobrevive a recarregar a página)", () => {
  afterEach(() => {
    sessionStorage.clear();
    vi.restoreAllMocks();
  });
  const vitrine = { slug: "loja" };
  const mesa = { slug: "loja", table: "mcq_mesa7" };
  const corpo = JSON.stringify({ customerName: "Maria", customerPhone: "21999999999", address: "Rua das Flores, 10", items: [{ productId: "p1", quantity: 2 }] });
  const rede = { ok: false, status: 503 };

  it("guarda só a chave, a impressão digital e a hora: nunca nome, telefone, endereço ou itens; só no sessionStorage", () => {
    const attempt = beginAttempt(vitrine, null, corpo);
    const raw = sessionStorage.getItem(attemptStorageKey(vitrine)) as string;
    expect(Object.keys(JSON.parse(raw)).sort()).toEqual(["fingerprint", "key", "startedAt"]);
    expect(JSON.parse(raw).key).toBe(attempt.key);
    for (const dado of ["Maria", "21999999999", "Flores", "p1"]) expect(raw).not.toContain(dado);
    expect(localStorage.length).toBe(0);
  });

  it("falha de rede e página recarregada (memória vazia): o mesmo conteúdo reusa a chave guardada", () => {
    const first = beginAttempt(mesa, null, corpo, "mesa");
    expect(settleAttempt(mesa, first, rede)).toBe(true);
    const depoisDeRecarregar = beginAttempt(mesa, null, corpo, "mesa");
    expect(depoisDeRecarregar.key).toBe(first.key);
    expect(first.key).toMatch(/^mesa-[0-9a-f]{32}$/);
  });

  it("carrinho diferente ganha chave nova, que passa a ser a guardada", () => {
    const first = beginAttempt(mesa, null, corpo, "mesa");
    const outro = beginAttempt(mesa, null, JSON.stringify({ items: [{ productId: "p2", quantity: 1 }] }), "mesa");
    expect(outro.key).not.toBe(first.key);
    expect(readAttempt(mesa)?.key).toBe(outro.key);
  });

  it("pedido criado (ou recusa definitiva) apaga a tentativa: o próximo pedido, mesmo igual, ganha chave nova", () => {
    const first = beginAttempt(vitrine, null, corpo);
    expect(settleAttempt(vitrine, first, { ok: true })).toBe(false);
    expect(sessionStorage.getItem(attemptStorageKey(vitrine))).toBeNull();
    expect(beginAttempt(vitrine, null, corpo).key).not.toBe(first.key);
    const recusada = beginAttempt(vitrine, null, corpo);
    expect(settleAttempt(vitrine, recusada, { ok: false, status: 409, code: "IDEMPOTENCY_KEY_REUSED" })).toBe(false);
    expect(readAttempt(vitrine)).toBeNull();
  });

  it("encerrar uma tentativa antiga não apaga a de outro envio", () => {
    const antiga = beginAttempt(vitrine, null, corpo);
    const nova = beginAttempt(vitrine, null, "{outro}");
    settleAttempt(vitrine, antiga, { ok: true });
    expect(readAttempt(vitrine)?.key).toBe(nova.key);
  });

  it("escopos separados: vitrine, uma mesa e outra mesa (e outra loja) não compartilham chave", () => {
    const naVitrine = beginAttempt(vitrine, null, corpo);
    const naMesa = beginAttempt(mesa, null, corpo, "mesa");
    const naOutraMesa = beginAttempt({ slug: "loja", table: "mcq_mesa8" }, null, corpo, "mesa");
    const naOutraLoja = beginAttempt({ slug: "outra" }, null, corpo);
    expect(new Set([naVitrine.key, naMesa.key, naOutraMesa.key, naOutraLoja.key]).size).toBe(4);
    expect(readAttempt(mesa)?.key).toBe(naMesa.key);
  });

  it("valor adulterado, fora do formato ou vencido é descartado (e não volta como chave)", () => {
    const name = attemptStorageKey(vitrine);
    for (const lixo of ["{", "null", "42", JSON.stringify({ key: "vitrine-x\r\nX-Evil: 1", fingerprint: "0123456789abcdef", startedAt: Date.now() }), JSON.stringify({ key: newAttemptKey(), fingerprint: "zz", startedAt: Date.now() })]) {
      sessionStorage.setItem(name, lixo);
      expect(readAttempt(vitrine)).toBeNull();
      expect(sessionStorage.getItem(name)).toBeNull();
    }
    const velha = beginAttempt(vitrine, null, corpo, "vitrine", 1_000);
    expect(readAttempt(vitrine, 1_000 + ATTEMPT_MAX_AGE_MS)).toBeNull();
    expect(beginAttempt(vitrine, null, corpo, "vitrine", 1_000 + ATTEMPT_MAX_AGE_MS).key).not.toBe(velha.key);
  });

  it("storage bloqueado (modo privado): segue com a tentativa da memória, sem erro", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("bloqueado"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("bloqueado"); });
    const first = beginAttempt(vitrine, null, corpo);
    expect(settleAttempt(vitrine, first, rede)).toBe(true);
    expect(beginAttempt(vitrine, first, corpo).key).toBe(first.key);
    expect(settleAttempt(vitrine, first, { ok: true })).toBe(false);
  });
});
