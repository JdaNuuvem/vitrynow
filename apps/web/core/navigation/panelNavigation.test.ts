// @vitest-environment node
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { availablePanelRoutes, panelRouteBlock } from "./panelNavigation";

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
    expect(hrefs.sort()).toEqual(staticPages(dashboard, "/dashboard").sort());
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
