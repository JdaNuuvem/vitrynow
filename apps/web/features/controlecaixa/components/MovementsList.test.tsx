import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { CashMovement } from "@/core/domain/cashier";
import { formatCents } from "@/shared/format/money";
import { MovementsList } from "./MovementsList";

// P16 (auditoria de exceções): a devolução ao cliente (pedido pago em dinheiro e cancelado) entra no caixa como DEVOLUCAO.
// Antes a lista só conhecia suprimento e sangria e quebrava com esse tipo.
const at = "2026-12-15T15:00:00.000Z";
const movements: CashMovement[] = [
  { id: "m1", type: "SANGRIA", amountCents: 1000, notes: null, reason: "FORNECEDOR", createdByRole: "OWNER", createdAt: at },
  { id: "m2", type: "DEVOLUCAO", amountCents: 4000, notes: null, reason: "DEVOLUCAO_CLIENTE", createdByRole: "STAFF", createdAt: at },
];

describe("MovementsList: devolução ao cliente (P16)", () => {
  it("mostra a devolução como saída, com o rótulo e quem lançou, junto das outras", () => {
    render(<MovementsList movements={movements} />);
    expect(screen.getByText("Fornecedor")).toBeInTheDocument();
    const item = screen.getByText("Devolução ao cliente").closest("li")!;
    expect(item).toHaveTextContent("Saída");
    expect(item).toHaveTextContent(`− ${formatCents(4000)}`);
    expect(item).toHaveTextContent("Funcionário");
  });
});
