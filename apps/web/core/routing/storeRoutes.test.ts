// @vitest-environment node
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isReservedSlug, registerStoreSchema, storeMenuPath } from "@meucardapio/shared-types";
import { describe, expect, it } from "vitest";
import type { NextConfig } from "next";
// @ts-expect-error módulo .mjs sem tipos (o próprio next.config.mjs)
import config, { STORE_LEGACY_SOURCE, STORE_ROOT_SOURCE } from "../../next.config.mjs";

const nextConfig = config as NextConfig;

// CARDÁPIO NA RAIZ (app.vitryfood.com.br/<slug>, 14/12/2026): o Next serve /<slug> pela rota /loja/<slug> quando nenhuma rota real
// atende o caminho. Esta guarda impede que uma loja "suma" atrás de uma página nova do web e que a borda (Caddy) limite o painel.
const web = fileURLToPath(new URL("../../", import.meta.url));
const appDir = join(web, "app");
const routeFolders = readdirSync(appDir).filter((name) => statSync(join(appDir, name)).isDirectory() && !/^[([_.]/.test(name));

/** A pasta atende "/<nome>" sozinha: tem page.tsx direto ou dentro de um grupo "(…)". */
function hasRootPage(folder: string): boolean {
  if (existsSync(join(folder, "page.tsx"))) return true;
  return readdirSync(folder).some((name) => name.startsWith("(") && statSync(join(folder, name)).isDirectory() && hasRootPage(join(folder, name)));
}

describe("cardápio na raiz do site", () => {
  it("o endereço público da loja é /<slug>", () => {
    expect(storeMenuPath("pizzaria-do-ze")).toBe("/pizzaria-do-ze");
  });

  it("nenhuma loja pode ter o nome de uma rota ou pasta de topo do web", () => {
    const publicDir = join(web, "public");
    const publicFolders = readdirSync(publicDir).filter((name) => !name.includes("."));
    expect(routeFolders).toContain("dashboard");
    expect([...routeFolders, ...publicFolders].filter((name) => !isReservedSlug(name))).toEqual([]);
  });

  it("a reescrita e o redirecionamento aceitam todo slug que o cadastro aceita (e os antigos com hífen na ponta)", async () => {
    expect(await nextConfig.rewrites!()).toEqual([{ source: STORE_ROOT_SOURCE, destination: "/loja/:slug" }]);
    expect(await nextConfig.redirects!()).toEqual([{ source: STORE_LEGACY_SOURCE, destination: "/:slug", permanent: true }]);
    const routeSlug = new RegExp(`^${/\((.+)\)$/.exec(STORE_ROOT_SOURCE)![1]}$`);
    for (const slug of ["pizzaria", "a", "loja-123", "Pizzaria", "a_b", "a.b", "pizza/menu"]) {
      expect(routeSlug.test(slug), slug).toBe(registerStoreSchema.shape.slug.safeParse(slug).success);
    }
    // BUG-002: o cadastro não aceita mais hífen na ponta, mas loja criada antes disso continua no ar
    expect([routeSlug.test("-x"), registerStoreSchema.shape.slug.safeParse("-x").success]).toEqual([true, false]);
  });

  it("o limite do cardápio na borda (Caddy) cobre o slug e deixa de fora as páginas de topo do web", () => {
    const caddy = readFileSync(join(web, "../../infra/Caddyfile"), "utf8");
    const block = /@cardapio \{\n\t\tpath_regexp (\S+)\n\t\tnot path ([^\n]+)\n\t\}/.exec(caddy);
    expect(block, "matcher @cardapio do Caddyfile").not.toBeNull();
    expect(block![1]).toBe("^/(loja/.*|[a-z0-9-]+/?)$");
    const excluded = block![2].split(" ").map((path) => path.slice(1));
    expect(routeFolders.filter((name) => hasRootPage(join(appDir, name)) && !excluded.includes(name))).toEqual([]);
    expect(excluded.filter((name) => !isReservedSlug(name))).toEqual([]);
  });
});
