import { describe, expect, it } from "vitest";
import { availablePanelRoutes, isRouteActive, PANEL_ROUTES, PANEL_TAB_GROUPS, pageTabsFor, panelMenuEntries, PRIVACY_ROUTE, CAMPAIGN_ROUTE } from "./panelNavigation";

const route = (id: string) => [...PANEL_ROUTES, PRIVACY_ROUTE, CAMPAIGN_ROUTE].find((r) => r.id === id)!;

describe("grupos de abas do menu", () => {
  it("todo membro de grupo existe e está em um grupo só", () => {
    const ids = PANEL_TAB_GROUPS.flatMap((g) => g.members);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(route(id), id).toBeTruthy();
  });

  it("o dono vê Impressão com as duas abas; quem só tem PEDIDOS vê só a Fila, sem abas", () => {
    const owner = availablePanelRoutes("OWNER", true, true);
    expect(pageTabsFor("/dashboard/impressoras/fila", owner)?.tabs.map((t) => t.id)).toEqual(["impressoras", "fila"]);
    const staff = availablePanelRoutes("STAFF", false, false, ["PEDIDOS"]);
    expect(pageTabsFor("/dashboard/impressoras/fila", staff)).toBeNull();
    expect(panelMenuEntries(staff).find((e) => e.id === "fila")?.label).toBe("Fila de impressão");
  });

  it("o item do grupo fica ativo em qualquer aba", () => {
    expect(isRouteActive(route("catalogo"), "/dashboard/catalogo/opcoes")).toBe(true);
    expect(isRouteActive(route("catalogo"), "/dashboard/pedidos")).toBe(false);
  });

  it("o menu do dono encolhe com os grupos", () => {
    const owner = availablePanelRoutes("OWNER", true, true);
    expect(panelMenuEntries(owner).length).toBe(owner.length - PANEL_TAB_GROUPS.reduce((n, g) => n + g.members.length - 1, 0));
  });
});
