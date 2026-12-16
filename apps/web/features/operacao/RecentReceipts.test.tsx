import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const request = vi.fn();
vi.mock("./storeOperations", () => ({ operationRequest: request }));
vi.mock("@/features/seguranca/SecurityConfirmProvider", () => ({
  useSecurityConfirm: () => ({ runProtected: async (_purpose: string, action: (options?: unknown) => Promise<unknown>) => action({ headers: { "x-mfa-challenge": "ch-1" } }) }),
}));

const { RecentReceipts, reversedText } = await import("./RecentReceipts");

const receipt = {
  id: "r1",
  receivedAt: "2026-12-15T20:30:00.000Z",
  totalCents: 5000,
  payments: [{ method: "DINHEIRO" as const, amountCents: 2000 }, { method: "CREDITO" as const, amountCents: 3000 }],
  orders: 2,
};

describe("P8: estornar recebimento da mesa", () => {
  beforeEach(() => request.mockReset());

  it("a equipe vê os recebimentos, mas só o dono tem o botão de estornar", () => {
    const { rerender } = render(<RecentReceipts receipts={[receipt]} owner={false} busy={false} onReversed={vi.fn()} />);
    expect(screen.getByText("Recebimentos recentes")).toBeTruthy();
    expect(screen.getByText(/Dinheiro \+ Crédito · 2 pedidos/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Estornar/ })).toBeNull();
    rerender(<RecentReceipts receipts={[receipt]} owner busy={false} onReversed={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Estornar e reabrir a conta" })).toBeTruthy();
  });

  it("sem recebimento recente, nada aparece", () => {
    const { container } = render(<RecentReceipts receipts={[]} owner busy={false} onReversed={vi.fn()} />);
    expect(container.textContent).toBe("");
  });

  it("pede o motivo (Outro exige texto), manda com o código de segurança e avisa o que devolver", async () => {
    request.mockResolvedValue({ ok: true, data: { reversed: { id: "r1", orderIds: ["o1", "o2"], cashCents: 2000, toReturn: [{ method: "CREDITO", amountCents: 3000 }] } } });
    const onReversed = vi.fn();
    render(<RecentReceipts receipts={[receipt]} owner busy={false} onReversed={onReversed} />);
    fireEvent.click(screen.getByRole("button", { name: "Estornar e reabrir a conta" }));
    expect(screen.getByText(/sai do caixa aberto como devolução/)).toBeTruthy();
    const submit = screen.getByRole("button", { name: "Estornar recebimento" });
    fireEvent.click(submit);
    expect(screen.getByText("Escolha um motivo para continuar")).toBeTruthy();
    expect(request).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("Outro"));
    expect(screen.getByText("Escreva o motivo para continuar")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Escreva o motivo/), { target: { value: "  cliente trocou de mesa  " } });
    fireEvent.click(submit);
    await waitFor(() => expect(onReversed).toHaveBeenCalled());
    expect(request).toHaveBeenCalledWith("/api/receipts/r1/reverse", "POST", { reason: { code: "OUTRO", text: "cliente trocou de mesa" } }, { "x-mfa-challenge": "ch-1" });
    expect(onReversed.mock.calls[0][0]).toMatch(/R\$\s?20,00 em dinheiro saiu do caixa/);
    expect(onReversed.mock.calls[0][0]).toMatch(/Devolva ao cliente: R\$\s?30,00 no Crédito/);
  });

  it("erro da API fica na folha (ex.: sem caixa aberto)", async () => {
    request.mockResolvedValue({ ok: false, status: 409, error: "Abra o caixa para continuar." });
    const onReversed = vi.fn();
    render(<RecentReceipts receipts={[receipt]} owner busy={false} onReversed={onReversed} />);
    fireEvent.click(screen.getByRole("button", { name: "Estornar e reabrir a conta" }));
    fireEvent.click(screen.getByLabelText("Forma de pagamento errada"));
    fireEvent.click(screen.getByRole("button", { name: "Estornar recebimento" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Abra o caixa para continuar.");
    expect(onReversed).not.toHaveBeenCalled();
  });

  it("só dinheiro: não manda devolver por fora", () => {
    expect(reversedText({ id: "r", orderIds: [], cashCents: 1000, toReturn: [] })).not.toMatch(/Devolva/);
  });
});
