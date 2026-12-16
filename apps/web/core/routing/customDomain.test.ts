// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CUSTOM_DOMAIN_SITE, SITE_HEADER, customDomainHost, customDomainRoute } from "./customDomain";

// A1: no domínio próprio só existe a vitrine da loja dona do domínio. A raiz é o cardápio; o resto da plataforma é 404.
describe("domínio próprio: normalização do host", () => {
  it("aceita o host do cabeçalho Host como o cadastro aceita (minúsculas, sem porta, sem ponto final)", () => {
    expect(customDomainHost("cardapio.sualoja.com.br")).toBe("cardapio.sualoja.com.br");
    expect(customDomainHost("Cardapio.SuaLoja.com.br:443")).toBe("cardapio.sualoja.com.br");
    expect(customDomainHost("cardapio.sualoja.com.br.")).toBe("cardapio.sualoja.com.br");
  });

  it("recusa o que não é nome de host (vazio, IP, localhost, nome de serviço interno, caminho)", () => {
    for (const host of [null, undefined, "", "localhost", "localhost:3000", "web:3000", "127.0.0.1", "10.0.0.5:3000", "[::1]:3000", "a.com.br/x", "a b.com.br"]) {
      expect(customDomainHost(host), String(host)).toBeNull();
    }
  });
});

describe("domínio próprio: o que cada caminho vira", () => {
  const slug = "pizzaria-do-ze";

  it("a raiz é o cardápio da loja (reescrita para o caminho da plataforma, /<slug>, nunca para o /loja/<slug> que redireciona)", () => {
    expect(customDomainRoute("/", slug)).toEqual({ kind: "rewrite", pathname: "/pizzaria-do-ze" });
  });

  it("o endereço da plataforma da MESMA loja volta para a raiz (links 'Ver o cardápio' continuam funcionando)", () => {
    for (const path of ["/pizzaria-do-ze", "/pizzaria-do-ze/", "/loja/pizzaria-do-ze", "/loja/pizzaria-do-ze/"]) {
      expect(customDomainRoute(path, slug), path).toEqual({ kind: "redirect", location: "/" });
    }
  });

  it("pedido, mesa (QR) e página de links da MESMA loja seguem como estão", () => {
    for (const path of ["/loja/pizzaria-do-ze/pedido/abc123", "/loja/pizzaria-do-ze/m/token-da-mesa", "/loja/pizzaria-do-ze/links"]) {
      expect(customDomainRoute(path, slug), path).toEqual({ kind: "next" });
    }
  });

  it("estáticos (fontes, ícones, fotos) passam", () => {
    for (const path of ["/favicon.ico", "/vitry-mark.svg", "/fonts/inter.woff2", "/media/stores/s1/foto-640.webp", "/_next/data/x.json"]) {
      expect(customDomainRoute(path, slug), path).toEqual({ kind: "next" });
    }
  });

  it("painel, plataforma, parceiro, cadastro, login e rotas internas do web: 404", () => {
    for (const path of ["/dashboard", "/dashboard/pedidos", "/login", "/cadastro", "/plataforma", "/plataforma/lojas", "/parceiro", "/parceiro/entrar", "/esqueci-senha", "/reset-senha", "/verificar-email", "/dev/fluxos", "/api/revalidate"]) {
      expect(customDomainRoute(path, slug), path).toEqual({ kind: "not-found" });
    }
  });

  it("outra loja não abre pelo domínio desta (nem pela raiz, nem por /loja/<outra>/..., nem com 'extensão' no caminho)", () => {
    for (const path of ["/outra-loja", "/loja/outra-loja", "/loja/outra-loja/links", "/loja/outra-loja/m/x.png", "/loja/pizzaria-do-ze-2/links", "/pizzaria-do-zeta"]) {
      expect(customDomainRoute(path, slug), path).toEqual({ kind: "not-found" });
    }
  });
});

// A marca do site é a BORDA quem põe: se o Caddyfile e o web divergirem no nome do cabeçalho ou no valor, o domínio próprio
// para de abrir o cardápio (ou, pior, o site da plataforma passa a se comportar como domínio próprio).
describe("domínio próprio: contrato com a borda (infra/Caddyfile)", () => {
  const caddy = readFileSync(fileURLToPath(new URL("../../../../infra/Caddyfile", import.meta.url)), "utf8");
  const siteBlock = (opening: string) => {
    const start = caddy.indexOf(`\n${opening} {\n`);
    expect(start, `site ${opening}`).toBeGreaterThan(-1);
    return caddy.slice(start, caddy.indexOf("\n}\n", start) + 3);
  };

  it("o snippet SEMPRE sobrescreve o cabeçalho do site com o argumento (o valor do visitante nunca chega ao web)", () => {
    const header = /\n\trequest_header (\S+) \{args\[0\]\}\n/.exec(caddy);
    expect(header, "request_header <nome> {args[0]} no (standard_site)").not.toBeNull();
    expect(header![1].toLowerCase()).toBe(SITE_HEADER);
  });

  it("todo site que importa o corpo comum diz qual site é; só o :443 é domínio próprio", () => {
    const imports = [...caddy.matchAll(/import standard_site(.*)\n/g)].map((m) => m[1].trim());
    expect(imports.length).toBeGreaterThanOrEqual(2);
    expect(imports.every((arg) => arg.length > 0), "import standard_site sem argumento").toBe(true);
    expect(imports.filter((arg) => arg === CUSTOM_DOMAIN_SITE)).toHaveLength(1);
    expect(siteBlock("{$DOMAIN}")).toContain("import standard_site plataforma");
    expect(siteBlock(":443")).toContain(`import standard_site ${CUSTOM_DOMAIN_SITE}`);
  });

  it("no :443 (domínio próprio) a API, o login e o WebSocket não existem: só a vitrine", () => {
    const block = siteBlock(":443");
    expect(block).toMatch(/@so_na_plataforma path \/api\/\* \/auth\/\* \/stores\/\* \/ws\/\* \/health\n\thandle @so_na_plataforma \{\n\t\trespond "not found" 404\n\t\}/);
    expect(block).toContain("on_demand");
  });

  it("o web de produção escuta em 0.0.0.0 (com 127.0.0.1 a reescrita da raiz vira proxy externo e o cardápio não abre)", () => {
    const compose = readFileSync(fileURLToPath(new URL("../../../../infra/docker-compose.yml", import.meta.url)), "utf8");
    const web = compose.slice(compose.indexOf("\n  web:\n"), compose.indexOf("\n  caddy:\n"));
    expect(web).toMatch(/\n {6}HOSTNAME: 0\.0\.0\.0\n/);
  });
});
