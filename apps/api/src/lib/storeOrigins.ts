import { prisma } from "@meucardapio/db";

// A1: o cardápio aberto pelo DOMÍNIO PRÓPRIO da loja (ou pelo subdomínio <slug>.PLATFORM_SUBDOMAIN_BASE) chama a API de outra origem.
// O CORS só abre para essa origem nas rotas PÚBLICAS da loja (/stores/:slug/...) e só quando o domínio é VERIFICADO e é DA MESMA loja do
// `:slug` da URL: um domínio de uma loja não fala com a vitrine de outra. Painel, plataforma e parceiro continuam só com WEB_ORIGIN.

const CACHE_TTL_MS = 60_000;
const CACHE_MAX = 2_000;
const cache = new Map<string, { slug: string | null; expiresAt: number }>();

export function clearStoreOriginCache(): void {
  cache.clear();
}

/** `:slug` de uma rota pública da loja (`/stores/<slug>/...`), ou null se a URL não é pública. */
export function publicStoreSlugOf(url: string): string | null {
  const match = /^\/stores\/([a-z0-9-]+)(?:[/?]|$)/i.exec(url);
  return match ? match[1].toLowerCase() : null;
}

function hostOf(origin: string): string | null {
  try {
    const parsed = new URL(origin);
    const secure = parsed.protocol === "https:";
    // Fora de produção aceita http (desenvolvimento local com hosts de teste).
    if (!secure && !(parsed.protocol === "http:" && process.env.NODE_ENV !== "production")) return null;
    if (parsed.port) return null; // domínio próprio é servido na porta padrão
    return parsed.hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return null;
  }
}

function platformSubdomainSlug(host: string): string | null {
  const base = (process.env.PLATFORM_SUBDOMAIN_BASE ?? "").trim().toLowerCase().replace(/\.$/, "");
  if (!base || !host.endsWith(`.${base}`)) return null;
  const label = host.slice(0, -(base.length + 1));
  return label && !label.includes(".") ? label : null;
}

/**
 * FONTE ÚNICA de "este host é o domínio próprio VERIFICADO de qual loja?" (slug, ou null se não for de ninguém ou ainda
 * PENDING). Sem cache: usada pelo CORS (abaixo, com cache) e pelo endpoint interno que o web consulta para servir o
 * cardápio na raiz do domínio próprio (GET /api/internal/store-host).
 */
export async function verifiedStoreSlugByHost(host: string): Promise<string | null> {
  const row = await prisma.storeDomain.findUnique({ where: { host }, select: { status: true, store: { select: { slug: true } } } });
  return row?.status === "VERIFIED" ? row.store.slug.toLowerCase() : null;
}

async function verifiedDomainSlug(host: string, now: number): Promise<string | null> {
  const hit = cache.get(host);
  if (hit && hit.expiresAt > now) return hit.slug;
  const slug = await verifiedStoreSlugByHost(host);
  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(host, { slug, expiresAt: now + CACHE_TTL_MS });
  return slug;
}

/** A origem pode chamar esta URL pública? (domínio verificado ou subdomínio da plataforma, da MESMA loja do `:slug`). */
export async function storeOriginAllowed(origin: string | undefined, url: string, now = Date.now()): Promise<boolean> {
  if (!origin) return false;
  const slug = publicStoreSlugOf(url);
  if (!slug) return false;
  const host = hostOf(origin);
  if (!host) return false;
  if (platformSubdomainSlug(host) === slug) return true;
  try {
    return (await verifiedDomainSlug(host, now)) === slug;
  } catch {
    return false; // banco fora: sem CORS extra (o cardápio pela origem do app continua funcionando)
  }
}
