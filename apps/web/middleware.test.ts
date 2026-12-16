// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StoreHostResult } from "@/lib/storeHost";

// A1: o middleware só age em requisição marcada pelo Caddy como domínio próprio; nela, a raiz é o cardápio da loja dona do
// domínio VERIFICADO e o painel/plataforma não existem. Sem a marca, nada muda (site da plataforma, dev, chamadas internas).
const resolveStoreHost = vi.fn<(host: string) => Promise<StoreHostResult>>();
vi.mock("@/lib/storeHost", () => ({ resolveStoreHost: (host: string) => resolveStoreHost(host) }));

const { middleware } = await import("./middleware");

function request(path: string, options: { host?: string; site?: string | null } = {}): NextRequest {
  const host = options.host ?? "cardapio.pizzariadoze.com.br";
  const headers: Record<string, string> = { host };
  const site = options.site === undefined ? "dominio-proprio" : options.site;
  if (site !== null) headers["x-vitry-site"] = site;
  return new NextRequest(new URL(path, `http://${host}`), { headers });
}

const rewrittenTo = (response: Response) => {
  const target = response.headers.get("x-middleware-rewrite");
  return target ? new URL(target).pathname + new URL(target).search : null;
};
const passedThrough = (response: Response) => response.headers.get("x-middleware-next") === "1";

describe("middleware do domínio próprio", () => {
  beforeEach(() => {
    resolveStoreHost.mockReset();
    resolveStoreHost.mockImplementation(async (host) => (host === "cardapio.pizzariadoze.com.br" ? { status: "ok", slug: "pizzaria-do-ze" } : { status: "not-found" }));
  });

  it("sem a marca do Caddy (site da plataforma, dev, chamada interna): segue intacto e não consulta a API", async () => {
    for (const site of [null, "plataforma", "outra-coisa"]) {
      const response = await middleware(request("/dashboard", { site }));
      expect(passedThrough(response), String(site)).toBe(true);
    }
    expect(passedThrough(await middleware(request("/", { site: null, host: "app.vitryfood.com.br" })))).toBe(true);
    expect(resolveStoreHost).not.toHaveBeenCalled();
  });

  it("raiz do domínio próprio VERIFICADO = cardápio da loja dona (com a query)", async () => {
    const response = await middleware(request("/?reels=1"));
    expect(rewrittenTo(response)).toBe("/pizzaria-do-ze?reels=1");
    expect(resolveStoreHost).toHaveBeenCalledWith("cardapio.pizzariadoze.com.br");
  });

  it("o Host chega com porta/maiúsculas: normaliza antes de consultar", async () => {
    await middleware(request("/", { host: "Cardapio.PizzariaDoZe.com.br:443" }));
    expect(resolveStoreHost).toHaveBeenCalledWith("cardapio.pizzariadoze.com.br");
  });

  it("/<slug> da própria loja volta para a raiz do MESMO host (query mantida)", async () => {
    const response = await middleware(request("/pizzaria-do-ze?mesa=1"));
    expect(response.status).toBe(308);
    const location = new URL(response.headers.get("location")!);
    expect(location.host).toBe("cardapio.pizzariadoze.com.br");
    expect(location.pathname + location.search).toBe("/?mesa=1");
  });

  it("pedido, QR da mesa e links da MESMA loja passam", async () => {
    for (const path of ["/loja/pizzaria-do-ze/pedido/abc", "/loja/pizzaria-do-ze/m/tok", "/loja/pizzaria-do-ze/links"]) {
      expect(passedThrough(await middleware(request(path))), path).toBe(true);
    }
  });

  it("painel, plataforma, parceiro, login e outras lojas: 404 no domínio próprio", async () => {
    for (const path of ["/dashboard", "/plataforma", "/parceiro/entrar", "/login", "/cadastro", "/outra-loja", "/loja/outra-loja/links", "/api/revalidate"]) {
      const response = await middleware(request(path));
      expect(response.status, path).toBe(404);
      expect(rewrittenTo(response), path).toBeNull();
    }
  });

  it("host NÃO verificado (ou removido) com a marca: 404 em tudo, inclusive na raiz", async () => {
    for (const path of ["/", "/dashboard", "/loja/pizzaria-do-ze/links"]) {
      const response = await middleware(request(path, { host: "pendente.exemplo.com.br" }));
      expect(response.status, path).toBe(404);
    }
  });

  it("Host que não é nome de domínio (IP, nome interno): 404 sem consultar a API", async () => {
    for (const host of ["10.0.0.5", "web:3000", "localhost"]) {
      expect((await middleware(request("/", { host }))).status, host).toBe(404);
    }
    expect(resolveStoreHost).not.toHaveBeenCalled();
  });

  it("API fora do ar: 503 curto com Retry-After (não mostra loja nenhuma)", async () => {
    resolveStoreHost.mockResolvedValue({ status: "unavailable" });
    const response = await middleware(request("/"));
    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("5");
  });
});
