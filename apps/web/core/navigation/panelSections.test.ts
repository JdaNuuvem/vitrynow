import { describe, expect, it } from "vitest";
import { availablePanelRoutes, currentSection, PAGE_GROUPS, PANEL_ROUTES, PANEL_TAB_GROUPS, panelSections, PRIVACY_ROUTE, CAMPAIGN_ROUTE } from "./panelNavigation";

const ALL = [...PANEL_ROUTES, PRIVACY_ROUTE, CAMPAIGN_ROUTE];
const owner = availablePanelRoutes("OWNER", true, true);

describe("as 6 portas do painel", () => {
  it("o dono vê as 6 portas, cada uma abrindo na página principal dela", () => {
    expect(panelSections(owner).map((s) => [s.name, s.href])).toEqual([
      ["Início", "/dashboard"],
      ["Pedidos", "/dashboard/pedidos"],
      ["Cardápio", "/dashboard/catalogo"],
      ["Mesas", "/dashboard/mesas"],
      ["Dinheiro", "/dashboard/caixa"],
      ["Minha loja", "/dashboard/conta"],
    ]);
    expect(PAGE_GROUPS).toHaveLength(6);
  });

  it("toda página está numa porta, e páginas irmãs (abas) ficam na mesma porta", () => {
    for (const route of ALL) expect(PAGE_GROUPS, route.id).toContain(route.group);
    for (const group of PANEL_TAB_GROUPS) {
      const doors = new Set(group.members.map((id) => ALL.find((r) => r.id === id)!.group));
      expect(doors.size, group.id).toBe(1);
    }
  });

  it("nenhuma porta passa de 8 abas (o resto fica dentro dos grupos)", () => {
    for (const section of panelSections(owner)) expect(section.entries.length, section.name).toBeLessThanOrEqual(8);
  });

  it("acha a porta da página aberta, também em subpáginas", () => {
    expect(currentSection("/dashboard", owner)?.name).toBe("Início");
    expect(currentSection("/dashboard/impressoras/fila", owner)?.name).toBe("Pedidos");
    expect(currentSection("/dashboard/catalogo/opcoes", owner)?.name).toBe("Cardápio");
    expect(currentSection("/dashboard/catalogo/123/editar", owner)?.name).toBe("Cardápio");
    expect(currentSection("/dashboard/conta/entrega", owner)?.name).toBe("Minha loja");
    expect(currentSection("/dashboard/lucro", owner)?.name).toBe("Dinheiro");
    expect(currentSection("/dashboard/nao-existe", owner)).toBeUndefined();
  });

  it("porta sem nenhuma página liberada some (funcionário só de pedidos)", () => {
    const staff = availablePanelRoutes("STAFF", false, false, ["PEDIDOS"]);
    const names = panelSections(staff).map((s) => s.name);
    expect(names).toContain("Pedidos");
    expect(names).not.toContain("Cardápio");
    expect(names).not.toContain("Mesas");
    expect(names).not.toContain("Dinheiro");
  });
});
