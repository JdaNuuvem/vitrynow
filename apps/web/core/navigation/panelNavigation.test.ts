// @vitest-environment node
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DISH3D_ENABLED, IFOOD_ENABLED } from "@meucardapio/shared-types/constants";
import { availablePanelRoutes, PANEL_ROUTES, panelRouteBlock } from "./panelNavigation";

function staticPages(folder: string, href: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "page.tsx") return [href];
    if (!entry.isDirectory() || entry.name.startsWith("[")) return [];
    const childHref = entry.name.startsWith("(") ? href : `${href}/${entry.name}`;
    return staticPages(join(folder, entry.name), childHref);
  });
}

describe("Índice de páginas do painel", () => {
  it("cobre cada página estática existente uma única vez quando todos os recursos estão disponíveis", () => {
    const dashboard = fileURLToPath(new URL("../../app/dashboard/", import.meta.url));
    const hrefs = availablePanelRoutes("OWNER", true, true).map((route) => route.href);
    // iFood desligado (IFOOD_ENABLED): a página continua no disco só para mandar o endereço antigo de volta a Minha loja.
    // Prato 3D em stand-by (DISH3D_ENABLED): idem, a página só devolve o endereço antigo ao início do painel.
    const pages = staticPages(dashboard, "/dashboard")
      .filter((href) => IFOOD_ENABLED || href !== "/dashboard/conta/ifood")
      .filter((href) => DISH3D_ENABLED || href !== "/dashboard/pratos-3d");
    expect(hrefs.sort()).toEqual(pages.sort());
  });

  it("Pratos 3D segue a chave DISH3D_ENABLED (stand-by desde 18/12/2026 pelo dono): fora do menu e da busca enquanto estiver false", () => {
    expect(PANEL_ROUTES.some((route) => route.id === "pratos-3d")).toBe(DISH3D_ENABLED);
    expect(availablePanelRoutes("OWNER", true, true).some((route) => route.href === "/dashboard/pratos-3d")).toBe(DISH3D_ENABLED);
  });

  it("iFood segue a chave IFOOD_ENABLED (desligada em 16/12/2026 pelo dono): fora do menu e da busca enquanto estiver false", () => {
    expect(PANEL_ROUTES.some((route) => route.id === "ifood")).toBe(IFOOD_ENABLED);
    expect(availablePanelRoutes("OWNER", true, true).some((route) => route.href === "/dashboard/conta/ifood")).toBe(IFOOD_ENABLED);
  });
});

describe("menu por área da equipe (EQUIPE-FUNCOES)", () => {
  it("o funcionário só vê as páginas das áreas dele; o dono vê tudo; áreas ainda carregando não escondem nada", () => {
    const garcom = availablePanelRoutes("STAFF", false, false, ["MESAS", "PEDIDOS"]).map((route) => route.id);
    expect(garcom).toEqual(expect.arrayContaining(["pedidos", "mesas", "salao", "conta"]));
    expect(garcom).not.toEqual(expect.arrayContaining(["caixa"]));
    expect(garcom).not.toContain("inicio"); // faturamento é Relatórios
    expect(garcom).not.toContain("catalogo");
    expect(availablePanelRoutes("OWNER", false, false, []).map((route) => route.id)).toContain("caixa");
    expect(availablePanelRoutes("STAFF", false, false, null)).toEqual(availablePanelRoutes("STAFF", false, false));
  });
});

describe("panelRouteBlock (A8: o endereço segue a regra do menu)", () => {
  it("funcionário que digita uma página só do dono (e subpágina) fica barrado", () => {
    expect(panelRouteBlock("/dashboard/equipe", "STAFF", ["PEDIDOS"])).toBe("OWNER_ONLY");
    expect(panelRouteBlock("/dashboard/auditoria", "STAFF", null)).toBe("OWNER_ONLY");
    expect(panelRouteBlock("/dashboard/privacidade", "STAFF", null)).toBe("OWNER_ONLY");
    expect(panelRouteBlock("/dashboard/lucro/detalhe", "STAFF", null)).toBe("OWNER_ONLY");
  });
  it("área fora do acesso barra; área liberada e páginas comuns passam", () => {
    expect(panelRouteBlock("/dashboard/caixa", "STAFF", ["PEDIDOS"])).toBe("AREA");
    expect(panelRouteBlock("/dashboard/pedidos", "STAFF", ["PEDIDOS"])).toBeNull();
    expect(panelRouteBlock("/dashboard/conta", "STAFF", ["PEDIDOS"])).toBeNull();
  });
  it("dono e papel ainda carregando não são barrados", () => {
    expect(panelRouteBlock("/dashboard/equipe", "OWNER", null)).toBeNull();
    expect(panelRouteBlock("/dashboard/equipe", null, null)).toBeNull();
  });
});
