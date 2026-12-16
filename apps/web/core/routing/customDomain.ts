import { customDomainSchema, storeMenuPath } from "@meucardapio/shared-types";

// A1 — DOMÍNIO PRÓPRIO DA LOJA (cardapio.sualoja.com.br). Quem chega por ele é o Caddy, no site `:443` (certificado sob
// demanda, só para domínio VERIFICADO), que marca a requisição com `x-vitry-site: dominio-proprio` (o site da plataforma
// marca `plataforma`; o valor do cliente é sempre sobrescrito na borda). Sem a marca (dev, chamada interna web:3000, site
// da plataforma) o web se comporta exatamente como antes.
// No domínio próprio só existe a vitrine DAQUELA loja: a raiz é o cardápio e /loja/<slug>/... (pedido, mesa, links) da
// MESMA loja seguem funcionando. Painel, plataforma, parceiro, cadastro, login, outras lojas e rotas internas: 404.

export const SITE_HEADER = "x-vitry-site";
export const CUSTOM_DOMAIN_SITE = "dominio-proprio";

/** Host do cabeçalho `Host` normalizado como o cadastro (`customDomainSchema`), sem porta; null se não for um host válido. */
export function customDomainHost(rawHost: string | null | undefined): string | null {
  if (!rawHost) return null;
  const withoutPort = rawHost.trim().replace(/:\d{1,5}$/, "");
  const parsed = customDomainSchema.safeParse(withoutPort);
  return parsed.success ? parsed.data : null;
}

export type CustomDomainAction =
  | { kind: "rewrite"; pathname: string } // serve outro caminho do web sem mudar o endereço no navegador
  | { kind: "redirect"; location: string } // endereço canônico no domínio próprio
  | { kind: "next" } // segue como está
  | { kind: "not-found" };

// Arquivos estáticos (public/, ícones, fontes, manifest): caminho cujo ÚLTIMO trecho tem extensão. Nenhuma página do web
// (painel incluso) tem extensão no caminho, então isso não abre tela nenhuma; a pasta /media é servida pelo Caddy/web.
const STATIC_FILE = /\/[^/]+\.[a-z0-9]{1,8}$/i;

/** O que fazer com `pathname` no domínio próprio da loja `slug` (o slug vem da API, de domínio VERIFICADO). */
export function customDomainRoute(pathname: string, slug: string): CustomDomainAction {
  const menuPath = storeMenuPath(slug); // "/<slug>": o endereço do cardápio na plataforma
  const storePrefix = `/loja${menuPath}`; // "/loja/<slug>": rota interna do cardápio e das páginas da loja
  // A raiz vira "/<slug>", exatamente o caminho da plataforma (o next.config o reescreve para a página /loja/<slug>). NÃO
  // reescrever direto para /loja/<slug>: a reescrita do middleware passa de novo pelos redirects do next.config, e o
  // endereço antigo /loja/<slug> redireciona para /<slug> (o visitante sairia da raiz).
  if (pathname === "/") return { kind: "rewrite", pathname: menuPath };
  // O endereço da plataforma (/<slug>, e /loja/<slug> que o next.config já manda para /<slug>) vira a raiz: links internos
  // da vitrine que usam storeMenuPath ("Ver o cardápio") continuam funcionando no domínio próprio.
  if (pathname === menuPath || pathname === `${menuPath}/` || pathname === storePrefix || pathname === `${storePrefix}/`) {
    return { kind: "redirect", location: "/" };
  }
  if (pathname.startsWith(`${storePrefix}/`)) return { kind: "next" }; // pedido, mesa (QR) e links da MESMA loja
  if (pathname.startsWith("/_next/") || pathname.startsWith("/media/")) return { kind: "next" };
  if (STATIC_FILE.test(pathname) && !pathname.startsWith("/loja/")) return { kind: "next" }; // /loja/<outra>/... nunca, nem com "extensão"
  return { kind: "not-found" };
}
