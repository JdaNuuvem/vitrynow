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
    fireEvent.click(screen.getByLabelText("Valores diferentes"));
    fireEvent.change(screen.getByLabelText("Valor (R$)"), { target: { value: "100,00" } });
    expect(screen.getByText("R$ 41,57")).toBeTruthy();
    receive();
    expect(onReceive.mock.calls[0][0].payments.map((p: { amountCents: number }) => p.amountCents)).toEqual([10000, 4157]);
    fireEvent.change(screen.getByLabelText("Valor (R$)"), { target: { value: "150,00" } });
    expect(screen.getByRole("status").textContent).toContain("passam do total");
    expect((screen.getByRole("button", { name: /Receber R\$/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("não oferece \"pelo que cada um comeu\" (o garçom não tem essa informação): só 3 jeitos de pagar", () => {
    setup();
    expect(screen.queryByLabelText("Pelo que cada um comeu")).toBeNull();
    expect(screen.getAllByRole("radio")).toHaveLength(3);
  });
  // P2 (auditoria de exceções): desconto pede o motivo (lista fechada do pedido manual).
  it("desconto trava o botão até escolher o motivo; o motivo vai no corpo", () => {
    const onReceive = setup();
    fireEvent.change(screen.getByLabelText(/Desconto/), { target: { value: "5,00" } });
    expect(screen.getByText("Obrigatório com desconto")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Receber R\$/ })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Motivo do desconto"), { target: { value: "CORTESIA" } });
    receive();
    expect(onReceive).toHaveBeenCalledWith({ paymentMethod: "DINHEIRO", includeServiceFee: true, discountCents: 500, discountReason: "CORTESIA", expectedTotalCents: 12870 });
  });

  // BUG-063: os dígitos entram pelos centavos, como no preço do produto ("1000" era R$ 1.000,00 só aqui).
  it("desconto e valores usam a mesma digitação do preço do produto", () => {
    setup();
    fireEvent.change(screen.getByLabelText(/Desconto/), { target: { value: "1000" } });
    expect(screen.getByLabelText(/Desconto/)).toHaveValue("10,00");
    expect(screen.getByText("− R$ 10,00")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Troco para/), { target: { value: "20000" } });
    expect(screen.getByLabelText(/Troco para/)).toHaveValue("200,00");
  });

  // P15: receber com prato a caminho é permitido, mas a tela avisa.
  it("pedidos ainda não entregues: aviso sem travar o recebimento", () => {
    const onReceive = vi.fn();
    render(<TableCloseForm account={{ ...account, undeliveredOrders: 1 }} feePercent={10} busy={false} onReceive={onReceive} />);
    expect(screen.getByText("1 pedido desta mesa ainda não foi entregue. Dá para receber agora: a mesa fica como “Paga, aguardando pratos” até a entrega.")).toBeInTheDocument();
    receive();
    expect(onReceive).toHaveBeenCalledTimes(1);
  });
});
