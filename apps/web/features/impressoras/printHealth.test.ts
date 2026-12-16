import { describe, expect, it, vi } from "vitest";
import type { HttpClient } from "@/core/http/HttpClient";
import { isUnprinted, loadPrintHealth, PRINT_HEALTH_PATH, printHealthLink, printHealthNotice, type PrintHealth } from "./printHealth";

const health = (over: Partial<PrintHealth> = {}): PrintHealth => ({
  mode: "QUEUE", printers: 1, printersOnline: 1, failed: 0, stale: 0, waiting: 0, problemOrderIds: [], status: "OK", ...over,
});

describe("printHealthNotice (P13)", () => {
  it("sem dado, tudo certo ou loja SEM impressora: nenhum aviso", () => {
    expect(printHealthNotice(null)).toBeNull();
    expect(printHealthNotice(undefined)).toBeNull();
    expect(printHealthNotice(health())).toBeNull();
    // mesmo que a resposta trouxesse números, loja sem impressora nunca vira alarme
    expect(printHealthNotice(health({ printers: 0, printersOnline: 0, failed: 3, problemOrderIds: ["a"], status: "NO_PRINTER" }))).toBeNull();
  });

  it("impressora sem resposta: perigo, diz que os pedidos estão só na tela e quantos não saíram", () => {
    expect(printHealthNotice(health({ printersOnline: 0, status: "OFFLINE" }))).toEqual({
      tone: "danger", text: "A impressora não responde. Os pedidos aparecem só aqui na tela.",
    });
    expect(printHealthNotice(health({ printersOnline: 0, waiting: 1, problemOrderIds: ["a"], status: "OFFLINE" }))?.text)
      .toBe("A impressora não responde. Os pedidos aparecem só aqui na tela. 1 pedido ainda não foi impresso.");
    expect(printHealthNotice(health({ printersOnline: 0, waiting: 2, problemOrderIds: ["a", "b"], status: "OFFLINE" }))?.text)
      .toBe("A impressora não responde. Os pedidos aparecem só aqui na tela. 2 pedidos ainda não foram impressos.");
  });

  it("tíquete falho é perigo; parado ou esperando é atenção; o texto conta os pedidos e aponta a fila", () => {
    expect(printHealthNotice(health({ failed: 2, stale: 1, problemOrderIds: ["a", "b", "c"], status: "FAILING" }))).toEqual({
      tone: "danger", text: "3 pedidos não foram impressos. Confira na fila de impressão.",
    });
    expect(printHealthNotice(health({ waiting: 1, problemOrderIds: ["a"], status: "FAILING" }))).toEqual({
      tone: "warning", text: "1 pedido não foi impresso. Confira na fila de impressão.",
    });
    expect(printHealthNotice(health({ stale: 1, status: "FAILING" }))?.text).toBe("Há tíquetes que não foram impressos. Confira na fila de impressão.");
  });
});

describe("isUnprinted e printHealthLink (P13)", () => {
  it("marca só os pedidos da lista; sem dado ou loja sem impressora, nada é marcado", () => {
    const h = health({ failed: 1, problemOrderIds: ["p1"], status: "FAILING" });
    expect(isUnprinted("p1", h)).toBe(true);
    expect(isUnprinted("p2", h)).toBe(false);
    expect(isUnprinted("p1", null)).toBe(false);
    expect(isUnprinted("p1", health({ printers: 0, printersOnline: 0, status: "NO_PRINTER" }))).toBe(false);
    expect(isUnprinted("p1", { ...h, problemOrderIds: undefined } as unknown as PrintHealth)).toBe(false); // resposta fora do formato
  });

  it("impressora sem resposta leva o dono a Impressoras; a equipe e os tíquetes falhos vão para a fila", () => {
    const offline = health({ printersOnline: 0, status: "OFFLINE" });
    expect(printHealthLink(offline, true)).toEqual({ href: "/dashboard/impressoras", label: "Ver impressoras" });
    expect(printHealthLink(offline, false)).toEqual({ href: "/dashboard/impressoras/fila", label: "Ver fila de impressão" });
    expect(printHealthLink(health({ failed: 1, status: "FAILING" }), true)).toEqual({ href: "/dashboard/impressoras/fila", label: "Ver fila de impressão" });
  });
});

describe("loadPrintHealth", () => {
  it("lê GET /api/print-jobs/health pelo cliente HTTP", async () => {
    const data = health();
    const get = vi.fn().mockResolvedValue({ ok: true, data });
    const result = await loadPrintHealth({ get } as unknown as HttpClient);
    expect(get).toHaveBeenCalledWith(PRINT_HEALTH_PATH);
    expect(PRINT_HEALTH_PATH).toBe("/api/print-jobs/health");
    expect(result).toEqual({ ok: true, data });
  });
});
