import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StaffFunctionProvider } from "@/core/session/staffFunction";
import { Bottombar } from "./Bottombar";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/pedidos" }));
const cardapio = (value: string | null) => {
  render(<StaffFunctionProvider value={value}><Bottombar onOpenMenu={() => undefined} onNavigate={() => undefined} /></StaffFunctionProvider>);
  return screen.getByRole("link", { name: "Cardápio" });
};

describe("barra de baixo: Cardápio", () => {
  it("para o garçom abre o cardápio do pedido, com a escolha da mesa", () => {
    expect(cardapio("GARCOM")).toHaveAttribute("href", "/dashboard/mesas/garcom?pedido=escolher");
  });
  it("para os outros segue no cadastro de produtos", () => {
    expect(cardapio(null)).toHaveAttribute("href", "/dashboard/catalogo");
  });
});
