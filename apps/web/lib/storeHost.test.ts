// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INTERNAL_SECRET_HEADER } from "./internalApi";
import { STORE_HOST_MAX_ENTRIES, STORE_HOST_MISSING_SECONDS, STORE_HOST_OK_SECONDS, fetchStoreHost, resetStoreHostCache, resolveStoreHost } from "./storeHost";

// A1: o middleware pergunta à API qual loja tem o domínio próprio. Uma consulta por host (cache em memória, com teto), o
// segredo de serviço só para host interno e nunca atrás de redirecionamento, e qualquer resposta estranha vira falha.
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("host → loja (lib/storeHost)", () => {
  beforeEach(() => {
    resetStoreHostCache();
    process.env.API_INTERNAL_URL = "http://api:3001";
    process.env.API_INTERNAL_SECRET = "segredo-do-web";
  });
  afterEach(() => {
    delete process.env.API_INTERNAL_URL;
    delete process.env.API_INTERNAL_SECRET;
  });

  it("chama a rota interna da API com o host, o segredo de serviço e sem seguir redirecionamento", async () => {
    const fetchImpl = vi.fn(async () => json(200, { slug: "pizzaria-do-ze" }));
    expect(await fetchStoreHost("cardapio.sualoja.com.br", fetchImpl as unknown as typeof fetch)).toEqual({ status: "ok", slug: "pizzaria-do-ze" });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://api:3001/api/internal/store-host?host=cardapio.sualoja.com.br");
    expect((init.headers as Record<string, string>)[INTERNAL_SECRET_HEADER]).toBe("segredo-do-web");
    expect(init.redirect).toBe("error");
  });

  it("API num endereço PÚBLICO: consulta sem o segredo (mesma regra do SSR do cardápio)", async () => {
    process.env.API_INTERNAL_URL = "https://api.exemplo.com.br";
    const fetchImpl = vi.fn(async () => json(404, {}));
    await fetchStoreHost("cardapio.sualoja.com.br", fetchImpl as unknown as typeof fetch);
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>)[INTERNAL_SECRET_HEADER]).toBeUndefined();
  });

  it("404 = domínio de ninguém; 5xx, rede fora ou corpo estranho = indisponível", async () => {
    const run = (impl: () => Promise<Response>) => fetchStoreHost("x.com.br", vi.fn(impl) as unknown as typeof fetch);
    expect(await run(async () => json(404, {}))).toEqual({ status: "not-found" });
    expect(await run(async () => json(500, {}))).toEqual({ status: "unavailable" });
    expect(await run(async () => json(429, {}))).toEqual({ status: "unavailable" });
    expect(await run(async () => { throw new TypeError("fetch failed"); })).toEqual({ status: "unavailable" });
    for (const body of [{}, { slug: 1 }, { slug: "" }, { slug: "../dashboard" }, { slug: "Loja" }, null]) {
      expect(await run(async () => json(200, body)), JSON.stringify(body)).toEqual({ status: "unavailable" });
    }
  });

  it("API que não responde: desiste no prazo e devolve indisponível", async () => {
    const hanging = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(new Error("abortado")))));
    expect(await fetchStoreHost("x.com.br", hanging as unknown as typeof fetch, 20)).toEqual({ status: "unavailable" });
  });

  it("guarda a resposta: o mesmo host não vira uma consulta por requisição (loja e 'de ninguém')", async () => {
    let now = 1_000_000;
    const fetchImpl = vi.fn(async (url: string) => (url.includes("loja.com.br") ? json(200, { slug: "loja" }) : json(404, {})));
    const f = fetchImpl as unknown as typeof fetch;
    for (let i = 0; i < 5; i++) {
      expect(await resolveStoreHost("cardapio.loja.com.br", f, () => now)).toEqual({ status: "ok", slug: "loja" });
      expect(await resolveStoreHost("ninguem.com.br", f, () => now)).toEqual({ status: "not-found" });
    }
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    now += (STORE_HOST_MISSING_SECONDS + 1) * 1000; // "de ninguém" vence antes
    await resolveStoreHost("ninguem.com.br", f, () => now);
    await resolveStoreHost("cardapio.loja.com.br", f, () => now);
    expect(fetchImpl).toHaveBeenCalledTimes(3);

    now += STORE_HOST_OK_SECONDS * 1000; // domínio removido para de abrir no prazo
    await resolveStoreHost("cardapio.loja.com.br", f, () => now);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it("vários visitantes juntos no mesmo host: UMA consulta", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const fetchImpl = vi.fn(async () => { await gate; return json(200, { slug: "loja" }); });
    const all = Promise.all(Array.from({ length: 10 }, () => resolveStoreHost("cardapio.loja.com.br", fetchImpl as unknown as typeof fetch)));
    release();
    expect(new Set((await all).map((r) => JSON.stringify(r)))).toEqual(new Set([JSON.stringify({ status: "ok", slug: "loja" })]));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("hosts inventados não fazem a memória crescer sem fim (teto de entradas)", async () => {
    const fetchImpl = vi.fn(async () => json(404, {}));
    for (let i = 0; i < STORE_HOST_MAX_ENTRIES + 50; i++) await resolveStoreHost(`h${i}.exemplo.com.br`, fetchImpl as unknown as typeof fetch, () => 0);
    fetchImpl.mockClear();
    await resolveStoreHost("h0.exemplo.com.br", fetchImpl as unknown as typeof fetch, () => 0); // o mais antigo saiu: consulta de novo
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await resolveStoreHost(`h${STORE_HOST_MAX_ENTRIES + 49}.exemplo.com.br`, fetchImpl as unknown as typeof fetch, () => 0); // o recente ficou
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
