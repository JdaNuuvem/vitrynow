import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Product } from "@/core/domain/catalog";
import { ProductRow } from "./ProductRow";

// P12 (auditoria de exceções, D4): esgotado PELO ESTOQUE aparece no catálogo, à parte do esgotado manual.
const product: Product = { id: "p1", categoryId: "c1", name: "Pizza", description: null, imageUrl: null, priceCents: 4000, active: true, featured: false, additionals: [] } as unknown as Product;

describe("ProductRow: esgotado pelo estoque (P12)", () => {
  it("selo com os insumos zerados, mesmo com 'Disponível' escolhido", () => {
    render(<ProductRow product={{ ...product, stockOut: { ingredients: ["Carne", "Queijo"] } }} onEdit={vi.fn()} onAvailability={vi.fn()} />);
    expect(screen.getByText("Sem estoque: Carne, Queijo")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Disponibilidade de Pizza" })).toHaveValue("AVAILABLE");
  });
  it("sem o campo (API antiga), com estoque ou inativo: sem selo", () => {
    const { rerender } = render(<ProductRow product={product} onEdit={vi.fn()} />);
    expect(screen.queryByText(/Sem estoque/)).toBeNull();
    rerender(<ProductRow product={{ ...product, stockOut: null }} onEdit={vi.fn()} />);
    expect(screen.queryByText(/Sem estoque/)).toBeNull();
    rerender(<ProductRow product={{ ...product, active: false, stockOut: { ingredients: ["Carne"] } }} onEdit={vi.fn()} />);
    expect(screen.queryByText(/Sem estoque/)).toBeNull();
  });
});
