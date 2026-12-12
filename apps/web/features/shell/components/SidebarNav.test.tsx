import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { availablePanelRoutes, CAMPAIGN_ROUTE, PANEL_ROUTES, panelMenuEntries, PRIVACY_ROUTE } from "@/core/navigation/panelNavigation";
import { SidebarNav } from "./SidebarNav";
import { Bottombar } from "./Bottombar";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/pedidos" }));
vi.mock("@/features/planos/usePlanStatus", () => ({ usePlanStatus: () => null }));

describe("SidebarNav: diretório de páginas", () => {
  it("todo item do menu tem nome acessível igual ao rótulo; páginas irmãs viram um item só", () => {
    render(<SidebarNav routes={PANEL_ROUTES} onNavigate={vi.fn()} />);
    const entries = panelMenuEntries(PANEL_ROUTES);
    for (const entry of entries) {
      expect(screen.getByRole("link", { name: entry.label })).toHaveAttribute("href", entry.href);
    }
    expect(screen.getAllByRole("link")).toHaveLength(entries.length);
    expect(screen.getByRole("link", { name: "Impressão" })).toHaveAttribute("href", "/dashboard/impressoras");
    expect(screen.queryByRole("link", { name: "Fila de impressão" })).toBeNull();
  });

  it("encontra páginas por palavra-chave sem acento e recupera os grupos após limpar a busca", async () => {
    render(<SidebarNav routes={PANEL_ROUTES} onNavigate={vi.fn()} />);
    const query = screen.getByRole("searchbox", { name: "Buscar página" });
    await userEvent.type(query, "reimprimir");
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Fila de impressão" })).toHaveAttribute("href", "/dashboard/impressoras/fila");
    await userEvent.clear(query);
    await userEvent.type(query, "opcoes");
    expect(screen.getByRole("link", { name: "Opções de produtos" })).toBeInTheDocument();
    await userEvent.type(query, "xyz");
    expect(screen.getByRole("status")).toHaveTextContent("Nenhuma página encontrada");
    await userEvent.clear(query);
    expect(screen.getAllByRole("link")).toHaveLength(panelMenuEntries(PANEL_ROUTES).length);
  });

  it("oferece os destinos liberados para o perfil e as integrações disponíveis", () => {
    const staff = availablePanelRoutes("STAFF", true, true);
    expect(staff.map((page) => page.id)).toContain("fila");
    for (const page of PANEL_ROUTES.filter((route) => route.ownerOnly)) expect(staff).not.toContain(page);
    expect(staff).not.toContain(PRIVACY_ROUTE);
    expect(staff).not.toContain(CAMPAIGN_ROUTE);
    expect(availablePanelRoutes(null, true, true)).toEqual(staff);
    expect(availablePanelRoutes("OWNER", false, false)).toEqual(PANEL_ROUTES);
    expect(availablePanelRoutes("OWNER", true, true)).toEqual([...PANEL_ROUTES, PRIVACY_ROUTE, CAMPAIGN_ROUTE]);
  });

  it("a rota atual é marcada com aria-current", () => {
    render(<SidebarNav routes={PANEL_ROUTES} onNavigate={vi.fn()} />);
    const current = screen.getAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page");
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveAttribute("href", "/dashboard/pedidos");
  });

  it("tocar num item avisa o menu para fechar (celular)", async () => {
    const onNavigate = vi.fn();
    render(<SidebarNav routes={PANEL_ROUTES} onNavigate={onNavigate} />);
    await userEvent.click(screen.getAllByRole("link")[0]);
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });
});

describe("Bottombar: botão 'Menu completo'", () => {
  it("informa se o menu está aberto e qual elemento controla", () => {
    const { rerender } = render(<Bottombar onOpenMenu={vi.fn()} onNavigate={vi.fn()} />);
    const more = screen.getByRole("button", { name: "Menu completo" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    expect(more).toHaveAttribute("aria-controls", "shell-sidebar");
    rerender(<Bottombar onOpenMenu={vi.fn()} onNavigate={vi.fn()} menuOpen />);
    expect(screen.getByRole("button", { name: "Menu completo" })).toHaveAttribute("aria-expanded", "true");
  });

  it("abre o menu ao tocar", async () => {
    const onOpenMenu = vi.fn();
    render(<Bottombar onOpenMenu={onOpenMenu} onNavigate={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Menu completo" }));
    expect(onOpenMenu).toHaveBeenCalledTimes(1);
  });

  it("mostra as portas Início, Pedidos e Cardápio, marcando a porta da página aberta", () => {
    render(<Bottombar onOpenMenu={vi.fn()} onNavigate={vi.fn()} />);
    expect(screen.getAllByRole("link").map((l) => l.textContent)).toEqual(["Início", "Pedidos", "Cardápio"]);
    expect(screen.getByRole("link", { name: "Pedidos" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Cardápio" })).toHaveAttribute("href", "/dashboard/catalogo");
  });
});
