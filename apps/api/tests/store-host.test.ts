import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { INTERNAL_AUTH_HEADER } from "../src/lib/clientIp";
import { verifiedStoreSlugByHost } from "../src/lib/storeOrigins";
import { makeApp, registerStore, resetDb } from "./helpers";

// A1 (domínio próprio): o web recebe pelo Caddy uma requisição no domínio próprio da loja e pergunta à API qual loja ele
// é (GET /api/internal/store-host?host=<host>) para servir o cardápio na raiz. Só domínio VERIFIED responde; o resto é
// 404 igual (não dá para enumerar). Quem pergunta é o web: rede interna + segredo de serviço (sem segredo configurado,
// basta a rede interna, como o ask de TLS). O ask de TLS e esta rota contam a MESMA história: o host que ganha
// certificado é o host que abre um cardápio.
const INTERNAL = "172.18.0.7"; // rede do Docker (o web)
const EXTERNAL = "203.0.113.9"; // internet
const SECRET = "segredo-de-servico-do-teste-com-mais-de-32-caracteres";

describe("domínio próprio: host → loja (GET /api/internal/store-host)", () => {
  let app: ReturnType<typeof makeApp>;

  beforeEach(async () => {
    await resetDb();
    delete process.env.API_INTERNAL_SECRET;
    app = makeApp();
    await app.ready();
  });
  afterEach(async () => {
    await app.close();
    delete process.env.API_INTERNAL_SECRET;
    await resetDb();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  const lookup = (host: string | null, options: { remoteAddress?: string; secret?: string } = {}) =>
    app.inject({
      method: "GET",
      url: host === null ? "/api/internal/store-host" : `/api/internal/store-host?host=${encodeURIComponent(host)}`,
      remoteAddress: options.remoteAddress ?? INTERNAL,
      headers: options.secret ? { [INTERNAL_AUTH_HEADER]: options.secret } : {},
    });
  const ask = (domain: string) => app.inject({ method: "GET", url: `/api/internal/tls-ask?domain=${encodeURIComponent(domain)}`, remoteAddress: INTERNAL });

  async function storeWithDomain(slug: string, host: string, status: "PENDING" | "VERIFIED"): Promise<string> {
    const { response } = await registerStore(app, { slug });
    const storeId = (JSON.parse(response.body) as { store: { id: string } }).store.id;
    const row = await prisma.storeDomain.create({ data: { storeId, host, status, token: `vitrynow-verify-${slug}`, verifiedAt: status === "VERIFIED" ? new Date() : null } });
    return row.id;
  }

  it("domínio VERIFIED ⇒ 200 com o slug da loja dona (e só o slug)", async () => {
    await storeWithDomain("pizzaria-do-ze", "cardapio.pizzariadoze.com.br", "VERIFIED");
    const res = await lookup("cardapio.pizzariadoze.com.br");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ slug: "pizzaria-do-ze" });
  });

  it("cada domínio leva à SUA loja (duas lojas, dois domínios)", async () => {
    await storeWithDomain("loja-um", "um.exemplo.com.br", "VERIFIED");
    await storeWithDomain("loja-dois", "dois.exemplo.com.br", "VERIFIED");
    expect((await lookup("um.exemplo.com.br")).json()).toEqual({ slug: "loja-um" });
    expect((await lookup("dois.exemplo.com.br")).json()).toEqual({ slug: "loja-dois" });
  });

  it("PENDING, desconhecido e removido ⇒ 404 com o MESMO corpo vazio (sem enumeração)", async () => {
    await storeWithDomain("loja-pendente", "pendente.exemplo.com.br", "PENDING");
    const verifiedId = await storeWithDomain("loja-verificada", "verificado.exemplo.com.br", "VERIFIED");
    const pending = await lookup("pendente.exemplo.com.br");
    const unknown = await lookup("ninguem.exemplo.com.br");
    expect(pending.statusCode).toBe(404);
    expect(unknown.statusCode).toBe(404);
    expect(pending.body).toBe(unknown.body);

    expect((await lookup("verificado.exemplo.com.br")).statusCode).toBe(200);
    await prisma.storeDomain.delete({ where: { id: verifiedId } });
    expect((await lookup("verificado.exemplo.com.br")).statusCode).toBe(404);
  });

  it("parâmetro ausente, repetido ou fora do formato de host ⇒ 404 sem consultar nada", async () => {
    for (const host of [null, "", "localhost", "http://x.com.br", "10.0.0.1", "x.com.br/dashboard", "a b.com.br"]) {
      expect((await lookup(host)).statusCode, String(host)).toBe(404);
    }
    const repeated = await app.inject({ method: "GET", url: "/api/internal/store-host?host=a.com.br&host=b.com.br", remoteAddress: INTERNAL });
    expect(repeated.statusCode).toBe(404);
  });

  it("normaliza como o cadastro: maiúsculas e ponto final", async () => {
    await storeWithDomain("loja-caixa", "cardapio.caixa.com.br", "VERIFIED");
    expect((await lookup("CARDAPIO.Caixa.com.br")).json()).toEqual({ slug: "loja-caixa" });
    expect((await lookup("cardapio.caixa.com.br.")).json()).toEqual({ slug: "loja-caixa" });
  });

  it("conexão de FORA da rede interna ⇒ 404, mesmo para domínio verificado e mesmo com o segredo certo", async () => {
    await storeWithDomain("loja-fora", "fora.exemplo.com.br", "VERIFIED");
    expect((await lookup("fora.exemplo.com.br", { remoteAddress: EXTERNAL })).statusCode).toBe(404);
    process.env.API_INTERNAL_SECRET = SECRET;
    expect((await lookup("fora.exemplo.com.br", { remoteAddress: EXTERNAL, secret: SECRET })).statusCode).toBe(404);
  });

  it("com segredo de serviço configurado: só o web (rede interna + segredo certo) recebe a resposta", async () => {
    await storeWithDomain("loja-segredo", "segredo.exemplo.com.br", "VERIFIED");
    process.env.API_INTERNAL_SECRET = SECRET;
    expect((await lookup("segredo.exemplo.com.br")).statusCode).toBe(404); // rede interna, sem segredo (ex.: outro container)
    expect((await lookup("segredo.exemplo.com.br", { secret: `${SECRET}-errado` })).statusCode).toBe(404);
    const ok = await lookup("segredo.exemplo.com.br", { secret: SECRET });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ slug: "loja-segredo" });
  });

  it("o ask de TLS e o host → loja concordam: o host com certificado é o host que abre um cardápio", async () => {
    await storeWithDomain("loja-tls", "tls.exemplo.com.br", "VERIFIED");
    await storeWithDomain("loja-tls-pendente", "tls-pendente.exemplo.com.br", "PENDING");
    for (const host of ["tls.exemplo.com.br", "tls-pendente.exemplo.com.br", "tls-ninguem.exemplo.com.br"]) {
      const certificate = (await ask(host)).statusCode === 200;
      const menu = (await lookup(host)).statusCode === 200;
      expect(menu, host).toBe(certificate);
    }
    expect((await ask("tls.exemplo.com.br")).statusCode).toBe(200);
  });

  it("verifiedStoreSlugByHost: fonte única usada pelo CORS e pela rota", async () => {
    await storeWithDomain("loja-fonte", "fonte.exemplo.com.br", "VERIFIED");
    await storeWithDomain("loja-fonte-pendente", "fonte-pendente.exemplo.com.br", "PENDING");
    expect(await verifiedStoreSlugByHost("fonte.exemplo.com.br")).toBe("loja-fonte");
    expect(await verifiedStoreSlugByHost("fonte-pendente.exemplo.com.br")).toBeNull();
    expect(await verifiedStoreSlugByHost("nada.exemplo.com.br")).toBeNull();
  });

  it("GET /api/store/domains diz para onde apontar o CNAME (host do app, WEB_ORIGIN)", async () => {
    const { cookie } = await registerStore(app, { slug: "loja-cname" });
    const previous = process.env.WEB_ORIGIN;
    process.env.WEB_ORIGIN = "https://app.exemplo-plataforma.com.br";
    try {
      const res = await app.inject({ method: "GET", url: "/api/store/domains", headers: { cookie: cookie! } });
      expect(res.statusCode).toBe(200);
      expect(res.json().dnsTarget).toBe("app.exemplo-plataforma.com.br");
    } finally {
      if (previous === undefined) delete process.env.WEB_ORIGIN;
      else process.env.WEB_ORIGIN = previous;
    }
  });
});
