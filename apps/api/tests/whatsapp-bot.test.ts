import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@meucardapio/db";
import { makeApp, registerStore, resetDb } from "./helpers";
import { orderStatusMessage, welcomeMessage, type NotificationContext } from "../src/modules/whatsapp/whatsappMessages";
import { storeMenuUrl } from "../src/lib/storeMenuUrl";
import { evolutionConfig, whatsappInstanceOf, whatsappNumber, webhookTokenMatches } from "../src/modules/whatsapp/evolution";
import type { BotStatus } from "../src/modules/whatsapp/bot";
import { __resetWelcomeSlotsForTests, notifyOrderStatus } from "../src/modules/whatsapp/notifications";
import { addDoNotContact } from "../src/modules/privacy/doNotContact";

// API-41: robô de WhatsApp (Evolution). O fetch para a Evolution é stubado; banco real de teste.

const EVOLUTION_VARS = ["EVOLUTION_API_URL", "EVOLUTION_API_KEY", "EVOLUTION_API_VERSION", "EVOLUTION_WEBHOOK_TOKEN"] as const;

function evolutionEnv(token = "token-webhook-teste-01") {
  process.env.EVOLUTION_API_URL = "https://evolution.exemplo";
  process.env.EVOLUTION_API_KEY = "chave-api-teste-01";
  process.env.EVOLUTION_API_VERSION = "v2";
  if (token) process.env.EVOLUTION_WEBHOOK_TOKEN = token;
  else delete process.env.EVOLUTION_WEBHOOK_TOKEN;
}
function clearEvolutionEnv() {
  for (const key of EVOLUTION_VARS) delete process.env[key];
}

const ctx: NotificationContext = {
  storeName: "Burgueria do Zé",
  orderCode: "0007",
  customerName: "João da Silva",
  dishes: [{ productName: "X-Burger", quantity: 2 }, { productName: "Milk-shake", quantity: 1 }, { productName: "X-Burger", quantity: 1 }],
};

describe("mensagens (funções puras)", () => {
  it("boas-vindas aponta o cardápio da loja, sem texto livre", () => {
    const text = welcomeMessage("Burgueria do Zé", "http://localhost:3000/loja/burgeria");
    expect(text).toContain("Burgueria do Zé");
    expect(text).toBe("Olá! Aqui é da Burgueria do Zé.\n\nEste é o nosso cardápio online:\nhttp://localhost:3000/loja/burgeria\n\nÉ só escolher o que você quer e fazer o pedido por lá.");
  });

  it("aceite prepara entrega e conclusão usam nome (só a 1ª palavra), código e loja", () => {
    expect(orderStatusMessage("CONFIRMADO", ctx)).toBe(
      "Olá, João! Seu pedido 0007 foi aceito pela Burgueria do Zé. Assim que começar o preparo, avisamos você por aqui.",
    );
    expect(orderStatusMessage("EM_PREPARO", ctx)).toBe("Olá, João! O preparo do seu pedido 0007 começou na Burgueria do Zé.");
    expect(orderStatusMessage("SAIU_PARA_ENTREGA", { ...ctx, delivererName: "Carlos Eduardo" })).toBe("Olá, João! Seu pedido 0007 saiu para entrega com Carlos. Até já!");
    expect(orderStatusMessage("SAIU_PARA_ENTREGA", { ...ctx, delivererName: null })).toBe("Olá, João! Seu pedido 0007 saiu para entrega. Até já!");
  });

  it("concluído lista os pratos sem repetir linha e pede a avaliação", () => {
    expect(orderStatusMessage("CONCLUIDO", ctx)).toBe(
      "Olá, João! Seu pedido 0007. Você pediu: 2x X-Burger, Milk-shake, X-Burger. Como foi sua experiência? Sua avaliação ajuda a Burgueria do Zé a melhorar.",
    );
    const long = { ...ctx, dishes: [...ctx.dishes, ...Array.from({ length: 20 }, (_, i) => ({ productName: `Prato ${i}`, quantity: 1 }))], customerName: null };
    expect(orderStatusMessage("CONCLUIDO", long)).toContain("e mais itens");
    expect(orderStatusMessage("CONCLUIDO", { ...ctx, dishes: [] })).toBe("Olá, João! Seu pedido 0007. Como foi sua experiência? Sua avaliação ajuda a Burgueria do Zé a melhorar.");
  });

  it("status sem aviso (pendente, pronto, cancelado) não gera mensagem", () => {
    for (const status of ["PENDENTE", "PRONTO", "CANCELADO"] as const) expect(orderStatusMessage(status, ctx)).toBeNull();
  });
});

describe("helpers puros", () => {
  it("storeMenuUrl usa a origem da plataforma (sem barra dupla) — domínio próprio não entra na URL nesta v1", () => {
    const previous = process.env.WEB_ORIGIN;
    try {
      process.env.WEB_ORIGIN = "https://app.vitrynow.com.br/";
      expect(storeMenuUrl({ slug: "burgeria" })).toBe("https://app.vitrynow.com.br/loja/burgeria");
      delete process.env.WEB_ORIGIN;
      expect(storeMenuUrl({ slug: "burgeria" })).toBe("http://localhost:3000/loja/burgeria");
    } finally {
      if (previous === undefined) delete process.env.WEB_ORIGIN;
      else process.env.WEB_ORIGIN = previous;
    }
  });

  it("whatsappNumber normaliza para DDI+DDD+número (o telefone gravado pode ou não ter o 55)", () => {
    expect(whatsappNumber("21999998888")).toBe("5521999998888"); // 11 dígitos, sem 55
    expect(whatsappNumber("11 98888-7777")).toBe("5511988887777"); // 10 dígitos com espaços
    expect(whatsappNumber("5521999998888")).toBe("5521999998888"); // já com 55
    expect(whatsappNumber("5511988887777@s.whatsapp.net")).toBe("5511988887777"); // sai direto do JID do webhook
    expect(whatsappNumber("1234")).toBeNull();
    expect(whatsappNumber("")).toBeNull();
    expect(whatsappNumber(null)).toBeNull();
    expect(whatsappNumber("219")).toBeNull();
  });

  it("a instância do Evolution é o slug da loja", () => {
    expect(whatsappInstanceOf("burgeria-do-ze")).toBe("burgeria-do-ze");
  });

  it("o token do webhook compara em tempo constante e exige token configurado", () => {
    expect(webhookTokenMatches("abc", "abc")).toBe(true);
    expect(webhookTokenMatches("abc", "abd")).toBe(false);
    expect(webhookTokenMatches(undefined, "abc")).toBe(false);
    expect(webhookTokenMatches("abc", "")).toBe(false); // sem token configurado nada passa
  });

  it("sem URL+chave a configuração não existe (modo fake)", () => {
    clearEvolutionEnv();
    expect(evolutionConfig()).toBeNull();
    evolutionEnv();
    expect(evolutionConfig()?.version).toBe("v2");
    process.env.EVOLUTION_API_VERSION = "v1";
    expect(evolutionConfig()?.version).toBe("v1");
  });
});

describe("robô de WhatsApp (webhook + notificações)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    await resetDb(); // estado limpo por teste: um teste que falha no meio não contamina o próximo
    evolutionEnv();
    process.env.PRIVACY_HASH_SALT = "sal-de-teste-0123456789"; // DNC falha fechado sem sal
    fetchMock = vi.fn(async () => new Response(JSON.stringify({ key: { id: "msg-ok" } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    __resetWelcomeSlotsForTests();
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    fetchMock.mockClear();
    __resetWelcomeSlotsForTests();
    clearEvolutionEnv();
    delete process.env.PRIVACY_HASH_SALT;
    await prisma.$disconnect();
  });

  async function proStoreWithWhatsapp() {
    const app = makeApp();
    await app.ready();
    const { response, cookie } = await registerStore(app, { storeName: "Burgueria do Zé", slug: "burgeria-do-ze", pix: false });
    const storeId = (JSON.parse(response.body) as { store?: { id?: string } }).store?.id;
    if (!cookie || !storeId) throw new Error(`cadastro de teste falhou: ${response.statusCode} ${response.body.slice(0, 300)}`);
    await prisma.store.update({ where: { id: storeId }, data: { whatsapp: "5521999999999" } });
    return { app, cookie, storeId, slug: "burgeria-do-ze" };
  }

  const upsert = (overrides: Record<string, unknown> = {}) => ({
    event: "messages.upsert",
    data: { instance: "x", key: { remoteJid: "5521988887777@s.whatsapp.net" }, ...overrides },
  });

  it("sem a Evolution configurada o webhook não faz nada (204, sem rede)", async () => {
    const { app } = await proStoreWithWhatsapp();
    clearEvolutionEnv();
    const response = await app.inject({ method: "POST", url: "/api/whatsapp/webhook", payload: upsert({ instance: "qualquer" }) });
    expect(response.statusCode).toBe(204);
    expect(fetchMock).not.toHaveBeenCalled();
    await app.close();
    await resetDb();
  });

  it("token divergente ⇒ 401 (corpo nunca é processado)", async () => {
    const { app } = await proStoreWithWhatsapp();
    const response = await app.inject({ method: "POST", url: "/api/whatsapp/webhook", headers: { "x-evolution-token": "errado" }, payload: upsert() });
    expect(response.statusCode).toBe(401);
    expect(JSON.parse(response.body)).toMatchObject({ code: "WEBHOOK_TOKEN_INVALID" });
    expect(fetchMock).not.toHaveBeenCalled();
    await app.close();
    await resetDb();
  });

  it("evento que não é mensagem, fromMe e instância desconhecida ⇒ 204 sem enviar nada", async () => {
    const { app, slug } = await proStoreWithWhatsapp();
    const token = { "x-evolution-token": "token-webhook-teste-01" };
    expect((await app.inject({ method: "POST", url: "/api/whatsapp/webhook", headers: token, payload: { event: "connection.update", data: {} } })).statusCode).toBe(204);
    expect((await app.inject({ method: "POST", url: "/api/whatsapp/webhook", headers: token, payload: upsert({ key: { remoteJid: "5521988887777@s.whatsapp.net", fromMe: true } }) })).statusCode).toBe(204);
    expect((await app.inject({ method: "POST", url: "/api/whatsapp/webhook", headers: token, payload: upsert({ instance: "nao-existe" }) })).statusCode).toBe(204);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(0));
    await app.close();
    await resetDb();
  });

  it("a 1ª mensagem do cliente responde com o cardápio; a 2ª (mesma janela) não reenvia", async () => {
    const { app, slug } = await proStoreWithWhatsapp();
    const token = { "x-evolution-token": "token-webhook-teste-01" };
    expect((await app.inject({ method: "POST", url: "/api/whatsapp/webhook", headers: token, payload: upsert({ instance: slug }) })).statusCode).toBe(204);

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://evolution.exemplo/evolution/v2/message/sendText/${slug}/5521988887777`);
    expect(init?.headers).toMatchObject({ apikey: "chave-api-teste-01", "content-type": "application/json" });
    const sent = JSON.parse(String(init?.body)) as { text: { text: string } };
    expect(sent.text.text).toBe(`Olá! Aqui é da Burgueria do Zé.\n\nEste é o nosso cardápio online:\nhttp://localhost:3000/loja/${slug}\n\nÉ só escolher o que você quer e fazer o pedido por lá.`);

    expect((await app.inject({ method: "POST", url: "/api/whatsapp/webhook", headers: token, payload: upsert({ instance: slug }) })).statusCode).toBe(204);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await app.close();
    await resetDb();
  });

  it("pedido CONFIRMADO avisa o cliente (telefone sem 55 vira 55…); outros status seguem a mesma regra", async () => {
    const { app, storeId } = await proStoreWithWhatsapp();
    await prisma.order.create({
      data: { storeId, code: "T9001", type: "DELIVERY", status: "CONFIRMADO", customerName: "João", customerPhone: "21999998888" },
    });
    const orderId = (await prisma.order.findFirstOrThrow()).id;

    await notifyOrderStatus({ storeId, orderId, status: "CONFIRMADO" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain("/5521999998888");
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).text.text).toContain("Seu pedido T9001 foi aceito");

    fetchMock.mockClear();
    await notifyOrderStatus({ storeId, orderId, status: "PENDENTE" });
    expect(fetchMock).not.toHaveBeenCalled();
    await app.close();
    await resetDb();
  });

  it("aviso só sai para loja PRO com o recurso, telefone válido e cliente fora da lista de opt-out", async () => {
    // BASICO: sem whatsapp_auto ⇒ nada envia
    {
      const app = makeApp();
      await app.ready();
      await registerStore(app, { plan: "BASICO", pix: false });
      const storeId = (await prisma.store.findFirstOrThrow()).id;
      await prisma.store.update({ where: { id: storeId }, data: { whatsapp: "5521999999999" } });
      await prisma.order.create({ data: { storeId, code: "T9002", type: "DELIVERY", status: "CONFIRMADO", customerName: "Ana", customerPhone: "21999997777" } });
      const orderId = (await prisma.order.findFirstOrThrow()).id;
      await notifyOrderStatus({ storeId, orderId, status: "CONFIRMADO" });
      expect(fetchMock).not.toHaveBeenCalled();
      await app.close();
      await resetDb();
    }
    // sem telefone / sem número válido / anonimizado / opt-out ⇒ nada envia
    {
      const { app, storeId } = await proStoreWithWhatsapp();
      await prisma.order.createMany({
        data: [
          { storeId, code: "T9003", type: "BALCAO", status: "CONFIRMADO", customerName: "Sem Telefone" },
          { storeId, code: "T9004", type: "DELIVERY", status: "CONFIRMADO", customerName: "Telefone Ruim", customerPhone: "123" },
          { storeId, code: "T9005", type: "DELIVERY", status: "CONFIRMADO", customerName: "Anonimizado", customerPhone: "21999996666", anonymizedAt: new Date() },
          { storeId, code: "T9006", type: "DELIVERY", status: "CONFIRMADO", customerName: "Opt-out", customerPhone: "21999995555" },
        ],
      });
      await addDoNotContact(prisma, storeId, ["21999995555"], "ANONYMIZED");
      for (const code of ["T9003", "T9004", "T9005", "T9006"]) {
        const order = await prisma.order.findUniqueOrThrow({ where: { storeId_code: { storeId, code } } });
        await notifyOrderStatus({ storeId, orderId: order.id, status: "CONFIRMADO" });
      }
      expect(fetchMock).not.toHaveBeenCalled();
      await app.close();
      await resetDb();
    }
    // evolução desligada (modo fake): não cai em rede
    {
      const { app, storeId } = await proStoreWithWhatsapp();
      await prisma.order.create({ data: { storeId, code: "T9007", type: "DELIVERY", status: "CONFIRMADO", customerName: "Fake", customerPhone: "21999994444" } });
      const orderId = (await prisma.order.findFirstOrThrow()).id;
      clearEvolutionEnv();
      await notifyOrderStatus({ storeId, orderId, status: "CONFIRMADO" });
      expect(fetchMock).not.toHaveBeenCalled();
      await app.close();
      await resetDb();
    }
  });

  it("avançar o pedido pelo painel dispara o aviso (hook fire-and-forget)", async () => {
    const { app, cookie, storeId } = await proStoreWithWhatsapp();
    await prisma.order.create({ data: { storeId, code: "T9008", type: "DELIVERY", status: "PENDENTE", customerName: "Maria", customerPhone: "21999993333" } });
    const orderId = (await prisma.order.findFirstOrThrow()).id;

    const response = await app.inject({ method: "POST", url: `/api/orders/${orderId}/transition`, headers: { cookie: cookie! }, payload: { to: "CONFIRMADO" } });
    expect(response.statusCode).toBe(200);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0][0]).toContain("/5521999993333");
    await app.close();
    await resetDb();
  });

  it("falha da Evolution não derruba o pedido (resposta do painel segue 200 e a falha só vai para o log)", async () => {
    fetchMock.mockImplementation(async () => new Response("boom", { status: 502 }));
    const { app, cookie, storeId } = await proStoreWithWhatsapp();
    await prisma.order.create({ data: { storeId, code: "T9009", type: "DELIVERY", status: "PENDENTE", customerName: "Pedro", customerPhone: "21999992222" } });
    const orderId = (await prisma.order.findFirstOrThrow()).id;

    const response = await app.inject({ method: "POST", url: `/api/orders/${orderId}/transition`, headers: { cookie: cookie! }, payload: { to: "CONFIRMADO" } });
    expect(response.statusCode).toBe(200);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await app.close();
    await resetDb();
  });

  it("GET /api/store/whatsapp/bot devolve o retrato de pareamento (PRO + servidor configurado)", async () => {
    const { app, cookie } = await proStoreWithWhatsapp();
    process.env.PUBLIC_API_URL = "https://api.vitrynow.com.br";
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ state: "open" }), { status: 200 }));
    const response = await app.inject({ method: "GET", url: "/api/store/whatsapp/bot", headers: { cookie } });
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toMatchObject({
      feature: { available: true },
      serverConfigured: true,
      provisionable: true,
      instanceName: "burgeria-do-ze",
      pairing: { url: "https://api.vitrynow.com.br/api/whatsapp/webhook", headerName: "x-evolution-token", token: "token-webhook-teste-01" },
      connection: { state: "open", number: "5521999999999" },
    });
    delete process.env.PUBLIC_API_URL;
    await app.close();
    await resetDb();
  });

  it("GET /api/store/whatsapp/bot sinaliza recurso fora do plano (BASICO) e sem número de loja", async () => {
    const app = makeApp();
    await app.ready();
    const { response, cookie } = await registerStore(app, { plan: "BASICO", pix: false });
    const storeId = (JSON.parse(response.body) as { store?: { id?: string } }).store?.id;
    if (!cookie || !storeId) throw new Error(`cadastro de teste falhou: ${response.statusCode} ${response.body.slice(0, 300)}`);
    const result = await app.inject({ method: "GET", url: "/api/store/whatsapp/bot", headers: { cookie } });
    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body) as BotStatus;
    expect(body.feature.available).toBe(false);
    expect(body.serverConfigured).toBe(true);
    expect(body.connection.number).toBeNull();
    await app.close();
    await resetDb();
  });

  it("POST /api/store/whatsapp/bot/test sem número válido ⇒ 400 (não cai em rede)", async () => {
    const { app, cookie } = await proStoreWithWhatsapp();
    expect((await app.inject({ method: "POST", url: "/api/store/whatsapp/bot/test", headers: { cookie }, payload: { to: "123" } })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: "/api/store/whatsapp/bot/test", headers: { cookie }, payload: {} })).statusCode).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
    await app.close();
    await resetDb();
  });

  it("POST /api/store/whatsapp/bot/test envia a mensagem de teste pela instância da loja (dono + PRO)", async () => {
    const { app, cookie } = await proStoreWithWhatsapp();
    const response = await app.inject({ method: "POST", url: "/api/store/whatsapp/bot/test", headers: { cookie }, payload: { to: "5521988887777" } });
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual({ sent: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://evolution.exemplo/evolution/v2/message/sendText/burgeria-do-ze/5521988887777");
    const sent = JSON.parse(String(init?.body)) as { text: { text: string } };
    expect(sent.text.text).toBe("Olá! Este é um teste do robô de WhatsApp da Burgueria do Zé. Se você recebeu esta mensagem, o robô está funcionando.");
    await app.close();
    await resetDb();
  });

  it("POST /api/store/whatsapp/bot/test com a Evolution desligada ⇒ 503 (sem cair em rede)", async () => {
    const { app, cookie } = await proStoreWithWhatsapp();
    clearEvolutionEnv();
    const response = await app.inject({ method: "POST", url: "/api/store/whatsapp/bot/test", headers: { cookie }, payload: { to: "5521988887777" } });
    expect(response.statusCode).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
    await app.close();
    await resetDb();
  });

  it("POST /api/store/whatsapp/bot/test em loja BASICO ⇒ 402 FEATURE_LOCKED (recurso PRO)", async () => {
    const app = makeApp();
    await app.ready();
    const { response, cookie } = await registerStore(app, { plan: "BASICO", pix: false });
    const storeId = (JSON.parse(response.body) as { store?: { id?: string } }).store?.id;
    if (!cookie || !storeId) throw new Error(`cadastro de teste falhou: ${response.statusCode} ${response.body.slice(0, 300)}`);
    const result = await app.inject({ method: "POST", url: "/api/store/whatsapp/bot/test", headers: { cookie }, payload: { to: "5521988887777" } });
    expect(result.statusCode).toBe(402);
    expect(JSON.parse(result.body)).toMatchObject({ code: "FEATURE_LOCKED", feature: "whatsapp_auto" });
    expect(fetchMock).not.toHaveBeenCalled();
    await app.close();
    await resetDb();
  });

  it("POST /bot/connect cria a instância pelo slug e devolve o QR Code (dono + PRO)", async () => {
    const { app, cookie } = await proStoreWithWhatsapp();
    const CONNECT = "https://evolution.exemplo/evolution/v2/instance/connect/burgeria-do-ze";
    const CREATE = "https://evolution.exemplo/evolution/v2/instance/create/burgeria-do-ze";
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/connect/")) {
        const first = String(url) === CONNECT && fetchMock.mock.calls.filter(([u]) => String(u).includes("/connect/")).length === 1;
        // 1ª leitura (verifica se já está aberta): não aberta ⇒ força a criação. 2ª leitura: devolve o QR.
        return first
          ? new Response(JSON.stringify({ statusCode: "close", state: "close" }), { status: 200 })
          : new Response(JSON.stringify({ statusCode: "qrcode", qrcode: "base64qr", pairingCode: "" }), { status: 200 });
      }
      return new Response(JSON.stringify({ instanceName: "burgeria-do-ze", statusCode: "SUCCESS" }), { status: 200 });
    });
    const response = await app.inject({ method: "POST", url: "/api/store/whatsapp/bot/connect", headers: { cookie } });
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toMatchObject({ instanceName: "burgeria-do-ze", qrcode: "base64qr", status: "qrcode" });
    const calls = fetchMock.mock.calls.map(([url, init]) => [String(url), init as RequestInit | undefined]) as [string, RequestInit?][];
    expect(calls.map(([url]) => url)).toEqual([CONNECT, CREATE, CONNECT]);
    expect(calls[1][1]?.method).toBe("POST"); // só o create é POST
    for (const [, init] of calls) expect(init?.headers).toMatchObject({ apikey: "chave-api-teste-01" });
    await app.close();
    await resetDb();
  });

  it("POST /bot/connect com a Evolution desligada ⇒ 503 (sem cair em rede)", async () => {
    const { app, cookie } = await proStoreWithWhatsapp();
    clearEvolutionEnv();
    const response = await app.inject({ method: "POST", url: "/api/store/whatsapp/bot/connect", headers: { cookie } });
    expect(response.statusCode).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
    await app.close();
    await resetDb();
  });

  it("POST /bot/connect sem QR na instância ⇒ 502 (falha da Evolution não derruba o painel)", async () => {
    const { app, cookie } = await proStoreWithWhatsapp();
    fetchMock.mockImplementation(async () => new Response("indisponível", { status: 500 }));
    const response = await app.inject({ method: "POST", url: "/api/store/whatsapp/bot/connect", headers: { cookie } });
    expect(response.statusCode).toBe(502);
    expect(fetchMock).toHaveBeenCalled();
    await app.close();
    await resetDb();
  });

  it("POST /bot/connect em loja BASICO ⇒ 402 FEATURE_LOCKED (recurso PRO)", async () => {
    const app = makeApp();
    await app.ready();
    const { response, cookie } = await registerStore(app, { plan: "BASICO", pix: false });
    const storeId = (JSON.parse(response.body) as { store?: { id?: string } }).store?.id;
    if (!cookie || !storeId) throw new Error(`cadastro de teste falhou: ${response.statusCode} ${response.body.slice(0, 300)}`);
    const result = await app.inject({ method: "POST", url: "/api/store/whatsapp/bot/connect", headers: { cookie } });
    expect(result.statusCode).toBe(402);
    expect(JSON.parse(result.body)).toMatchObject({ code: "FEATURE_LOCKED", feature: "whatsapp_auto" });
    expect(fetchMock).not.toHaveBeenCalled();
    await app.close();
    await resetDb();
  });
});
