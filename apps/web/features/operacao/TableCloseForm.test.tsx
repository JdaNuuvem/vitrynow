import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TableCloseForm, type CloseAccount } from "./TableCloseForm";

const item = (productName: string, unitPriceCents: number) => ({ productName, quantity: 1, unitPriceCents });
const account: CloseAccount = {
  table: { id: "t1", label: "01" },
  orders: [
    { id: "o1", code: "0004", status: "CONCLUIDO", totalCents: 4290, items: [item("Miso ramen", 4290)] },
    { id: "o2", code: "0006", status: "CONFIRMADO", totalCents: 8580, items: [item("Shoyu ramen", 4290), item("Gyoza", 4290)] },
  ],
  pendingOrders: 0,
  totalCents: 12870,
};
const setup = () => {
  const onReceive = vi.fn();
  render(<TableCloseForm account={account} feePercent={10} busy={false} onReceive={onReceive} />);
  return onReceive;
};
const receive = () => fireEvent.click(screen.getByRole("button", { name: /Receber R\$/ }));

describe("fechar a conta da mesa", () => {
  it("uma pessoa paga tudo: só a forma, com a taxa marcada", () => {
    const onReceive = setup();
    receive();
    expect(onReceive).toHaveBeenCalledWith({ paymentMethod: "DINHEIRO", includeServiceFee: true, expectedTotalCents: 12870 });
  });

  it("dividir igual por 3: R$ 141,57 vira 3 × R$ 47,19, calculado sozinho", () => {
    const onReceive = setup();
    fireEvent.click(screen.getByLabelText("Dividir igual"));
    fireEvent.click(screen.getByRole("button", { name: "Uma pessoa a mais" }));
    expect(screen.getAllByText("R$ 47,19")).toHaveLength(3);
    expect(screen.getByRole("status").textContent).toContain("Divisão fechada");
    receive();
    expect(onReceive.mock.calls[0][0].payments.map((p: { amountCents: number }) => p.amountCents)).toEqual([4719, 4719, 4719]);
  });

  it("cada um paga um valor: a última pessoa paga o resto; valor demais trava o botão", () => {
    const onReceive = setup();
    fireEvent.click(screen.getByLabelText("Cada um paga um valor"));
    fireEvent.change(screen.getByLabelText("Valor (R$)"), { target: { value: "100,00" } });
    expect(screen.getByText("R$ 41,57")).toBeTruthy();
    receive();
    expect(onReceive.mock.calls[0][0].payments.map((p: { amountCents: number }) => p.amountCents)).toEqual([10000, 4157]);
    fireEvent.change(screen.getByLabelText("Valor (R$)"), { target: { value: "150,00" } });
    expect(screen.getByRole("status").textContent).toContain("passam do total");
    expect((screen.getByRole("button", { name: /Receber R\$/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("pelo que cada um comeu: falta marcar trava; com tudo marcado, taxa entra na proporção", () => {
    const onReceive = setup();
    fireEvent.click(screen.getByLabelText("Pelo que cada um comeu"));
    expect(screen.getByRole("status").textContent).toContain("Falta marcar");
    const p1 = screen.getAllByRole("button", { name: "Pessoa 1" });
    const p2 = screen.getAllByRole("button", { name: "Pessoa 2" });
    fireEvent.click(p1[0]); // miso: pessoa 1
    fireEvent.click(p2[1]); // shoyu: pessoa 2
    fireEvent.click(screen.getAllByRole("button", { name: "Todos" })[2]); // gyoza: dos dois
    receive();
    expect(onReceive.mock.calls[0][0].payments.map((p: { amountCents: number }) => p.amountCents)).toEqual([7079, 7078]);
  });
});
