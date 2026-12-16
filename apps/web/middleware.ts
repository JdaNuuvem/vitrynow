import { NextResponse, type NextRequest } from "next/server";
import { CUSTOM_DOMAIN_SITE, SITE_HEADER, customDomainHost, customDomainRoute } from "@/core/routing/customDomain";
import { resolveStoreHost } from "@/lib/storeHost";

// A1 — domínio próprio da loja. Só age quando o Caddy marca a requisição como vinda de um domínio próprio
// (`x-vitry-site: dominio-proprio`, site `:443`); todo o resto (site da plataforma, dev, chamadas internas) segue intacto.
// Regras em core/routing/customDomain.ts; host → loja em lib/storeHost.ts (API, só domínio VERIFICADO).

const TEXT = { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" };

function notFound(): NextResponse {
  return new NextResponse("Página não encontrada.", { status: 404, headers: TEXT });
}

export async function middleware(request: NextRequest): Promise<NextResponse> {
  if (request.headers.get(SITE_HEADER) !== CUSTOM_DOMAIN_SITE) return NextResponse.next();

  const host = customDomainHost(request.headers.get("host"));
  if (!host) return notFound();
  const store = await resolveStoreHost(host);
  if (store.status === "unavailable") {
    return new NextResponse("Cardápio indisponível no momento. Tente de novo em instantes.", { status: 503, headers: { ...TEXT, "retry-after": "5" } });
  }
  if (store.status === "not-found") return notFound(); // host não verificado (ou removido): nada de loja nenhuma

  const action = customDomainRoute(request.nextUrl.pathname, store.slug);
  switch (action.kind) {
    case "rewrite": {
      // Reescrita INTERNA: a URL tem a mesma origem com que o Next recebeu a requisição (nextUrl). Isso exige o servidor do
      // web escutando em 0.0.0.0 (HOSTNAME no compose): com 127.0.0.1 o Next troca o host por "localhost" e trata a
      // reescrita como proxy externo (o middleware roda de novo sem o Host do domínio e responde 404).
      const url = request.nextUrl.clone(); // mantém a query (?reels=1 etc.)
      url.pathname = action.pathname;
      return NextResponse.rewrite(url);
    }
    case "redirect":
      // Endereço absoluto no PRÓPRIO domínio (sempre https: só o site :443 do Caddy marca a requisição). Montar a partir do
      // nextUrl poderia vazar o host/porta internos do web atrás do proxy.
      return NextResponse.redirect(new URL(`${action.location}${request.nextUrl.search}`, `https://${host}`), 308);
    case "next":
      return NextResponse.next();
    default:
      return notFound();
  }
}

export const config = {
  // Estáticos do próprio Next nunca passam por aqui (não dependem de loja nem de domínio).
  matcher: ["/((?!_next/static|_next/image).*)"],
};
