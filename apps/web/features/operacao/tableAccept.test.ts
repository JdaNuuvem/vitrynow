import { describe, expect, it, vi } from "vitest";
import { acceptTableOrder, canAcceptFromTable } from "./tableAccept";

describe("aceitar pedido do QR na tela de Mesas (A10)", () => {
  it("só pedido pendente oferece aceitar", () => {
    expect(canAcceptFromTable({ status: "PENDENTE" })).toBe(true);
    expect(canAcceptFromTable({ status: "CONFIRMADO" })).toBe(false);
  });
  it("usa a rota de transição para CONFIRMADO e devolve a mensagem", async () => {
    const transition = vi.fn().mockResolvedValue({ ok: true, data: { order: {} } });
    await expect(acceptTableOrder({ transition }, { id: "o1", code: "0123" })).resolves.toEqual({ ok: true, message: "Pedido 0123 aceito." });
    expect(transition).toHaveBeenCalledWith("o1", "CONFIRMADO");
  });
  it("recusa da API vira o texto do erro", async () => {
    const transition = vi.fn().mockResolvedValue({ ok: false, status: 403, error: "Sem acesso." });
    await expect(acceptTableOrder({ transition }, { id: "o1", code: "1" })).resolves.toEqual({ ok: false, error: "Sem acesso." });
  });
});
