import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { login, makeApp, registerStore, resetDb } from "./helpers";
import { setStoreDomainsDnsForTests } from "../src/modules/storeDomains/storeDomains.module";

// Domínios/subdomínios da loja: cadastra host próprio, gera registro TXT `_vitrynow.<host>`, verifica via resolveTxt
// (injetado aqui — sem rede no teste) e o subdomínio padrão da plataforma é derivado do slug + PLATFORM_SUBDOMAIN_BASE.
const BASE = "vitrynow.test.br";

describe("domínios e subdomínios da loja (verificação TXT no DNS)", () => {
  let app: ReturnType<typeof makeApp>;
  let dnsCalls: string[] = [];
  let dnsResult: Record<string, string[][] | Error> = {};

  beforeEach(async () => {
    await resetDb();
    app = makeApp();
    process.env.PLATFORM_SUBDOMAIN_BASE = BASE;
    dnsCalls = [];
    dnsResult = {};
    await app.ready();
  });
  afterEach(async () => {
    await app.close();
    delete process.env.PLATFORM_SUBDOMAIN_BASE;
    setStoreDomainsDnsForTests(null);
    await resetDb();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  function useDns(map: Record<string, string[][] | Error>): void {
    dnsResult = map;
    setStoreDomainsDnsForTests(async (name) => {
      dnsCalls.push(name);
      const value = dnsResult[name];
      if (!value) throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
      if (value instanceof Error) throw value;
      return value;
    });
  }

  const add = (cookie: string, host: unknown) => app.inject({ method: "POST", url: "/api/store/domains", headers: { cookie }, payload: { host } });
  const list = (cookie?: string) => app.inject({ method: "GET", url: "/api/store/domains", headers: cookie ? { cookie } : {} });
  const verify = (cookie: string, id: string) => app.inject({ method: "POST", url: `/api/store/domains/${id}/verify`, headers: { cookie } });
  const remove = (cookie: string, id: string) => app.inject({ method: "DELETE", url: `/api/store/domains/${id}`, headers: { cookie } });

  async function staffOf(ownerCookie: string): Promise<string> {
    const email = `staff-${Math.random().toString(36).slice(2, 10)}@t.com`;
    await app.inject({ method: "POST", url: "/api/users", headers: { cookie: ownerCookie }, payload: { email, password: "provisoria1" } });
    const { cookie } = await login(app, email, "provisoria1");
    return cookie!;
  }

  it("sem autenticação ⇒ 401; com base de plataforma configurada ⇒ subdomínio padrão derivado do slug e lista vazia", async () => {
    expect((await list()).statusCode).toBe(401);
    const { cookie, response } = await registerStore(app, { slug: "minha-loja" });
    const storeId = (JSON.parse(response.body) as { store: { id: string } }).store.id;
    expect(storeId).toBeTruthy();
    const res = await list(cookie!);
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.platform).toEqual({ host: "minha-loja.vitrynow.test.br", url: "https://minha-loja.vitrynow.test.br/minha-loja" });
    expect(body.domains).toEqual([]);
  });

  it("sem PLATFORM_SUBDOMAIN_BASE no servidor ⇒ platform null (o resto continua funcionando)", async () => {
    delete process.env.PLATFORM_SUBDOMAIN_BASE;
    const { cookie } = await registerStore(app);
    const body = JSON.parse((await list(cookie!)).body);
    expect(body.platform).toBeNull();
    expect(body.menuUrl).toMatch(/^https?:\/\/[^/]+\/[a-z0-9-]+$/);
    expect(body.domains).toEqual([]);
  });

  it("cadastra normalizado em PENDING com TXT nome/valor; reenviar o MESMO host não cria nem troca token", async () => {
    const { cookie } = await registerStore(app);
    const first = await add(cookie!, "  Cardapio.SuaLoja.com.br ");
    expect(first.statusCode).toBe(201);
    const created = JSON.parse(first.body);
    expect(created.created).toBe(true);
    expect(created.domain.host).toBe("cardapio.sualoja.com.br");
    expect(created.domain.status).toBe("PENDING");
    expect(created.domain.verifyName).toBe("_vitrynow.cardapio.sualoja.com.br");
    expect(created.domain.verifyValue).toMatch(/^vitrynow-verify-[0-9a-f]{48}$/);
    expect(created.domain.verifiedAt).toBeNull();

    const again = await add(cookie!, "cardapio.sualoja.com.br");
    expect(again.statusCode).toBe(200);
    const repeat = JSON.parse(again.body);
    expect(repeat.created).toBe(false);
    expect(repeat.domain.id).toBe(created.domain.id);
    expect(repeat.domain.verifyValue).toBe(created.domain.verifyValue); // mesmo token: o dono não precisa recriar o TXT
    expect(await prisma.storeDomain.count({ where: { host: "cardapio.sualoja.com.br" } })).toBe(1);
  });

  it("formato inválido segue o customDomainSchema ⇒ 400 e nada é gravado", async () => {
    const { cookie } = await registerStore(app);
    for (const bad of ["http://x.com", "localhost", "10.0.0.1", undefined]) {
      const refused = await add(cookie!, bad);
      expect(refused.statusCode, String(bad)).toBe(400);
      // BUG-038: erro em TEXTO com código (antes ia um objeto e a tela dizia que o servidor falhou)
      expect(JSON.parse(refused.body), String(bad)).toEqual({ code: "CUSTOM_DOMAIN_INVALID", error: expect.stringContaining("cardapio.minhaloja.com.br") });
    }
    expect(await prisma.storeDomain.count()).toBe(0);
  });

  it("host dentro da ZONA da plataforma (subdomínio Vitry) ⇒ 400 CUSTOM_DOMAIN_PLATFORM_ZONE — o cliente só reivindicaria domínio nosso", async () => {
    const { cookie } = await registerStore(app);
    for (const zone of ["minhaloja.vitrynow.test.br", "vitrynow.test.br"]) {
      const res = await add(cookie!, zone);
      expect(res.statusCode, zone).toBe(400);
      expect(JSON.parse(res.body).code).toBe("CUSTOM_DOMAIN_PLATFORM_ZONE");
    }
    expect(await prisma.storeDomain.count()).toBe(0);
  });

  it("OUTRA loja pedindo o MESMO host ⇒ 409 CUSTOM_DOMAIN_TAKEN; a dona original segue com ele", async () => {
    const a = await registerStore(app);
    const b = await registerStore(app);
    expect((await add(a.cookie!, "loja-a.com.br")).statusCode).toBe(201);
    const taken = await add(b.cookie!, "LOJA-A.com.br");
    expect(taken.statusCode).toBe(409);
    expect(JSON.parse(taken.body).code).toBe("CUSTOM_DOMAIN_TAKEN");
    expect(await prisma.storeDomain.findUnique({ where: { host: "loja-a.com.br" } })).toMatchObject({ storeId: (JSON.parse(a.response.body) as { store: { id: string } }).store.id });
    expect((await add(b.cookie!, "loja-b.com.br")).statusCode).toBe(201); // a recusa não travou a loja B
  });

  it("CORRIDA: duas lojas pedem o MESMO host ao mesmo tempo ⇒ exatamente uma leva (o índice decide), a outra 409", async () => {
    const lojas = [await registerStore(app), await registerStore(app)];
    const respostas = await Promise.all(lojas.map((l) => add(l.cookie!, "disputa.com.br")));
    expect(respostas.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect(await prisma.storeDomain.count({ where: { host: "disputa.com.br" } })).toBe(1);
  });

  it("verificar SEM o TXT no lugar ⇒ 200 verified:false e continua PENDING (DNS fora do ar também é verified:false, nunca 5xx)", async () => {
    const { cookie } = await registerStore(app);
    const { domain } = JSON.parse((await add(cookie!, "cardapio.sualoja.com.br")).body);
    useDns({}); // NXDOMAIN para qualquer nome
    const noRecord = await verify(cookie!, domain.id);
    expect(noRecord.statusCode).toBe(200);
    expect(JSON.parse(noRecord.body).verified).toBe(false);
    expect(dnsCalls).toEqual(["_vitrynow.cardapio.sualoja.com.br"]); // consultou o nome _vitrynow.<host>
    expect((await prisma.storeDomain.findUniqueOrThrow({ where: { id: domain.id } })).status).toBe("PENDING");

    useDns({ "_vitrynow.cardapio.sualoja.com.br": new Error("SERVFAIL") });
    expect(JSON.parse((await verify(cookie!, domain.id)).body).verified).toBe(false);
    expect((await prisma.storeDomain.findUniqueOrThrow({ where: { id: domain.id } })).status).toBe("PENDING");
  });

  it("verificar com TXT ERRADO ⇒ verified:false; com o token certo ⇒ VERIFIED + verifiedAt, e reverificar não consulta DNS de novo", async () => {
    const { cookie } = await registerStore(app);
    const { domain } = JSON.parse((await add(cookie!, "cardapio.sualoja.com.br")).body);
    const name = `_vitrynow.${domain.host}`;
    useDns({ [name]: [["registro-outra-coisa", "vitrynow-verify-nao-e-esse"]] });
    expect(JSON.parse((await verify(cookie!, domain.id)).body).verified).toBe(false);

    useDns({ [name]: [["algum-registro-antigo", domain.verifyValue]] });
    const ok = await verify(cookie!, domain.id);
    expect(ok.statusCode).toBe(200);
    const done = JSON.parse(ok.body);
    expect(done.verified).toBe(true);
    expect(done.domain.status).toBe("VERIFIED");
    expect(done.domain.verifiedAt).not.toBeNull();
    const stored = await prisma.storeDomain.findUniqueOrThrow({ where: { id: domain.id } });
    expect(stored.status).toBe("VERIFIED");
    expect(stored.verifiedAt).toBeInstanceOf(Date);

    const antes = dnsCalls.length;
    expect(JSON.parse((await verify(cookie!, domain.id)).body).verified).toBe(true);
    expect(dnsCalls.length).toBe(antes); // já VERIFIED: responde direto
  });

  it("isolamento entre lojas: id de domínio da loja A não é visto nem mexido pela loja B (404)", async () => {
    const a = await registerStore(app);
    const b = await registerStore(app);
    const { domain } = JSON.parse((await add(a.cookie!, "loja-a.com.br")).body);
    useDns({ [`_vitrynow.${domain.host}`]: [domain.verifyValue] });
    expect((await verify(b.cookie!, domain.id)).statusCode).toBe(404);
    expect((await remove(b.cookie!, domain.id)).statusCode).toBe(404);
    expect((await verify(a.cookie!, domain.id)).statusCode).toBe(200); // dono de fato verifica
    expect(JSON.parse((await list(b.cookie!)).body).domains).toEqual([]); // lista da B não mostra o host da A
  });

  it("remover apaga a linha e o host pode ser cadastrado DE NOVO (token novo); remover id inexistente ⇒ 404", async () => {
    const { cookie } = await registerStore(app);
    const { domain } = JSON.parse((await add(cookie!, "cardapio.sualoja.com.br")).body);
    expect((await remove(cookie!, domain.id)).body).toContain('"deleted":true');
    expect(await prisma.storeDomain.count()).toBe(0);
    expect((await remove(cookie!, domain.id)).statusCode).toBe(404);

    const readded = JSON.parse((await add(cookie!, "cardapio.sualoja.com.br")).body);
    expect(readded.domain.id).not.toBe(domain.id);
    expect(readded.domain.verifyValue).not.toBe(domain.verifyValue); // token antigo não vale mais
    expect(readded.domain.status).toBe("PENDING");
  });

  it("STAFF vê a lista mas cadastra/verifica/remove só o DONO (403)", async () => {
    const owner = await registerStore(app);
    const staff = await staffOf(owner.cookie!);
    expect((await list(staff)).statusCode).toBe(200);
    expect((await add(staff, "cardapio.sualoja.com.br")).statusCode).toBe(403);
    const { domain } = JSON.parse((await add(owner.cookie!, "cardapio.sualoja.com.br")).body);
    useDns({ [`_vitrynow.${domain.host}`]: [domain.verifyValue] });
    expect((await verify(staff, domain.id)).statusCode).toBe(403);
    expect((await remove(staff, domain.id)).statusCode).toBe(403);
    expect((await prisma.storeDomain.findUniqueOrThrow({ where: { id: domain.id } })).status).toBe("PENDING");
  });
});
