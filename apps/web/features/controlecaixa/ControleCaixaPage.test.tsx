import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import type { CashierState, CashSession } from "@/core/domain/cashier";
import { ControleCaixaPage } from "./ControleCaixaPage";

let state: CashierState;
const open = vi.fn().mockResolvedValue(null);
const close = vi.fn().mockResolvedValue(null);
const previewClose = vi.fn();
vi.mock("@/features/caixa/hooks/useCashier", () => ({ useCashier: () => ({ state, open, close, previewClose }) }));

const openedAt = "2026-11-20T12:00:00Z";
const session: CashSession = {
  id: "sessao-1", openedAt, openingBalanceCents: 5000,
  movements: [{ id: "m1", type: "SANGRIA", reason: "FORNECEDOR", amountCents: 1250, notes: null, createdAt: openedAt }],
};

beforeEach(() => {
  vi.clearAllMocks();
  state = { session: null, expectedBalanceCents: 0, stale: false };
});

it("abre o caixa pelo formulário principal e respeita a visibilidade do limite", async () => {
  const user = userEvent.setup();
  render(<ControleCaixaPage />);
  expect(screen.queryByText("Limite de sangria")).not.toBeInTheDocument();
  expect(screen.queryByText("Saldo esperado")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Saldo inicial em dinheiro"), { target: { value: "5000" } });
  await user.click(screen.getByRole("button", { name: "Abrir caixa" }));
  expect(open).toHaveBeenCalledWith(5000, undefined);
});

it("mantém saldo e extrato à vista enquanto a ação abre e fecha sem apagar o valor digitado", async () => {
  const user = userEvent.setup();
  state = { session, expectedBalanceCents: 3750, stale: false, staffWithdrawalLimitCents: 0 };
  render(<ControleCaixaPage />);
  expect(screen.getByRole("region", { name: "Resumo do caixa aberto" })).toHaveTextContent("R$ 37,50");
  const row = within(screen.getByRole("list", { name: "Movimentações do caixa" })).getByRole("listitem");
  expect(row).toHaveTextContent("Saída");
  expect(row).toHaveTextContent("Fornecedor");
  expect(row).toHaveTextContent("− R$ 12,50");
  expect(screen.getByText("Limite de sangria")).toBeVisible();
  expect(screen.getByRole("status", { name: "" })).toHaveTextContent("Caixa aberto");
  // trocar de ação (tirar → colocar → tirar) não apaga o valor digitado
  const tirar = screen.getByRole("button", { name: /Tirar dinheiro/ });
  await user.click(tirar);
  expect(tirar).toHaveAttribute("aria-expanded", "true");
  const panel = screen.getByRole("region", { name: "Tirar dinheiro da gaveta" });
  fireEvent.change(within(panel).getByLabelText("Valor"), { target: { value: "300" } });
  await user.click(screen.getByRole("button", { name: /Colocar dinheiro/ }));
  expect(panel).not.toBeVisible();
  await user.click(tirar);
  expect(within(panel).getByLabelText("Valor")).toHaveValue("3,00");
});

it("só envia o fechamento depois da prévia e da confirmação", async () => {
  const user = userEvent.setup();
  state = { session, expectedBalanceCents: 3750, stale: false };
  previewClose.mockResolvedValue({ ok: true, data: {
    sessionId: session.id, countedCents: 3750, expectedCents: 3750, differenceCents: 0, toleranceCents: 0, reasonRequired: false,
  } });
  render(<ControleCaixaPage />);
  await user.click(screen.getByRole("button", { name: /Fechar caixa/ }));
  fireEvent.change(screen.getByLabelText("Valor contado na gaveta"), { target: { value: "3750" } });
  await user.click(screen.getByRole("button", { name: "Conferir valores" }));
  expect(previewClose).toHaveBeenCalledWith(3750);
  expect(close).not.toHaveBeenCalled();
  await user.click(within(screen.getByRole("region", { name: "Fechar caixa" })).getByRole("button", { name: "Fechar caixa" }));
  expect(close).toHaveBeenCalledWith(expect.objectContaining({ sessionId: session.id, closingBalanceCents: 3750, expectedBalanceCents: 3750 }));
});
