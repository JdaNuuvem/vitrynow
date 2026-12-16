import { registerStoreSchema } from "@meucardapio/shared-types";
import { internalApiUrl, internalHeaders } from "./internalApi";

// A1: domínio próprio → loja. Pergunta à API (GET /api/internal/store-host, rede interna + segredo de serviço) qual loja tem
// este host VERIFICADO. Roda no middleware do Next (runtime edge) a cada requisição que chega pelo domínio próprio, então
// guarda a resposta em memória: a loja muda de domínio raramente e "não é de ninguém" também é lembrado (um host qualquer no
// cabeçalho Host não vira uma consulta por requisição). Teto de entradas: a memória não cresce com hosts inventados.

export type StoreHostResult = { status: "ok"; slug: string } | { status: "not-found" } | { status: "unavailable" };

export const STORE_HOST_OK_SECONDS = 60; // domínio removido/trocado para de abrir em até 1 min (o CORS da API usa o mesmo prazo)
export const STORE_HOST_MISSING_SECONDS = 30;
export const STORE_HOST_FAILED_SECONDS = 5; // API fora: não martela; a próxima tentativa sai logo
export const STORE_HOST_TIMEOUT_MS = 3000;
export const STORE_HOST_MAX_ENTRIES = 1000;

// O que a API devolve é slug de loja (mesma regra do cadastro); qualquer outra coisa é tratada como falha.
const isStoreSlug = (value: unknown): value is string => registerStoreSchema.shape.slug.safeParse(value).success;

const cache = new Map<string, { result: StoreHostResult; expiresAt: number }>();
const inflight = new Map<string, Promise<StoreHostResult>>();

/** Só para testes. */
export function resetStoreHostCache(): void {
  cache.clear();
  inflight.clear();
}

function remember(host: string, result: StoreHostResult, now: number): void {
  const seconds = result.status === "ok" ? STORE_HOST_OK_SECONDS : result.status === "not-found" ? STORE_HOST_MISSING_SECONDS : STORE_HOST_FAILED_SECONDS;
  if (!cache.has(host) && cache.size >= STORE_HOST_MAX_ENTRIES) {
    for (const [key, entry] of cache) if (entry.expiresAt <= now) cache.delete(key);
    if (cache.size >= STORE_HOST_MAX_ENTRIES) cache.delete(cache.keys().next().value as string); // sai o mais antigo
  }
  cache.set(host, { result, expiresAt: now + seconds * 1000 });
}

/** UMA consulta à API, sem cache. `redirect: "error"`: o segredo de serviço nunca segue um redirecionamento (ST-41). */
export async function fetchStoreHost(host: string, fetchImpl: typeof fetch = fetch, timeoutMs = STORE_HOST_TIMEOUT_MS): Promise<StoreHostResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const baseUrl = internalApiUrl();
    const response = await fetchImpl(`${baseUrl}/api/internal/store-host?host=${encodeURIComponent(host)}`, {
      headers: internalHeaders(baseUrl),
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
    });
    if (response.status === 404) return { status: "not-found" };
    if (!response.ok) return { status: "unavailable" };
    const slug = ((await response.json()) as { slug?: unknown } | null)?.slug;
    return isStoreSlug(slug) ? { status: "ok", slug } : { status: "unavailable" };
  } catch {
    return { status: "unavailable" };
  } finally {
    clearTimeout(timer);
  }
}

/** Loja do domínio próprio `host` (já normalizado), com cache em memória e uma consulta por host de cada vez. */
export async function resolveStoreHost(host: string, fetchImpl: typeof fetch = fetch, now: () => number = Date.now): Promise<StoreHostResult> {
  const hit = cache.get(host);
  if (hit && hit.expiresAt > now()) return hit.result;
  const running = inflight.get(host);
  if (running) return running;
  const started = fetchStoreHost(host, fetchImpl)
    .then((result) => {
      remember(host, result, now());
      return result;
    })
    .finally(() => inflight.delete(host));
  inflight.set(host, started);
  return started;
}
