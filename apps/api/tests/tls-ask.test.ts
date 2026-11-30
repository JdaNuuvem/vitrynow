import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { makeApp, registerStore, resetDb } from "./helpers";

// Ask de on-demand TLS do Caddy 2.11 (`on_demand_tls { permission http ... }`): o Caddy faz GET
// /api/internal/tls-ask?domain=<host> (ele acrescenta ?domain= sozinho e não envia cabeçalho) quando recebe SNI de um
// host sem certificado em cache. 2xx = emitir; demais = negar o handshake. A decisão vem do banco (zona da plataforma
// ou StoreDomain VERIFIED), nunca da configuração do Caddy. A identidade do chamador é a conexão vinda da rede interna
// do Docker (api:3000 não é publicada fora) — o segredo de serviço não chega nesse endpoint.
const BASE = "vitrynow.test.br";
const INTERNAL = "172.18.0.5"; // rede do Docker
const EXTERNAL = "203.0.113.50"; // fora das redes privadas: não é o Caddy

describe("on-demand TLS: ask do Caddy em GET /api/internal/tls-ask", () => {
  let app: ReturnType<typeof makeApp>;

  beforeEach(async () => {
    await resetDb();
    app = makeApp();
    process.env.PLATFORM_SUBDOMAIN_BASE = BASE;
    await app.ready();
  });
  afterEach(async () => {
    await app.close();
    delete process.env.PLATFORM_SUBDOMAIN_BASE;
    await resetDb();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  const ask = (domain: string | null, remoteAddress = INTERNAL) =>
    app.inject({ method: "GET", url: domain === null ? "/api/internal/tls-ask" : `/api/internal/tls-ask?domain=${encodeURIComponent(domain)}`, remoteAddress });

  async function addDomain(host: string, status: "PENDING" | "VERIFIED"): Promise<string> {
    const { response } = await registerStore(app, { slug: `loja-${host.replace(/\W+/g, "-").slice(0, 12)}` });
    const storeId = (JSON.parse(response.body) as { store: { id: string } }).store.id;
    const row = await prisma.storeDomain.create({ data: { storeId, host, status, token: "vitrynow-verify-teste", verifiedAt: status === "VERIFIED" ? new Date() : null } });
    return row.id;
  }

  it("conexão FORA da rede interna ⇒ 404, mesmo para host que seria liberado (o segredo não chega nesse endpoint)", async () => {
    await addDomain("cardapio.sualoja.com.br", "VERIFIED");
    expect((await ask("minha-loja.vitrynow.test.br", EXTERNAL)).statusCode).toBe(404);
    expect((await ask("cardapio.sualoja.com.br", EXTERNAL)).statusCode).toBe(404);
    expect((await ask(null, EXTERNAL)).statusCode).toBe(404);
  });

  it("rede interna + subdomínio da ZONA da plataforma ⇒ 200 allowed:true (mesmo sem loja cadastrada com esse slug)", async () => {
    const res = await ask("minha-loja.vitrynow.test.br");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ allowed: true });
    expect(await prisma.store.count()).toBe(0); // nada foi criado: a zona inteira é liberada pela configuração
  });

  it("sem PLATFORM_SUBDOMAIN_BASE no servidor ⇒ subdomínio de zona nenhuma ⇒ 404", async () => {
    delete process.env.PLATFORM_SUBDOMAIN_BASE;
    expect((await ask("minha-loja.vitrynow.test.br")).statusCode).toBe(404);
    expect((await ask(BASE)).statusCode).toBe(404);
  });

  it("domínio próprio VERIFIED ⇒ 200 allowed:true (o ask não tem contexto de loja: host é único no banco)", async () => {
    const { response } = await registerStore(app, { slug: "outra-loja" }); // a dona pode ser qualquer uma
    expect(response.statusCode).toBeGreaterThanOrEqual(200);
    await addDomain("cardapio.sualoja.com.br", "VERIFIED");
    const res = await ask("cardapio.sualoja.com.br");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ allowed: true });
  });

  it("domínio PENDING, inexistente ou já removido ⇒ 404 (remover para de emitir logo)", async () => {
    const pendingId = await addDomain("pendente.sualoja.com.br", "PENDING");
    expect((await ask("pendente.sualoja.com.br")).statusCode).toBe(404);
    expect((await ask("nenhum.sualoja.com.br")).statusCode).toBe(404);

    const verifiedId = await addDomain("verificado.sualoja.com.br", "VERIFIED");
    expect((await ask("verificado.sualoja.com.br")).statusCode).toBe(200);
    await prisma.storeDomain.delete({ where: { id: verifiedId } });
    expect((await ask("verificado.sualoja.com.br")).statusCode).toBe(404);
    expect(pendingId).toBeTruthy();
  });

  it("parâmetro ausente ou fora do formato de host ⇒ 404 (sem nome válido, sem certificado)", async () => {
    for (const domain of [null, "", "localhost", "http://x.com", "10.0.0.1"]) expect((await ask(domain)).statusCode, String(domain)).toBe(404);
    expect((await app.inject({ method: "GET", url: "/api/internal/tls-ask?domain=a&domain=b", remoteAddress: INTERNAL })).statusCode).toBe(404); // parâmetro repetido: não é string
  });

  it("normaliza como o cadastro (maiúsculas e ponto final saem no schema)", async () => {
    await addDomain("cardapio.sualoja.com.br", "VERIFIED");
    expect((await ask("CARDAPIO.SUALOJA.COM.BR")).statusCode).toBe(200);
    const zone = await ask(`minha-loja.${BASE}.`);
    expect(zone.statusCode).toBe(200);
  });
});
