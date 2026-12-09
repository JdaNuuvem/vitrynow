import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { AdditionalsEditor } from "./AdditionalsEditor";

const products = [{ id: "p1", name: "Ovo marinado", priceCents: 500 }, { id: "p2", name: "Chashu extra", priceCents: 1200 }];

describe("AdditionalsEditor: produto do cardápio como adicional", () => {
  it("escolher um produto preenche a linha vazia com nome e preço", () => {
    const onChange = vi.fn();
    render(<AdditionalsEditor additionals={[{ name: "", price: "" }]} onChange={onChange} products={products} />);
    fireEvent.change(screen.getByLabelText("ou use um produto do cardápio"), { target: { value: "p2" } });
    expect(onChange).toHaveBeenCalledWith([{ name: "Chashu extra", price: "12,00" }]);
  });

  it("não oferece um produto que já é adicional", () => {
    render(<AdditionalsEditor additionals={[{ name: "Ovo marinado", price: "5,00" }]} onChange={vi.fn()} products={products} />);
    expect(screen.queryByRole("option", { name: /Ovo marinado/ })).toBeNull();
    expect(screen.getByRole("option", { name: /Chashu extra/ })).toBeTruthy();
  });

  it("sem produtos, mostra só o botão de adicional manual", () => {
    render(<AdditionalsEditor additionals={[]} onChange={vi.fn()} />);
    expect(screen.queryByRole("combobox")).toBeNull();
  });
});
