// @vitest-environment node
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { availablePanelRoutes } from "./panelNavigation";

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
