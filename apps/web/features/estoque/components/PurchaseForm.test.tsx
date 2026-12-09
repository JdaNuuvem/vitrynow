// Compra de vários ingredientes: converte kg para gramas, envia tudo numa chamada e mostra o aumento de preço devolvido pela API.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Ingredient } from "@/core/domain/stock";
import type { StockGateway } from "@/core/gateways/StockGateway";
import { PurchaseForm } from "./PurchaseForm";

const ing = (id: string, name: string, unit: Ingredient["unit"]): Ingredient => ({ id, name, unit, stockQty: 0, minStockQty: null, active: true, lowStock: false, negative: false, unitCostMillicents: 4000 });

describe("PurchaseForm", () => {
  it("envia as linhas juntas, em unidade base, e avisa o que ficou mais caro", async () => {
    const purchaseMany = vi.fn().mockResolvedValue({ ok: true, data: { groupId: "g", movementIds: ["m1", "m2"], items: 2, totalCents: 5500, priceChanges: [{ ingredientId: "carne", unitCostMillicents: 5000, previousUnitCostMillicents: 4000, increasePercent: 25 }] } });
    const onDone = vi.fn();
    const user = userEvent.setup();
    render(<PurchaseForm ingredients={[ing("carne", "Carne", "G"), ing("pao", "Pão", "UN")]} preselect={["carne", "pao"]} gateway={{ purchaseMany } as unknown as StockGateway} owner onDone={onDone} onClose={() => {}} />);
    const [q1, q2] = screen.getAllByLabelText("Quantidade");
    await user.type(q1, "1,5");
    await user.type(q2, "10");
    await user.type(screen.getByLabelText("Fornecedor ou nº da nota (opcional)"), "Atacadão");
    await user.click(screen.getByRole("button", { name: "Registrar compra" }));
    expect(purchaseMany).toHaveBeenCalledWith({ note: "Atacadão", items: [{ ingredientId: "carne", quantity: 1500, totalCostCents: 0 }, { ingredientId: "pao", quantity: 10, totalCostCents: 0 }] });
    expect(onDone).toHaveBeenCalled();
    const warning = await screen.findByText("Ficou mais caro que a última compra");
    expect(within(warning.closest(".ds-state") as HTMLElement).getByText(/\+25%/)).toBeTruthy();
  });

  it("não envia sem quantidade", async () => {
    const purchaseMany = vi.fn();
    const user = userEvent.setup();
    render(<PurchaseForm ingredients={[ing("carne", "Carne", "G")]} preselect={["carne"]} gateway={{ purchaseMany } as unknown as StockGateway} owner={false} onDone={() => {}} onClose={() => {}} />);
    await user.click(screen.getByRole("button", { name: "Registrar compra" }));
    expect(purchaseMany).not.toHaveBeenCalled();
    expect(screen.getByText("Informe a quantidade de Carne.")).toBeTruthy();
  });
});
