import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OrderTimelineEntry } from "@meucardapio/shared-types";
import { timelineLines } from "@/features/pedidos/detail/OrderTimeline";

const request = vi.fn();
vi.mock("./storeOperations", () => ({ operationRequest: request }));

const { MoveOrderDialog, movedText } = await import("./MoveOrderDialog");

const tables = [{ id: "t2", label: "02" }, { id: "t3", label: "03" }];

describe("P9: mudar o pedido de mesa", () => {
  beforeEach(() => request.mockReset());

  it("pede a mesa nova e o motivo (Outro exige texto) e manda para o servidor", async () => {
    request.mockResolvedValue({ ok: true, data: { move: { from: "01", to: "03", kitchenTicket: true, kitchenNotice: false } } });
    const onMoved = vi.fn();
    render(<MoveOrderDialog order={{ id: "o1", code: "0042" }} tables={tables} onMoved={onMoved} onClose={vi.fn()} />);
    const submit = screen.getByRole("button", { name: "Mudar de mesa" });
    fireEvent.click(submit);
    expect(screen.getByText("Escolha a mesa nova para continuar")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Mesa nova"), { target: { value: "t3" } });
    expect(screen.getByText("Escolha um motivo para continuar")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Outro"));
    expect(screen.getByText("Escreva o motivo para continuar")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Escreva o motivo/), { target: { value: " mesa da janela " } });
    expect(request).not.toHaveBeenCalled();
    fireEvent.click(submit);
    await waitFor(() => expect(onMoved).toHaveBeenCalledWith("Pedido 0042 foi da mesa 01 para a mesa 03. A cozinha recebe o tíquete MESA ALTERADA."));
    expect(request).toHaveBeenCalledWith("/api/orders/o1/move-table", "POST", { tableId: "t3", reason: { code: "OUTRO", text: "mesa da janela" } });
  });

  it("erro do servidor fica na folha", async () => {
    request.mockResolvedValue({ ok: false, status: 409, error: "Pedido recebido, pago ou cancelado não muda de mesa." });
    const onMoved = vi.fn();
    render(<MoveOrderDialog order={{ id: "o1", code: "0042" }} tables={tables} onMoved={onMoved} onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Mesa nova"), { target: { value: "t2" } });
    fireEvent.click(screen.getByLabelText("Lançado na mesa errada"));
    fireEvent.click(screen.getByRole("button", { name: "Mudar de mesa" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Pedido recebido, pago ou cancelado não muda de mesa.");
    expect(onMoved).not.toHaveBeenCalled();
  });

  it("sem fila de impressão (modo antigo) pede para avisar a cozinha; prato já entregue não fala da cozinha", () => {
    expect(movedText("7", { from: "01", to: "02", kitchenTicket: false, kitchenNotice: true })).toBe("Pedido 7 foi da mesa 01 para a mesa 02. Avise a cozinha: o prato vai para a mesa 02.");
    expect(movedText("7", { from: "01", to: "02", kitchenTicket: false, kitchenNotice: false })).toBe("Pedido 7 foi da mesa 01 para a mesa 02.");
  });

  it("linha do tempo do pedido: a troca de mesa com o motivo", () => {
    const entry: OrderTimelineEntry = { at: "2026-12-15T12:00:00Z", status: "", kind: "TABLE_MOVE", source: "PANEL", by: "Ana", byRole: "STAFF", reasonCode: "CLIENTE_MUDOU", reasonText: null, item: "01 → 03" };
    const [line] = timelineLines([entry], (iso) => iso.slice(11, 16));
    expect([line.what, line.who, line.reason, line.tone]).toEqual(["Mudou de mesa: 01 → 03", "Ana (equipe)", "O cliente mudou de mesa", "normal"]);
  });
});
