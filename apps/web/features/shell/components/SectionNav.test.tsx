import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { availablePanelRoutes } from "@/core/navigation/panelNavigation";
import { SectionNav } from "./SectionNav";

const nav = vi.hoisted(() => ({ path: "/dashboard/impressoras/fila" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.path }));

const owner = availablePanelRoutes("OWNER", true, true);

describe("SectionNav: as páginas da porta aberta", () => {
  it("na Fila de impressão mostra as páginas de Pedidos, com Impressão marcada", () => {
    nav.path = "/dashboard/impressoras/fila";
    render(<SectionNav routes={owner} />);
    const bar = screen.getByRole("navigation", { name: "Páginas de Pedidos" });
    const links = screen.getAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual(["Pedidos", "Histórico", "Pix pendentes", "Impressão"]);
    expect(bar).toContainElement(screen.getByRole("link", { name: "Impressão" }));
    expect(screen.getByRole("link", { name: "Impressão" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Pedidos" })).not.toHaveAttribute("aria-current");
  });

  it("em Mesas mostra Mesas e QR e Salão 3D", () => {
    nav.path = "/dashboard/salao";
    render(<SectionNav routes={owner} />);
    expect(screen.getAllByRole("link").map((l) => l.textContent)).toEqual(["Mesas e QR", "Salão 3D"]);
    expect(screen.getByRole("link", { name: "Salão 3D" })).toHaveAttribute("aria-current", "page");
  });

  it("fora de qualquer porta, não aparece", () => {
    nav.path = "/dashboard/nao-existe";
    const { container } = render(<SectionNav routes={owner} />);
    expect(container).toBeEmptyDOMElement();
  });
});
