import { createHash, randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { makeApp, registerStore, resetDb } from "./helpers";

// Login do programa da impressora pelo navegador: o dono autoriza no painel e o programa troca o código pela chave (PKCE).

const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};

describe("login do programa da impressora (navegador + PKCE)", () => {
  let app: ReturnType<typeof makeApp>;
  beforeEach(async () => {
    app = makeApp();
    await app.ready();
  });
  afterEach(async () => {
    await app.close();
    await resetDb();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  const post = (url: string, payload: unknown, cookie?: string) =>
    app.inject({ method: "POST", url, headers: cookie ? { cookie } : {}, payload: payload as never });
  const authorize = (cookie: string | undefined, challenge: string, extra: Record<string, unknown> = {}) =>
    post("/api/device-tokens/link", { challenge, label: "PC-BALCAO", ...extra }, cookie);
  const exchange = (code: string, verifier: string) => post("/api/printer-link/exchange", { code, verifier });
  const json = (r: { body: string }) => JSON.parse(r.body);
  const pending = (token: string) => app.inject({ method: "GET", url: "/api/device/orders/pending", headers: { authorization: `Bearer ${token}` } });

  it("autorizar não cria chave; a troca cria, com o nome do computador, e ela funciona", async () => {
    const { cookie } = await registerStore(app);
    const { verifier, challenge } = pkce();
    const ok = await authorize(cookie!, challenge);
    expect(ok.statusCode).toBe(200);
    expect(ok.headers["cache-control"]).toBe("no-store");
    expect(Object.keys(json(ok)).sort()).toEqual(["code", "expiresAt"]);
    expect(await prisma.deviceToken.count()).toBe(0);

    const { code } = json(ok);
    const row = await prisma.printerLinkCode.findFirstOrThrow();
    expect(JSON.stringify(row)).not.toContain(code); // só o hash no banco

    const done = await exchange(code, verifier);
    expect(done.statusCode).toBe(200);
    expect(Object.keys(json(done)).sort()).toEqual(["storeName", "token"]);
    expect((await pending(json(done).token)).statusCode).toBe(200);
    expect(await prisma.deviceToken.findMany({ select: { label: true, revokedAt: true } })).toEqual([{ label: "PC-BALCAO", revokedAt: null }]);
  });

  it("uso único: a segunda troca é recusada, também quando as duas chegam juntas", async () => {
    const { cookie } = await registerStore(app);
    const { verifier, challenge } = pkce();
    const { code } = json(await authorize(cookie!, challenge));
    const answers = await Promise.all([exchange(code, verifier), exchange(code, verifier), exchange(code, verifier)]);
    expect(answers.map((r) => r.statusCode).sort()).toEqual([200, 400, 400]);
    expect(json(await exchange(code, verifier)).code).toBe("PRINTER_LINK_INVALID");
    expect(await prisma.deviceToken.count()).toBe(1);
  });

  it("quem pega o código sem o segredo do computador não leva a chave, e o código fica queimado", async () => {
    const { cookie } = await registerStore(app);
    const { verifier, challenge } = pkce();
    const { code } = json(await authorize(cookie!, challenge));
    expect((await exchange(code, pkce().verifier)).statusCode).toBe(400);
    expect((await exchange(code, verifier)).statusCode).toBe(400);
    expect(await prisma.deviceToken.count()).toBe(0);
  });

  it("código vencido ou inventado: recusado", async () => {
    const { cookie } = await registerStore(app);
    const { verifier, challenge } = pkce();
    const { code } = json(await authorize(cookie!, challenge));
    await prisma.printerLinkCode.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(json(await exchange(code, verifier)).code).toBe("PRINTER_LINK_INVALID");
    expect((await exchange("codigo-que-nunca-existiu-aqui", verifier)).statusCode).toBe(400);
    expect((await exchange("", "")).statusCode).toBe(400);
  });

  it("só o dono autoriza: sem sessão 401, funcionário 403, desafio malformado 400", async () => {
    const { cookie } = await registerStore(app);
    const { challenge } = pkce();
    expect((await authorize(undefined, challenge)).statusCode).toBe(401);
    expect((await authorize(cookie!, "curto")).statusCode).toBe(400);
    await prisma.user.updateMany({ data: { role: "STAFF" } });
    expect((await authorize(cookie!, challenge)).statusCode).toBe(403);
    expect(await prisma.printerLinkCode.count()).toBe(0);
  });

  it("plano de 1 impressora: recusa a 2ª, mas aceita substituir (a antiga para de valer)", async () => {
    const { cookie } = await registerStore(app, { plan: "RESTRITO" });
    const first = json(await post("/api/device-tokens", { label: "PC antigo" }, cookie!)).token;
    const { verifier, challenge } = pkce();
    const full = await authorize(cookie!, challenge);
    expect(full.statusCode).toBe(402);
    expect(json(full).code).toBe("LIMIT_REACHED");

    const { code } = json(await authorize(cookie!, challenge, { replaceTokenId: first.id }));
    expect((await pending(first.token)).statusCode).toBe(200); // só autorizar ainda não derruba a antiga
    const done = await exchange(code, verifier);
    expect(done.statusCode).toBe(200);
    expect((await pending(first.token)).statusCode).toBe(401);
    expect((await pending(json(done).token)).statusCode).toBe(200);
    expect(await prisma.deviceToken.count({ where: { revokedAt: null } })).toBe(1);
  });

  it("o limite vale na troca: duas autorizações em aberto não viram duas chaves", async () => {
    const { cookie } = await registerStore(app, { plan: "RESTRITO" });
    const a = pkce();
    const b = pkce();
    const codeA = json(await authorize(cookie!, a.challenge)).code;
    const codeB = json(await authorize(cookie!, b.challenge)).code;
    const answers = await Promise.all([exchange(codeA, a.verifier), exchange(codeB, b.verifier)]);
    expect(answers.map((r) => r.statusCode).sort()).toEqual([200, 402]);
    expect(await prisma.deviceToken.count({ where: { revokedAt: null } })).toBe(1);
  });

  it("não substitui chave de outra loja", async () => {
    const a = await registerStore(app);
    const b = await registerStore(app);
    const other = json(await post("/api/device-tokens", { label: "da outra loja" }, b.cookie!)).token;
    expect((await authorize(a.cookie!, pkce().challenge, { replaceTokenId: other.id })).statusCode).toBe(404);
    expect((await pending(other.token)).statusCode).toBe(200);
  });
});
