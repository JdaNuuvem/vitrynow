import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Ingredient } from "@/core/domain/stock";
import { RecipeEditor } from "./RecipeEditor";

const ing = (id: string, name: string, unit: Ingredient["unit"], unitCostMillicents?: number) => ({ id, name, unit, active: true, unitCostMillicents }) as Ingredient;
const ingredients = [ing("a", "Arroz", "G", 2_000), ing("b", "Ovo", "UN", 50_000), ing("c", "Cebolinha", "G")];
const ok = <T,>(data: T) => ({ ok: true as const, status: 200, data });

function setup(items: { ingredientId: string; quantity: number; unit: Ingredient["unit"] }[] = []) {
  const save = vi.fn(async () => ok({ items: [] }));
  const onClose = vi.fn();
  render(<RecipeEditor title="Tonkotsu" priceCents={4290} ingredients={ingredients} owner onClose={onClose}
    load={async () => ok({ items, perKilo: false }) as never} save={save as never} />);
  return { save, onClose };
}

describe("receita", () => {
  it("receita vazia abre com uma linha; custo por linha, resumo e ingrediente sem custo", async () => {
    setup([{ ingredientId: "a", quantity: 200, unit: "G" }, { ingredientId: "c", quantity: 10, unit: "G" }]);
    expect(await screen.findByDisplayValue("200")).toBeTruthy();
    expect(screen.getAllByText("R$ 4,00").length).toBeGreaterThan(0); // 200 g × R$ 20/kg
    expect(screen.getByText("sem custo")).toBeTruthy();
    expect(screen.getByText(/Cebolinha está sem compra lançada/)).toBeTruthy();
    expect(screen.getByText("Lucro bruto")).toBeTruthy();
  });

  it("não oferece o mesmo ingrediente duas vezes e salva em unidade base", async () => {
    const { save, onClose } = setup([{ ingredientId: "a", quantity: 200, unit: "G" }]);
    await screen.findByDisplayValue("200");
    fireEvent.click(screen.getByRole("button", { name: /Adicionar ingrediente/ }));
    const second = screen.getByLabelText("Ingrediente 2") as HTMLSelectElement;
    expect([...second.options].map((o) => o.textContent)).not.toContain("Arroz");
    fireEvent.change(second, { target: { value: "b" } });
    fireEvent.change(screen.getByLabelText("Quantidade de Ovo"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar receita" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith([{ ingredientId: "a", quantity: 200 }, { ingredientId: "b", quantity: 1 }]));
    expect(onClose).toHaveBeenCalled();
  });

  it("quantidade vazia marca a linha e não salva", async () => {
    const { save } = setup();
    const first = (await screen.findByLabelText("Ingrediente 1")) as HTMLSelectElement;
    fireEvent.change(first, { target: { value: "a" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar receita" }));
    expect(await screen.findByText(/Preencha a quantidade/)).toBeTruthy();
    expect(screen.getByLabelText("Quantidade de Arroz").getAttribute("aria-invalid")).toBe("true");
    expect(save).not.toHaveBeenCalled();
  });
});
