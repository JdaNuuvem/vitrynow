// Assistente da primeira entrada: documento (CPF/CNPJ), endereço com CEP e chave PIX. Regras em shared-types/storeProfile.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@meucardapio/db";
import { crc16, formatStoreAddress, formatTaxId, isValidCnpj, isValidCpf, normalizePixKey, pixBrCode, updateStoreProfileSchema } from "@meucardapio/shared-types";
import { login, makeApp, registerStore, resetDb } from "./helpers";

// o CEP sai por um GET próprio (lib/httpJson); aqui ele é trocado para o teste não depender da internet
const getJson = vi.hoisted(() => vi.fn());
vi.mock("../src/lib/httpJson", () => ({ getJson }));

const json = (r: { body: string }) => JSON.parse(r.body);
const ADDRESS = { cep: "24020-005", street: "Rua da Conceição", number: "100", complement: "Loja 2", district: "Centro", city: "Niterói", state: "RJ" };
const PIX = { type: "PHONE", key: "(21) 99876-5432", receiverName: "Ramenkú Lanches", city: "Niterói" };

describe("perfil da loja: regras (shared-types)", () => {
  it("CPF e CNPJ (inclusive o CNPJ com letras da Receita)", () => {
    expect(isValidCpf("529.982.247-25")).toBe(true);
    expect(isValidCpf("529.982.247-24")).toBe(false);
    expect(isValidCpf("111.111.111-11")).toBe(false);
    expect(isValidCnpj("11.222.333/0001-81")).toBe(true);
    expect(isValidCnpj("11.222.333/0001-80")).toBe(false);
    expect(isValidCnpj("12.ABC.345/01DE-35")).toBe(true);
    expect(isValidCnpj("12abc34501de35")).toBe(true);
    expect(formatTaxId("52998224725")).toBe("529.982.247-25");
    expect(formatTaxId("11222333000181")).toBe("11.222.333/0001-81");
    expect(formatTaxId("12ABC34501DE35")).toBe("12.ABC.345/01DE-35");
  });

  it("chave PIX no formato do Banco Central", () => {
    expect(normalizePixKey("PHONE", "(21) 99876-5432")).toBe("+5521998765432");
    expect(normalizePixKey("PHONE", "+55 21 99876-5432")).toBe("+5521998765432");
    expect(normalizePixKey("PHONE", "99876-5432")).toBeNull();
    expect(normalizePixKey("EMAIL", " Loja@Exemplo.com ")).toBe("loja@exemplo.com");
    expect(normalizePixKey("CPF", "529.982.247-25")).toBe("52998224725");
    expect(normalizePixKey("RANDOM", "123E4567-E12B-12D1-A456-426655440000")).toBe("123e4567-e12b-12d1-a456-426655440000");
    expect(normalizePixKey("RANDOM", "123e4567")).toBeNull();
  });

  it("BR Code igual ao exemplo do manual do Banco Central (CRC certo)", () => {
    const code = pixBrCode({ key: "123e4567-e12b-12d1-a456-426655440000", receiverName: "Fulano de Tal", city: "BRASILIA" });
    expect(code).toBe("00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D");
    expect(crc16(code.slice(0, -4))).toBe(code.slice(-4));
  });

  it("BR Code com valor, código do pedido e nome com acento", () => {
    const code = pixBrCode({ key: "+5521998765432", receiverName: "Ramenkú Lanches e Petiscos da Praça", city: "Niterói", amountCents: 4719, txid: "PED-A1B2" });
    expect(code).toContain("010212"); // dinâmico de uso único (valor definido)
    expect(code).toContain("540547.19");
    expect(code).toContain("5925Ramenku Lanches e Petisc"); // sem acento, até 25
    expect(code).toContain("6007Niteroi");
    expect(code).toContain("62110507PEDA1B2"); // txid só com letras e números
    expect(crc16(code.slice(0, -4))).toBe(code.slice(-4));
  });

  it("endereço vira o texto do cardápio", () => {
    const parsed = updateStoreProfileSchema.parse({ address: ADDRESS });
    expect(formatStoreAddress(parsed.address!)).toBe("Rua da Conceição, 100 - Loja 2 - Centro, Niterói/RJ - CEP 24020-005");
  });
});

describe("perfil da loja: rotas", () => {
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

  const setup = async (opts: { pix?: boolean } = {}) => {
    const r = await registerStore(app, { pix: opts.pix ?? false });
    return { cookie: r.cookie!, storeId: json(r.response).store.id as string, credentials: r.credentials };
  };
  const get = (cookie: string) => app.inject({ method: "GET", url: "/api/store/profile", headers: { cookie } });
  const save = (cookie: string, payload: unknown) => app.inject({ method: "POST", url: "/api/store/profile", headers: { cookie }, payload: payload as object });

  it("loja nova: assistente ainda não visto e nada do essencial feito; o lembrete aparece para o dono", async () => {
    const { cookie } = await setup();
    const view = json(await get(cookie));
    expect(view.wizard.seenAt).toBeNull();
    expect(view.wizard.essentialsDone).toBe(false);
    expect(view.wizard.steps).toEqual({ STORE: false, ADDRESS: false, AREA: false, PAYMENT: false, APPEARANCE: false, HOURS: false });
    expect(view.profile).toEqual({ taxId: null, address: null, pix: null, mercadoPagoConnected: false });
    const check = json(await app.inject({ method: "GET", url: "/api/setup-check", headers: { cookie } }));
    expect(check.issues.map((i: { id: string }) => i.id)).toContain("STORE_PROFILE_INCOMPLETE");
  });

  it("salva documento, endereço e chave PIX (normalizados); o endereço vira o texto da loja; o lembrete some", async () => {
    const { cookie, storeId } = await setup();
    const r = await save(cookie, { taxId: "11.222.333/0001-81", address: ADDRESS, pix: PIX });
    expect(r.statusCode).toBe(200);
    const view = json(r);
    expect(view.profile.taxId).toBe("11222333000181");
    expect(view.profile.address).toEqual({ ...ADDRESS, cep: "24020005" });
    expect(view.profile.pix).toEqual({ type: "PHONE", key: "+5521998765432", receiverName: "Ramenku Lanches", city: "Niteroi" });
    expect(view.wizard.essentialsDone).toBe(true);
    const store = await prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: { address: true } });
    expect(store.address).toBe("Rua da Conceição, 100 - Loja 2 - Centro, Niterói/RJ - CEP 24020-005");
    const check = json(await app.inject({ method: "GET", url: "/api/setup-check", headers: { cookie } }));
    expect(check.issues.map((i: { id: string }) => i.id)).not.toContain("STORE_PROFILE_INCOMPLETE");
    // auditoria guarda QUAIS partes mudaram, nunca os valores
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { storeId, action: "store.profile_update" } });
    expect(JSON.stringify(audit.metadata)).not.toContain("11222333000181");
    expect(JSON.stringify(audit.metadata)).not.toContain("99876");
  });

  it("Mercado Pago conectado conta como 'como receber'; pix: null tira a chave", async () => {
    const { cookie } = await setup({ pix: true });
    await save(cookie, { pix: PIX });
    let view = json(await save(cookie, { pix: null }));
    expect(view.profile.pix).toBeNull();
    expect(view.profile.mercadoPagoConnected).toBe(true);
    expect(view.wizard.steps.PAYMENT).toBe(true);
    view = json(await get(cookie));
    expect(view.wizard.steps.PAYMENT).toBe(true);
  });

  it("recusa documento errado, chave PIX errada, UF inexistente e campo estranho", async () => {
    const { cookie } = await setup();
    expect((await save(cookie, { taxId: "123.456.789-00" })).statusCode).toBe(400);
    const badPix = await save(cookie, { pix: { ...PIX, key: "123" } });
    expect(badPix.statusCode).toBe(400);
    expect(JSON.stringify(json(badPix))).toContain("Confira o celular da chave PIX");
    expect((await save(cookie, { address: { ...ADDRESS, state: "XX" } })).statusCode).toBe(400);
    expect((await save(cookie, { taxId: "529.982.247-25", outro: 1 })).statusCode).toBe(400);
    expect((await save(cookie, {})).statusCode).toBe(400);
  });

  it("marcar como visto é idempotente (guarda a primeira vez)", async () => {
    const { cookie } = await setup();
    const first = json(await app.inject({ method: "POST", url: "/api/store/profile/wizard-seen", headers: { cookie } }));
    expect(first.wizard.seenAt).not.toBeNull();
    const again = json(await app.inject({ method: "POST", url: "/api/store/profile/wizard-seen", headers: { cookie } }));
    expect(again.wizard.seenAt).toBe(first.wizard.seenAt);
  });

  it("só o dono vê e altera (documento e chave são dele); a equipe não recebe o lembrete", async () => {
    const { storeId, credentials } = await setup();
    const bcrypt = await import("bcryptjs");
    await prisma.user.create({ data: { storeId, email: "equipe-perfil@teste.com", passwordHash: await bcrypt.hash(credentials.password, 10), role: "STAFF" } });
    const { cookie: staff } = await login(app, "equipe-perfil@teste.com", credentials.password);
    expect((await get(staff!)).statusCode).toBe(403);
    expect((await save(staff!, { taxId: "529.982.247-25" })).statusCode).toBe(403);
    const check = json(await app.inject({ method: "GET", url: "/api/setup-check", headers: { cookie: staff! } }));
    expect(check.issues.map((i: { id: string }) => i.id)).not.toContain("STORE_PROFILE_INCOMPLETE");
  });

  it("CEP: busca no servidor, trata não achado, fora do ar e formato errado", async () => {
    const { cookie } = await setup();
    getJson.mockReset().mockImplementation(async (url: string) => {
      if (url.includes("24020005")) return { status: 200, body: { cep: "24020-005", logradouro: "Rua da Conceição", bairro: "Centro", localidade: "Niterói", uf: "RJ" } };
      if (url.includes("99999999")) return { status: 200, body: { erro: "true" } };
      throw new Error("rede fora");
    });
    const cep = (value: string) => app.inject({ method: "GET", url: `/api/cep/${value}`, headers: { cookie } });

    const found = await cep("24020-005");
    expect(found.statusCode).toBe(200);
    expect(json(found).address).toEqual({ cep: "24020005", street: "Rua da Conceição", district: "Centro", city: "Niterói", state: "RJ" });
    expect(getJson.mock.calls[0][0]).toBe("https://viacep.com.br/ws/24020005/json/");

    const missing = await cep("99999999");
    expect(missing.statusCode).toBe(404);
    expect(json(missing).code).toBe("CEP_NOT_FOUND");
    const down = await cep("01001000");
    expect(down.statusCode).toBe(503);
    expect(json(down).code).toBe("CEP_UNAVAILABLE");
    const bad = await cep("123");
    expect(bad.statusCode).toBe(400);
    expect(json(bad).code).toBe("CEP_INVALID");
    expect(getJson).toHaveBeenCalledTimes(3);
  });
});
