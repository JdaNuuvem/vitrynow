import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Category, Product } from "@/core/domain/catalog";
import { ManualCatalog } from "./ManualCatalog";

// P12 (auditoria de exceções, D4): no Novo pedido o produto sem estoque aparece marcado, mas continua escolhível
// (o envio pede "Lançar mesmo assim").
const base = { categoryId: "c1", description: null, imageUrl: null, priceCents: 4000, active: true, featured: false, additionals: [] };
const product = (over: Partial<Product> & { id: string; name: string }) => ({ ...base, ...over }) as unknown as Product;
const categories = (products: Product[]) => [{ id: "c1", name: "Pizzas", products } as unknown as Category];

describe("ManualCatalog: esgotado pelo estoque (P12)", () => {
  it("mostra 'Sem estoque' com os insumos e deixa escolher; o esgotado manual tem o seu texto", () => {
    const configure = vi.fn();
    render(<ManualCatalog
      categories={categories([
        product({ id: "p1", name: "Pizza", stockOut: { ingredients: ["Carne"] } }),
        product({ id: "p2", name: "Calzone", soldOut: true, stockOut: { ingredients: ["Carne"] } }),
        product({ id: "p3", name: "Esfiha", stockOut: null }),
      ])}
      configure={configure}
      disabled={false}
    />);
    expect(screen.getByText("Sem estoque: Carne")).toBeInTheDocument();
    expect(screen.getByText("Esgotado no cardápio")).toBeInTheDocument();
    expect(screen.getAllByText(/Sem estoque/)).toHaveLength(1);
    const pizza = screen.getByRole("button", { name: /^Pizza\s*Sem estoque/ });
    expect(pizza).toBeEnabled();
    pizza.click();
    expect(configure).toHaveBeenCalledWith(expect.objectContaining({ id: "p1" }));
  });
});
