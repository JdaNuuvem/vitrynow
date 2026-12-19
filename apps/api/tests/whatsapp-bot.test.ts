import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@meucardapio/db";
import { makeApp, registerStore, resetDb } from "./helpers";
import { renderTemplate, TEMPLATES, templateProblem } from "../src/modules/whatsapp/whatsappTemplates";
import { storeMenuUrl } from "../src/lib/storeMenuUrl";
import { evolutionConfig, numberFromJid, whatsappInstanceOf, whatsappNumber, webhookTokenMatches } from "../src/modules/whatsapp/evolution";
import type { BotStatus } from "../src/modules/whatsapp/bot";
import { handleCustomerMessage, handleStoreMessage, notifyOrderCanceled, notifyOrderStatus, robotCovers } from "../src/modules/whatsapp/notifications";
import { __waitOutboxForTests, OUTBOX_MAX_ATTEMPTS, ORDER_STATUS_STALE_MS, processOutbox, WELCOME_STALE_MS } from "../src/modules/whatsapp/outbox";
import { addDoNotContact } from "../src/modules/privacy/doNotContact";
import { resetLimits } from "../src/lib/slidingLimit";
import { STORE_WEBHOOK_MAX } from "../src/modules/whatsapp/whatsapp.module";

// API-41: robô de WhatsApp (Evolution). O fetch para a Evolution é stubado; banco real de teste.

// Envio e gravação do robô acontecem fora da requisição: com a máquina carregada (suíte inteira) 1 s, o padrão do vi.waitFor, não basta.
const ESPERA = { timeout: 10_000, interval: 100 };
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

describe("escopo do robô (decisão de 16/12/2026)", () => {
  it("só pedido de entrega ou retirada feito pelo cliente no cardápio; nunca mesa, painel ou iFood", () => {
    expect(robotCovers({ source: "CLIENTE", type: "DELIVERY" })).toBe(true);
    expect(robotCovers({ source: "CLIENTE", type: "BALCAO" })).toBe(true);
    for (const type of ["DELIVERY", "BALCAO", "MESA"]) {
      expect(robotCovers({ source: "PAINEL", type })).toBe(false);
      expect(robotCovers({ source: "IFOOD", type })).toBe(false);
    }
    expect(robotCovers({ source: "QR_MESA", type: "MESA" })).toBe(false);
    expect(robotCovers({ source: "CLIENTE", type: "MESA" })).toBe(false);
  });
});

describe("modelos de mensagem (funções puras)", () => {
  it("as variáveis viram os dados do pedido", () => {
    expect(renderTemplate(TEMPLATES.RECEIVED.defaultText, { nome: "João", pedido: "#0007", link_pedido: "https://app.exemplo/loja/burgeria/pedido/p1#k" })).toBe(
      "Olá, João! Recebemos seu pedido #0007 📝\n\nAvisamos por aqui assim que a loja confirmar.\n\nAcompanhe: https://app.exemplo/loja/burgeria/pedido/p1#k",
    );
  });

  it("sem link a linha \"Acompanhe:\" sai inteira; sem nome, \"Olá, {nome}!\" vira \"Olá!\"", () => {
    expect(renderTemplate(TEMPLATES.RECEIVED.defaultText, { pedido: "#0007" })).toBe("Olá! Recebemos seu pedido #0007 📝\n\nAvisamos por aqui assim que a loja confirmar.");
  });

  it("ausência: com previsão diz quando volta; sem previsão a frase termina limpa (sem espaço sobrando)", () => {
    const link = "https://app.exemplo/burgeria";
    expect(renderTemplate(TEMPLATES.ABSENCE.defaultText, { quando_abre: "Abrimos amanhã às 18:00.", link_cardapio: link })).toBe(
      `Olá! No momento estamos fechados. Abrimos amanhã às 18:00.\n\nSe quiser, já pode olhar o cardápio:\n👉 ${link}`,
    );
    expect(renderTemplate(TEMPLATES.ABSENCE.defaultText, { quando_abre: "", link_cardapio: link })).toBe(`Olá! No momento estamos fechados.\n\nSe quiser, já pode olhar o cardápio:\n👉 ${link}`);
  });

  it("variável que não existe fica como está e a validação recusa com a lista do que vale", () => {
    expect(renderTemplate("Pedido {numero}", { pedido: "#0007" })).toBe("Pedido {numero}");
    expect(templateProblem("CONFIRMED", "Pedido {numero}")).toBe("A variável {numero} não existe nesta mensagem. Use: {nome}, {loja}, {pedido}, {link_pedido}, {link_cardapio}.");
    expect(templateProblem("CONFIRMED", "   ")).toBe("Escreva a mensagem ou use Restaurar padrão.");
    expect(templateProblem("CONFIRMED", "Oba, {nome}! Pedido {pedido} aceito.")).toBeNull();
  });
});

describe("helpers puros", () => {
  it("storeMenuUrl usa a origem da plataforma (sem barra dupla) — domínio próprio não entra na URL nesta v1", () => {
    const previous = process.env.WEB_ORIGIN;
    try {
      process.env.WEB_ORIGIN = "https://app.vitrynow.com.br/";
      expect(storeMenuUrl({ slug: "burgeria" })).toBe("https://app.vitrynow.com.br/burgeria");
      delete process.env.WEB_ORIGIN;
      expect(storeMenuUrl({ slug: "burgeria" })).toBe("http://localhost:3000/burgeria");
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

  it("whatsappNumber: DDD 55 (RS) é aceito, e o celular sem o 9 da frente vira o mesmo número do pedido; fixo fica como está", () => {
    expect(whatsappNumber("(55) 99999-8888")).toBe("5555999998888");
    expect(whatsappNumber("5555999998888")).toBe("5555999998888");
    expect(whatsappNumber("553188887777")).toBe("5531988887777");
    expect(whatsappNumber("3188887777")).toBe(whatsappNumber("31988887777"));
    expect(whatsappNumber("(21) 3540-2100")).toBe("552135402100");
  });

  it("numberFromJid: o JID já traz o DDI; número de fora do Brasil nunca ganha 55 (seria outra pessoa)", () => {
    expect(numberFromJid("5521988887777@s.whatsapp.net")).toBe("5521988887777");
    expect(numberFromJid("553188887777:12@s.whatsapp.net")).toBe("5531988887777");
    expect(numberFromJid("15551234567@s.whatsapp.net")).toBe("15551234567");
    expect(numberFromJid("0@s.whatsapp.net")).toBeNull();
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
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await __waitOutboxForTests(); // a fila não pode seguir enviando para o próximo teste
    fetchMock.mockClear();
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
    // Modo teste desligado: estes testes cobrem o robô "valendo" (o modo teste tem os seus abaixo).
    await prisma.store.update({ where: { id: storeId }, data: { whatsapp: "5521999999999", whatsappBotTestMode: false } });
    return { app, cookie, storeId, slug: "burgeria-do-ze" };
  }

  // Formato da Evolution v2: o nome da instância vem na RAIZ do evento; os dados da mensagem em data.
  const upsert = (overrides: Record<string, unknown> = {}, instance = "x") => ({
    event: "messages.upsert",
    instance,
    data: { key: { remoteJid: "5521988887777@s.whatsapp.net" }, ...overrides },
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
    expect((await app.inject({ method: "POST", url: "/api/whatsapp/webhook", headers: token, payload: upsert({}, "nao-existe") })).statusCode).toBe(204);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(0), ESPERA);
    await app.close();
    await resetDb();
  });

  it("limite do webhook é POR LOJA: a loja que estoura leva 429 e a outra segue; o IP da Evolution não conta", async () => {
    resetLimits();
    const { app, slug } = await proStoreWithWhatsapp();
    const token = { "x-evolution-token": "token-webhook-teste-01" };
    await registerStore(app, { storeName: "Outra", slug: "outra-loja", pix: false });
    await prisma.store.update({ where: { slug: "outra-loja" }, data: { whatsapp: "5521977776666" } });
    // número inválido: conta no limite da loja e para ali (sem resposta do robô rodando por trás do teste)
    const send = (store: string) =>
      app.inject({ method: "POST", url: "/api/whatsapp/webhook", headers: token, payload: upsert({ key: { remoteJid: "12@s.whatsapp.net" } }, store) });
    for (let i = 0; i < STORE_WEBHOOK_MAX; i++) expect((await send(slug)).statusCode).toBe(204); // mais que os 60/min por IP de antes
    const over = await send(slug);
    expect(over.statusCode).toBe(429);
    expect(JSON.parse(over.body)).toMatchObject({ code: "RATE_LIMITED" });
    expect((await send("outra-loja")).statusCode).toBe(204);
    resetLimits();
    await app.close();
    await resetDb();
  });

  it("token errado continua no limite baixo por IP (60/min) e não gasta o da Evolution", async () => {
    const { app, slug } = await proStoreWithWhatsapp();
    const send = (headers: Record<string, string>) => app.inject({ method: "POST", url: "/api/whatsapp/webhook", headers, payload: upsert({}, slug) });
    const bad = { "x-evolution-token": "errado" };
    for (let i = 0; i < 60; i++) expect((await send(bad)).statusCode).toBe(401);
    expect((await send(bad)).statusCode).toBe(429);
    expect((await app.inject({ method: "POST", url: "/api/whatsapp/webhook", headers: { "x-evolution-token": "token-webhook-teste-01" }, payload: { event: "connection.update", data: {} } })).statusCode).toBe(204);
    await app.close();
    await resetDb();
  });

  it("a 1ª mensagem do cliente responde com o cardápio; a 2ª (mesma janela) não reenvia", async () => {
    const { app, slug } = await proStoreWithWhatsapp();
    const token = { "x-evolution-token": "token-webhook-teste-01" };
    expect((await app.inject({ method: "POST", url: "/api/whatsapp/webhook", headers: token, payload: upsert({}, slug) })).statusCode).toBe(204);

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1), ESPERA);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://evolution.exemplo/message/sendText/${slug}`);
    expect(init?.headers).toMatchObject({ apikey: "chave-api-teste-01", "content-type": "application/json" });
    const sent = JSON.parse(String(init?.body)) as { number: string; text: string };
    expect(sent.number).toBe("5521988887777");
    expect(sent.text).toBe(`Olá! Seja bem-vindo(a) à Burgueria do Zé 👋\n\nVeja nosso cardápio e faça seu pedido por aqui:\n👉 http://localhost:3000/${slug}`);

    expect((await app.inject({ method: "POST", url: "/api/whatsapp/webhook", headers: token, payload: upsert({}, slug) })).statusCode).toBe(204);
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

    await __waitOutboxForTests();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const confirmed = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as { number: string; text: string };
    expect(confirmed.number).toBe("5521999998888");
    expect(confirmed.text).toContain("Olá, João! Seu pedido #T9001 foi confirmado ✅");

    fetchMock.mockClear();
    await notifyOrderStatus({ storeId, orderId, status: "CANCELADO" }); // cancelado tem aviso próprio (notifyOrderCanceled)
    await __waitOutboxForTests();
    expect(fetchMock).not.toHaveBeenCalled();
    await app.close();
    await resetDb();
  });

  it("aviso só sai para loja PRO com o recurso, telefone válido e cliente fora da lista de opt-out", async () => {
    // BASICO: sem whatsapp_auto ⇒ nada envia
    {
      const app = makeApp();
      await app.ready();
      await registerStore(app, { plan: "RESTRITO", pix: false });
      const storeId = (await prisma.store.findFirstOrThrow()).id;
      await prisma.store.update({ where: { id: storeId }, data: { whatsapp: "5521999999999" } });
      await prisma.order.create({ data: { storeId, code: "T9002", type: "DELIVERY", status: "CONFIRMADO", customerName: "Ana", customerPhone: "21999997777" } });
      const orderId = (await prisma.order.findFirstOrThrow()).id;
      await notifyOrderStatus({ storeId, orderId, status: "CONFIRMADO" });
      await __waitOutboxForTests();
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
        await __waitOutboxForTests();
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
      await __waitOutboxForTests();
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
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1), ESPERA);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).number).toBe("5521999993333");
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
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1), ESPERA);
    await app.close();
    await resetDb();
  });

  it("GET /api/store/whatsapp/bot devolve o retrato da conexão, com QUEM está conectado, e NUNCA o token do webhook", async () => {
    const { app, cookie } = await proStoreWithWhatsapp();
    process.env.PUBLIC_API_URL = "https://api.vitrynow.com.br";
    fetchMock.mockImplementation(async (url: string) =>
      String(url).includes("/instance/fetchInstances")
        ? new Response(JSON.stringify([{ name: "burgeria-do-ze", ownerJid: "5521999999999@s.whatsapp.net", profileName: "Burgueria do Zé", connectionStatus: "open" }]), { status: 200 })
        : new Response(JSON.stringify({ instance: { instanceName: "burgeria-do-ze", state: "open" } }), { status: 200 }),
    );
    const response = await app.inject({ method: "GET", url: "/api/store/whatsapp/bot", headers: { cookie } });
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toMatchObject({
      feature: { available: true },
      serverConfigured: true,
      provisionable: true,
      instanceName: "burgeria-do-ze",
      connection: { state: "open", number: "5521999999999", connectedNumber: "5521999999999", profileName: "Burgueria do Zé", sameNumber: true },
    });
    // O token é UM segredo da plataforma inteira: não vai para nenhum lojista, nem a URL do webhook interno.
    expect(response.body).not.toContain("token-webhook-teste-01");
    expect(JSON.parse(response.body)).not.toHaveProperty("pairing");
    delete process.env.PUBLIC_API_URL;
    await app.close();
    await resetDb();
  });

  it("GET /api/store/whatsapp/bot avisa quando o WhatsApp conectado é OUTRO que o de Minha loja (formato 2.0 da Evolution)", async () => {
    const { app, cookie } = await proStoreWithWhatsapp();
    fetchMock.mockImplementation(async (url: string) =>
      String(url).includes("/instance/fetchInstances")
        ? new Response(JSON.stringify([{ instance: { instanceName: "burgeria-do-ze", owner: "5521977776666@s.whatsapp.net", profileName: "Zé", status: "open" } }]), { status: 200 })
        : new Response(JSON.stringify({ instance: { instanceName: "burgeria-do-ze", state: "open" } }), { status: 200 }),
    );
    const body = JSON.parse((await app.inject({ method: "GET", url: "/api/store/whatsapp/bot", headers: { cookie } })).body);
    expect(body.connection).toMatchObject({ number: "5521999999999", connectedNumber: "5521977776666", sameNumber: false });
    // Desconectado: nem pergunta quem é (uma chamada só à Evolution).
    fetchMock.mockClear();
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ instance: { state: "close" } }), { status: 200 }));
    const closed = JSON.parse((await app.inject({ method: "GET", url: "/api/store/whatsapp/bot", headers: { cookie } })).body);
    expect(closed.connection).toMatchObject({ state: "close", connectedNumber: null, sameNumber: null });
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual(["https://evolution.exemplo/instance/connectionState/burgeria-do-ze"]);
    await app.close();
    await resetDb();
  });

  it("POST /bot/connect com method=code pede o CÓDIGO de pareamento para o número de Minha loja; sem número = 400; método inválido = 400", async () => {
    const { app, cookie, storeId } = await proStoreWithWhatsapp();
    process.env.EVOLUTION_QR_RETRY_MS = "0";
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).endsWith("/instance/connectionState/burgeria-do-ze")) return new Response(JSON.stringify({ instance: { state: "close" } }), { status: 200 });
      if (String(url).includes("/instance/connect/")) return new Response(JSON.stringify({ pairingCode: "WZYEH1YY", code: "2@abc", base64: "data:image/png;base64,QR", count: 1 }), { status: 200 });
      return new Response("{}", { status: 200 });
    });
    const res = await app.inject({ method: "POST", url: "/api/store/whatsapp/bot/connect", headers: { cookie }, payload: { method: "code" } });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toMatchObject({ pairingCode: "WZYEH1YY" });
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toContain("https://evolution.exemplo/instance/connect/burgeria-do-ze?number=5521999999999");

    expect((await app.inject({ method: "POST", url: "/api/store/whatsapp/bot/connect", headers: { cookie }, payload: { method: "sms" } })).statusCode).toBe(400);
    await prisma.store.update({ where: { id: storeId }, data: { whatsapp: null } });
    const noNumber = await app.inject({ method: "POST", url: "/api/store/whatsapp/bot/connect", headers: { cookie }, payload: { method: "code" } });
    expect(noNumber.statusCode).toBe(400);
    expect(JSON.parse(noNumber.body).error).toContain("Minha loja");
    delete process.env.EVOLUTION_QR_RETRY_MS;
    await app.close();
    await resetDb();
  });

  it("POST /bot/disconnect cancela a conexão em andamento (QR não escaneado) e reset=true apaga a instância; tudo na Auditoria", async () => {
    const { app, cookie, storeId } = await proStoreWithWhatsapp();
    fetchMock.mockImplementation(async (url: string) =>
      String(url).includes("/connectionState/")
        ? new Response(JSON.stringify({ instance: { state: "connecting" } }), { status: 200 })
        : new Response(JSON.stringify({ status: "SUCCESS", error: false }), { status: 200 }),
    );
    const canceled = await app.inject({ method: "POST", url: "/api/store/whatsapp/bot/disconnect", headers: { cookie } });
    expect(JSON.parse(canceled.body)).toEqual({ disconnected: true });
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toContain("https://evolution.exemplo/instance/logout/burgeria-do-ze");

    fetchMock.mockClear();
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ status: 404, error: "Not Found" }), { status: 404 }));
    const reset = await app.inject({ method: "POST", url: "/api/store/whatsapp/bot/disconnect", headers: { cookie }, payload: { reset: true } });
    expect(reset.statusCode).toBe(200);
    expect(JSON.parse(reset.body)).toEqual({ disconnected: true, reset: true }); // 404 = já não existia: conta como feito
    const del = fetchMock.mock.calls.find(([url]) => String(url) === "https://evolution.exemplo/instance/delete/burgeria-do-ze");
    expect(del?.[1]?.method).toBe("DELETE");
    const actions = (await prisma.auditLog.findMany({ where: { storeId, action: { startsWith: "whatsapp." } }, orderBy: { createdAt: "asc" } })).map((row) => row.action);
    expect(actions).toEqual(["whatsapp.connect_canceled", "whatsapp.connection_reset"]);
    await app.close();
    await resetDb();
  });

  it("sem PRIVACY_HASH_SALT nada sai (falha fechada) e o painel NÃO diz que o servidor está pronto; com o sal, o mesmo \"Oi\" é respondido", async () => {
    const { app, cookie, storeId } = await proStoreWithWhatsapp();
    const painel = async () => JSON.parse((await app.inject({ method: "GET", url: "/api/store/whatsapp/bot", headers: { cookie } })).body) as BotStatus;
    delete process.env.PRIVACY_HASH_SALT;
    expect(await handleCustomerMessage(storeId, "5521988887777")).toBe(false);
    expect(await prisma.whatsAppOutbox.count({ where: { storeId } })).toBe(0);
    expect(await painel()).toMatchObject({ serverConfigured: false, provisionable: false });
    process.env.PRIVACY_HASH_SALT = "sal-de-teste-0123456789";
    expect(await painel()).toMatchObject({ serverConfigured: true, provisionable: true });
    // A tentativa que falhou não pode contar como conversa: o próximo "Oi" recebe a saudação na hora.
    expect(await handleCustomerMessage(storeId, "5521988887777")).toBe(true);
    await app.close();
  });

  it("o compose de produção repassa à API tudo o que o robô precisa para enviar", () => {
    const compose = readFileSync(new URL("../../../infra/docker-compose.yml", import.meta.url), "utf8");
    for (const name of ["EVOLUTION_API_URL", "EVOLUTION_API_KEY", "EVOLUTION_WEBHOOK_TOKEN", "EVOLUTION_WEBHOOK_URL", "PRIVACY_HASH_SALT"]) {
      expect(compose, name).toMatch(new RegExp(`^      ${name}: `, "m"));
    }
  });

  it("GET /api/store/whatsapp/bot sinaliza recurso fora do plano (BASICO) e sem número de loja", async () => {
    const app = makeApp();
    await app.ready();
    const { response, cookie } = await registerStore(app, { plan: "RESTRITO", pix: false });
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
    expect(url).toBe("https://evolution.exemplo/message/sendText/burgeria-do-ze");
    const sent = JSON.parse(String(init?.body)) as { number: string; text: string };
    expect(sent.number).toBe("5521988887777");
    expect(sent.text).toBe("Olá! Este é um teste do robô de WhatsApp da Burgueria do Zé. Se você recebeu esta mensagem, o robô está funcionando.");
    await app.close();
    await resetDb();
  });

  it("o eco do \"Enviar teste\" não conta como a equipe: o dono testa e a saudação ainda sai para aquele número", async () => {
    const { app, cookie, storeId } = await proStoreWithWhatsapp();
    const response = await app.inject({ method: "POST", url: "/api/store/whatsapp/bot/test", headers: { cookie }, payload: { to: "5521988887777" } });
    expect(response.statusCode).toBe(200);
    // a Evolution (fetch stubado) devolveu key.id "msg-ok": é o id que o eco do teste traz
    expect(await handleStoreMessage(storeId, "5521988887777", "msg-ok")).toBe(false);
    expect(await handleCustomerMessage(storeId, "5521988887777")).toBe(true);
    await __waitOutboxForTests();
    await app.close();
    await resetDb();
  });

  it("POST /api/store/whatsapp/bot/test para número sem WhatsApp ⇒ 400 com aviso claro (não 502)", async () => {
    const { app, cookie } = await proStoreWithWhatsapp();
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ status: 400, error: "Bad Request", response: { message: [{ jid: "5521988887777@s.whatsapp.net", exists: false, number: "5521988887777" }] } }), { status: 400 }));
    const response = await app.inject({ method: "POST", url: "/api/store/whatsapp/bot/test", headers: { cookie }, payload: { to: "5521988887777" } });
    expect(response.statusCode).toBe(400);
    expect(JSON.parse(response.body)).toMatchObject({ code: "WHATSAPP_NUMBER_NOT_FOUND" });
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
    const { response, cookie } = await registerStore(app, { plan: "RESTRITO", pix: false });
    const storeId = (JSON.parse(response.body) as { store?: { id?: string } }).store?.id;
    if (!cookie || !storeId) throw new Error(`cadastro de teste falhou: ${response.statusCode} ${response.body.slice(0, 300)}`);
    const result = await app.inject({ method: "POST", url: "/api/store/whatsapp/bot/test", headers: { cookie }, payload: { to: "5521988887777" } });
    expect(result.statusCode).toBe(402);
    expect(JSON.parse(result.body)).toMatchObject({ code: "FEATURE_LOCKED", feature: "whatsapp_auto" });
    expect(fetchMock).not.toHaveBeenCalled();
    await app.close();
    await resetDb();
  });

  it("POST /bot/connect cria a instância pelo slug, com o webhook do robô, e devolve o QR Code (dono + PRO)", async () => {
    const { app, cookie } = await proStoreWithWhatsapp();
    process.env.EVOLUTION_WEBHOOK_URL = "http://api:3001/api/whatsapp/webhook";
    const STATE = "https://evolution.exemplo/instance/connectionState/burgeria-do-ze";
    const CREATE = "https://evolution.exemplo/instance/create";
    const CONNECT = "https://evolution.exemplo/instance/connect/burgeria-do-ze";
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url) === STATE) return new Response(JSON.stringify({ status: 404, error: "Not Found" }), { status: 404 });
      if (String(url) === CONNECT) return new Response(JSON.stringify({ pairingCode: null, code: "2@abc", base64: "data:image/png;base64,QRBASE64", count: 1 }), { status: 200 });
      return new Response(JSON.stringify({ instance: { instanceName: "burgeria-do-ze", status: "connecting" } }), { status: 201 });
    });
    const response = await app.inject({ method: "POST", url: "/api/store/whatsapp/bot/connect", headers: { cookie } });
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toMatchObject({ instanceName: "burgeria-do-ze", qrcode: "QRBASE64", status: "qrcode" });
    // (a criação acima não trouxe QR: veio do connect)
    const calls = fetchMock.mock.calls.map(([url, init]) => [String(url), init as RequestInit | undefined]) as [string, RequestInit?][];
    expect(calls.map(([url]) => url)).toEqual([STATE, CREATE, CONNECT]);
    expect(calls[1][1]?.method).toBe("POST");
    expect(JSON.parse(String(calls[1][1]?.body))).toMatchObject({
      instanceName: "burgeria-do-ze",
      integration: "WHATSAPP-BAILEYS",
      webhook: { enabled: true, url: "http://api:3001/api/whatsapp/webhook", headers: { "x-evolution-token": "token-webhook-teste-01" }, events: ["MESSAGES_UPSERT"] },
    });
    for (const [, init] of calls) expect(init?.headers).toMatchObject({ apikey: "chave-api-teste-01" });
    delete process.env.EVOLUTION_WEBHOOK_URL;
    await app.close();
    await resetDb();
  });

  it("POST /bot/connect relê o connect até o QR ficar pronto (sessão nova volta { count: 0 } no início)", async () => {
    const { app, cookie } = await proStoreWithWhatsapp();
    process.env.EVOLUTION_QR_RETRY_MS = "0";
    let connects = 0;
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).endsWith("/instance/connectionState/burgeria-do-ze")) return new Response(JSON.stringify({ instance: { state: "close" } }), { status: 200 });
      if (String(url).includes("/instance/connect/")) {
        connects++;
        return new Response(JSON.stringify(connects < 3 ? { count: 0 } : { base64: "data:image/png;base64,NATERCEIRA", count: 1 }), { status: 200 });
      }
      return new Response("{}", { status: 201 });
    });
    const response = await app.inject({ method: "POST", url: "/api/store/whatsapp/bot/connect", headers: { cookie } });
    expect(JSON.parse(response.body)).toMatchObject({ qrcode: "NATERCEIRA", status: "qrcode" });
    expect(connects).toBe(3);
    delete process.env.EVOLUTION_QR_RETRY_MS;
    await app.close();
    await resetDb();
  });

  it("POST /bot/connect com o número já conectado não recria nem pede QR (só reaponta o webhook)", async () => {
    const { app, cookie } = await proStoreWithWhatsapp();
    process.env.EVOLUTION_WEBHOOK_URL = "http://api:3001/api/whatsapp/webhook";
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ instance: { instanceName: "burgeria-do-ze", state: "open" } }), { status: 200 }));
    const response = await app.inject({ method: "POST", url: "/api/store/whatsapp/bot/connect", headers: { cookie } });
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toMatchObject({ qrcode: null, status: "connected" });
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      "https://evolution.exemplo/instance/connectionState/burgeria-do-ze",
      "https://evolution.exemplo/webhook/set/burgeria-do-ze",
    ]);
    delete process.env.EVOLUTION_WEBHOOK_URL;
    await app.close();
    await resetDb();
  });

  it("webhook aceita cliente com id anônimo (@lid) pelo número em remoteJidAlt; grupo nunca responde", async () => {
    const { app, slug } = await proStoreWithWhatsapp();
    const token = { "x-evolution-token": "token-webhook-teste-01" };
    const group = upsert({ key: { remoteJid: "120363000000000000@g.us" } }, slug);
    expect((await app.inject({ method: "POST", url: "/api/whatsapp/webhook", headers: token, payload: group })).statusCode).toBe(204);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fetchMock).not.toHaveBeenCalled();
    const lid = upsert({ key: { remoteJid: "123456789012345@lid", remoteJidAlt: "5521977776666@s.whatsapp.net" } }, slug);
    expect((await app.inject({ method: "POST", url: "/api/whatsapp/webhook", headers: token, payload: lid })).statusCode).toBe(204);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1), ESPERA);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).number).toBe("5521977776666");
    await app.close();
    await resetDb();
  });

  it("POST /bot/disconnect faz logout da sessão aberta; já desconectado não chama o logout", async () => {
    const { app, cookie } = await proStoreWithWhatsapp();
    fetchMock.mockImplementation(async (url: string) =>
      String(url).includes("/connectionState/")
        ? new Response(JSON.stringify({ instance: { instanceName: "burgeria-do-ze", state: "open" } }), { status: 200 })
        : new Response(JSON.stringify({ status: "SUCCESS", error: false }), { status: 200 }),
    );
    let response = await app.inject({ method: "POST", url: "/api/store/whatsapp/bot/disconnect", headers: { cookie } });
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual({ disconnected: true });
    const logout = fetchMock.mock.calls.find(([url]) => String(url) === "https://evolution.exemplo/instance/logout/burgeria-do-ze");
    expect(logout?.[1]?.method).toBe("DELETE");

    fetchMock.mockClear();
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ instance: { state: "close" } }), { status: 200 }));
    response = await app.inject({ method: "POST", url: "/api/store/whatsapp/bot/disconnect", headers: { cookie } });
    expect(response.statusCode).toBe(200);
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual(["https://evolution.exemplo/instance/connectionState/burgeria-do-ze"]);
    await app.close();
    await resetDb();
  });

  it("loja nova nasce com o modo teste LIGADO e a lista vazia (o robô não fala com ninguém)", async () => {
    const app = makeApp();
    await app.ready();
    const { response } = await registerStore(app, { pix: false });
    const storeId = (JSON.parse(response.body) as { store?: { id?: string } }).store?.id;
    const store = await prisma.store.findUniqueOrThrow({ where: { id: storeId } });
    expect(store.whatsappBotTestMode).toBe(true);
    expect(store.whatsappBotTestNumbers).toEqual([]);
    await app.close();
    await resetDb();
  });

  it("modo teste: só os números da lista recebem a boas-vindas; contato real fica sem resposta", async () => {
    const { app, cookie, slug } = await proStoreWithWhatsapp();
    const save = await app.inject({ method: "PUT", url: "/api/store/whatsapp/bot/test-mode", headers: { cookie }, payload: { enabled: true, numbers: ["(21) 97777-6666"] } });
    expect(save.statusCode).toBe(200);
    expect(JSON.parse(save.body)).toEqual({ testMode: { enabled: true, numbers: ["5521977776666"] } });
    const token = { "x-evolution-token": "token-webhook-teste-01" };
    await app.inject({ method: "POST", url: "/api/whatsapp/webhook", headers: token, payload: upsert({}, slug) }); // 5521988887777: fora da lista
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(fetchMock).not.toHaveBeenCalled();
    await app.inject({ method: "POST", url: "/api/whatsapp/webhook", headers: token, payload: upsert({ key: { remoteJid: "5521977776666@s.whatsapp.net" } }, slug) });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1), ESPERA);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).number).toBe("5521977776666");
    const status = JSON.parse((await app.inject({ method: "GET", url: "/api/store/whatsapp/bot", headers: { cookie } })).body);
    expect(status.testMode).toEqual({ enabled: true, numbers: ["5521977776666"] });
    await app.close();
    await resetDb();
  });

  it("modo teste: aviso de pedido também respeita a lista", async () => {
    const { app, storeId } = await proStoreWithWhatsapp();
    await prisma.store.update({ where: { id: storeId }, data: { whatsappBotTestMode: true, whatsappBotTestNumbers: ["5521977776666"] } });
    const order = await prisma.order.create({ data: { storeId, code: "T9101", type: "DELIVERY", status: "CONFIRMADO", customerName: "Ana", customerPhone: "21999998888" } });
    await notifyOrderStatus({ storeId, orderId: order.id, status: "CONFIRMADO" });
    await __waitOutboxForTests();
    expect(fetchMock).not.toHaveBeenCalled();
    await app.close();
    await resetDb();
  });

  it("PUT /bot/test-mode valida: número inválido, lista vazia com modo ligado e mais de 10 números ⇒ 400", async () => {
    const { app, cookie } = await proStoreWithWhatsapp();
    const put = (payload: unknown) => app.inject({ method: "PUT", url: "/api/store/whatsapp/bot/test-mode", headers: { cookie }, payload: payload as Record<string, unknown> });
    expect((await put({ enabled: true, numbers: ["123"] })).statusCode).toBe(400);
    expect((await put({ enabled: true, numbers: [] })).statusCode).toBe(400);
    expect((await put({ enabled: true, numbers: Array.from({ length: 11 }, (_, i) => `2199999${String(i).padStart(4, "0")}`) })).statusCode).toBe(400);
    expect((await put({ enabled: false, numbers: [] })).statusCode).toBe(200);
    await app.close();
    await resetDb();
  });

  // — Revisão do fluxo inteiro (19/12/2026) —
  const token = { "x-evolution-token": "token-webhook-teste-01" };
  const hook = async (app: ReturnType<typeof makeApp>, payload: Record<string, unknown>) =>
    expect((await app.inject({ method: "POST", url: "/api/whatsapp/webhook", headers: token, payload })).statusCode).toBe(204);

  it("webhook: reação, voto, grupo (mesmo com o número de quem escreveu) e mensagem antiga não recebem saudação; a atual recebe", async () => {
    const { app, slug } = await proStoreWithWhatsapp();
    const seconds = Math.floor(Date.now() / 1000);
    await hook(app, upsert({ messageType: "reactionMessage", messageTimestamp: seconds }, slug));
    await hook(app, upsert({ messageType: "pollUpdateMessage", messageTimestamp: seconds }, slug));
    await hook(app, upsert({ key: { remoteJid: "120363000000000000@g.us", senderPn: "5521988887777@s.whatsapp.net" }, messageTimestamp: seconds }, slug));
    await hook(app, upsert({ key: { remoteJid: "status@broadcast", senderPn: "5521988887777@s.whatsapp.net" }, messageTimestamp: seconds }, slug));
    await hook(app, upsert({ messageType: "conversation", messageTimestamp: seconds - 3 * 60 * 60 }, slug)); // chegou só na reconexão
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(await prisma.whatsAppContact.count()).toBe(0);
    await hook(app, upsert({ messageType: "conversation", messageTimestamp: seconds }, slug));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1), ESPERA);
    await app.close();
  });

  it("o robô funciona pelo número CONECTADO: loja sem WhatsApp em Minha loja responde e avisa do mesmo jeito", async () => {
    const { app, storeId, slug } = await proStoreWithWhatsapp();
    await prisma.store.update({ where: { id: storeId }, data: { whatsapp: null } });
    await hook(app, upsert({}, slug));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1), ESPERA);
    await __waitOutboxForTests();
    const order = await prisma.order.create({ data: { storeId, code: "T9501", type: "DELIVERY", status: "CONFIRMADO", customerName: "Ana", customerPhone: "21999998888" } });
    await notifyOrderStatus({ storeId, orderId: order.id, status: "CONFIRMADO" });
    await __waitOutboxForTests();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await app.close();
  });

  it("modo teste: a conta que o WhatsApp identifica SEM o 9 (DDD 31+) é reconhecida na lista digitada COM o 9", async () => {
    const { app, storeId, slug } = await proStoreWithWhatsapp();
    await prisma.store.update({ where: { id: storeId }, data: { whatsappBotTestMode: true, whatsappBotTestNumbers: ["5531988887777"] } });
    await hook(app, upsert({ key: { remoteJid: "553188887777@s.whatsapp.net" } }, slug));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1), ESPERA);
    await app.close();
  });

  it("cliente com pedido em andamento responde \"obrigado\": sem \"seja bem-vindo\"; passado o intervalo, a saudação volta", async () => {
    const { app, storeId } = await proStoreWithWhatsapp();
    const order = await prisma.order.create({ data: { storeId, code: "T9502", type: "DELIVERY", status: "SAIU_PARA_ENTREGA", customerName: "Bia", customerPhone: "21988887777" } });
    await notifyOrderStatus({ storeId, orderId: order.id, status: "SAIU_PARA_ENTREGA" });
    await __waitOutboxForTests();
    const t0 = Date.now();
    expect(await handleCustomerMessage(storeId, "5521988887777", new Date(t0 + 60_000))).toBe(false);
    expect(await handleCustomerMessage(storeId, "5521911112222", new Date(t0 + 60_000))).toBe(true); // outro cliente não é afetado
    expect(await handleCustomerMessage(storeId, "5521988887777", new Date(t0 + 95 * 60_000))).toBe(true);
    await app.close();
  });

  it("fila: uma loja com o número fora do ar não gasta as tentativas das outras conversas nem segura as outras lojas", async () => {
    const { app, storeId } = await proStoreWithWhatsapp();
    const { response } = await registerStore(app, { storeName: "Outra", slug: "outra-loja", pix: false });
    const otherId = (JSON.parse(response.body) as { store: { id: string } }).store.id;
    const at = new Date();
    const row = (id: string, store: string, to: string, ms: number) => ({ storeId: store, to, kind: "ORDER_STATUS" as const, dedupeKey: id, text: id, createdAt: new Date(at.getTime() + ms), availableAt: new Date(at.getTime() + ms) });
    await prisma.whatsAppOutbox.createMany({ data: [row("a1", storeId, "5521900000001", -30), row("a2", storeId, "5521900000002", -20), row("b1", otherId, "5521900000003", -10)] });
    fetchMock.mockImplementation(async (url: string) =>
      String(url).includes("outra-loja") ? new Response(JSON.stringify({ key: { id: "ok" } }), { status: 200 }) : new Response("Connection Closed", { status: 500 }),
    );
    await processOutbox({ db: prisma, now: at, limit: 10 });
    const rows = Object.fromEntries((await prisma.whatsAppOutbox.findMany()).map((r) => [r.dedupeKey, r]));
    expect(rows.b1).toMatchObject({ status: "SENT" });
    const tried = [rows.a1, rows.a2].filter((r) => r.attempts === 1);
    const released = [rows.a1, rows.a2].filter((r) => r.attempts === 0);
    expect([tried.length, released.length]).toEqual([1, 1]); // só uma chamada à Evolution para a loja fora do ar
    expect(released[0]).toMatchObject({ status: "PENDING", lastError: null });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await app.close();
  });

  it("fila: pedido cancelado enquanto a mensagem esperava a vez não sai; saudação vencida também não", async () => {
    const { app, storeId } = await proStoreWithWhatsapp();
    const at = new Date();
    const base = { storeId, kind: "ORDER_STATUS" as const, text: "t", availableAt: new Date(at.getTime() - 1000), createdAt: new Date(at.getTime() - 1000) };
    await prisma.whatsAppOutbox.createMany({ data: [{ ...base, to: "5521900000001", dedupeKey: "c1" }, { ...base, to: "5521900000002", dedupeKey: "c2" }] });
    fetchMock.mockImplementation(async () => {
      await prisma.whatsAppOutbox.updateMany({ where: { status: "PENDING", attempts: 1, dedupeKey: { in: ["c1", "c2"] }, lastError: null }, data: { status: "SKIPPED" } });
      return new Response(JSON.stringify({ key: { id: "ok" } }), { status: 200 });
    });
    await processOutbox({ db: prisma, now: at, limit: 10 });
    expect(fetchMock).toHaveBeenCalledTimes(1); // a segunda foi cancelada durante o envio da primeira
    fetchMock.mockClear();
    await prisma.whatsAppOutbox.create({ data: { ...base, to: "5521900000003", kind: "WELCOME", dedupeKey: "w1" } });
    await processOutbox({ db: prisma, now: new Date(at.getTime() + WELCOME_STALE_MS + 60_000), limit: 10 });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await prisma.whatsAppOutbox.findUniqueOrThrow({ where: { dedupeKey: "w1" } })).toMatchObject({ status: "SKIPPED" });
    await app.close();
  });

  it("desconectar com a Evolution fora do ar ⇒ 502 (nunca diz que desconectou sem desconectar); instância que não existe ⇒ desconectado", async () => {
    const { app, cookie } = await proStoreWithWhatsapp();
    const disconnect = () => app.inject({ method: "POST", url: "/api/store/whatsapp/bot/disconnect", headers: { cookie } });
    fetchMock.mockImplementation(async () => { throw new Error("ECONNREFUSED"); });
    expect((await disconnect()).statusCode).toBe(502);
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ status: 404 }), { status: 404 }));
    expect((await disconnect()).statusCode).toBe(200);
    await app.close();
  });

  it("conectar sem conseguir gravar o webhook ⇒ 502 (o robô enviaria, mas nunca ouviria o cliente)", async () => {
    const { app, cookie } = await proStoreWithWhatsapp();
    process.env.EVOLUTION_WEBHOOK_URL = "http://api:3001/api/whatsapp/webhook";
    try {
      fetchMock.mockImplementation(async (url: string) =>
        String(url).includes("/webhook/set/") ? new Response("erro", { status: 500 }) : new Response(JSON.stringify({ instance: { state: "close" }, base64: "AAAA" }), { status: 200 }),
      );
      const res = await app.inject({ method: "POST", url: "/api/store/whatsapp/bot/connect", headers: { cookie } });
      expect(res.statusCode).toBe(502);
    } finally {
      delete process.env.EVOLUTION_WEBHOOK_URL;
    }
    await app.close();
  });

  // — Etapa 1: fila, ordem, novas tentativas e quando o robô fala —
  const sentTexts = () => fetchMock.mock.calls.map(([, init]) => JSON.parse(String((init as RequestInit).body)) as { number: string; text: string });
  const proStoreWithOrder = async (status: "CONFIRMADO" = "CONFIRMADO") => {
    const ctx = await proStoreWithWhatsapp();
    const order = await prisma.order.create({ data: { storeId: ctx.storeId, code: "T9301", type: "DELIVERY", status, customerName: "Bia", customerPhone: "21999990001" } });
    return { ...ctx, orderId: order.id };
  };

  it("fila: o mesmo aviso (pedido + status) só entra uma vez", async () => {
    const { app, storeId, orderId } = await proStoreWithOrder();
    await notifyOrderStatus({ storeId, orderId, status: "CONFIRMADO" });
    await __waitOutboxForTests();
    await notifyOrderStatus({ storeId, orderId, status: "CONFIRMADO" });
    await __waitOutboxForTests();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const rows = await prisma.whatsAppOutbox.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "SENT", kind: "ORDER_STATUS", providerMessageId: "msg-ok", attempts: 1 });
    await app.close();
    await resetDb();
  });

  it("A5: pedido do iFood nunca recebe aviso nosso (status nem cancelamento): quem avisa é o iFood", async () => {
    const { app, storeId, orderId } = await proStoreWithOrder();
    await prisma.order.update({ where: { id: orderId }, data: { source: "IFOOD", externalId: "ifood-a5" } });
    await notifyOrderStatus({ storeId, orderId, status: "CONFIRMADO" });
    await notifyOrderCanceled({ storeId, orderId, reasonCode: "CANCELADO_NO_IFOOD", source: "WEBHOOK" });
    await __waitOutboxForTests();
    expect(await prisma.whatsAppOutbox.count()).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
    await app.close();
    await resetDb();
  });

  it("fila: falha agenda nova tentativa e SEGURA a mensagem seguinte do mesmo cliente (a ordem nunca inverte)", async () => {
    const { app, storeId, orderId } = await proStoreWithOrder();
    fetchMock.mockImplementation(async () => new Response("fora do ar", { status: 503 }));
    await notifyOrderStatus({ storeId, orderId, status: "CONFIRMADO" });
    await __waitOutboxForTests();
    await notifyOrderStatus({ storeId, orderId, status: "EM_PREPARO" });
    await __waitOutboxForTests();
    expect(fetchMock).toHaveBeenCalledTimes(1); // o "em preparo" não passou na frente do "aceito"
    const first = await prisma.whatsAppOutbox.findUniqueOrThrow({ where: { dedupeKey: `order:${orderId}:CONFIRMADO` } });
    expect(first.status).toBe("PENDING");
    expect(first.availableAt.getTime()).toBeGreaterThan(Date.now()); // nova tentativa agendada

    fetchMock.mockClear();
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ key: { id: "msg-ok" } }), { status: 200 }));
    const later = new Date(Date.now() + 3 * 60_000);
    await processOutbox({ db: prisma, now: later, limit: 10 });
    await processOutbox({ db: prisma, now: later, limit: 10 });
    expect(sentTexts().map((m) => m.text)).toEqual([expect.stringContaining("foi confirmado"), expect.stringContaining("está sendo preparado")]);
    await app.close();
    await resetDb();
  });

  it("fila: depois do limite de tentativas a mensagem fica FAILED; número sem WhatsApp falha de vez na hora", async () => {
    const { app, storeId, orderId } = await proStoreWithOrder();
    fetchMock.mockImplementation(async () => new Response("fora do ar", { status: 503 }));
    await notifyOrderStatus({ storeId, orderId, status: "CONFIRMADO" });
    await __waitOutboxForTests();
    // As esperas somam ~81 min: o limite chega antes de o aviso vencer (2 h). Uma rodada a mais prova que parou.
    for (const minutes of [1, 3, 10, 30, 100, 110]) await processOutbox({ db: prisma, now: new Date(Date.now() + minutes * 60_000), limit: 10 });
    expect(fetchMock).toHaveBeenCalledTimes(OUTBOX_MAX_ATTEMPTS); // parou de tentar
    expect(await prisma.whatsAppOutbox.findFirstOrThrow()).toMatchObject({ status: "FAILED", attempts: OUTBOX_MAX_ATTEMPTS });

    await prisma.whatsAppOutbox.deleteMany();
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ status: 400, response: { message: [{ exists: false }] } }), { status: 400 }));
    await notifyOrderStatus({ storeId, orderId, status: "EM_PREPARO" });
    await __waitOutboxForTests();
    expect(await prisma.whatsAppOutbox.findFirstOrThrow()).toMatchObject({ status: "FAILED", lastError: "Este número não tem WhatsApp.", attempts: 1 });
    await app.close();
    await resetDb();
  });

  it("fila: aviso de pedido velho (mais de 2 h na fila) não sai", async () => {
    const { app, storeId, orderId } = await proStoreWithOrder();
    fetchMock.mockImplementation(async () => new Response("fora do ar", { status: 503 }));
    await notifyOrderStatus({ storeId, orderId, status: "CONFIRMADO" });
    await __waitOutboxForTests();
    fetchMock.mockClear();
    await processOutbox({ db: prisma, now: new Date(Date.now() + ORDER_STATUS_STALE_MS + 60_000), limit: 10 });
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await prisma.whatsAppOutbox.findFirstOrThrow()).status).toBe("SKIPPED");
    await app.close();
    await resetDb();
  });

  it("saudação: só quando o cliente volta depois do intervalo da loja (90 min padrão, gravado no banco)", async () => {
    const { app, storeId } = await proStoreWithWhatsapp();
    const t0 = new Date();
    expect(await handleCustomerMessage(storeId, "5521988887777", t0)).toBe(true);
    expect(await handleCustomerMessage(storeId, "5521988887777", new Date(t0.getTime() + 60 * 60_000))).toBe(false);
    expect(await handleCustomerMessage(storeId, "5521988887777", new Date(t0.getTime() + 13 * 60 * 60_000))).toBe(true);
    expect(await handleCustomerMessage(storeId, "5521911112222", t0)).toBe(true); // outro cliente: conversa própria
    await __waitOutboxForTests();
    expect(await prisma.whatsAppOutbox.count({ where: { kind: "WELCOME" } })).toBe(3);
    await app.close();
    await resetDb();
  });

  it("cardápio: duas mensagens SIMULTÂNEAS do mesmo cliente geram uma resposta só", async () => {
    const { app, storeId } = await proStoreWithWhatsapp();
    const now = new Date();
    const results = await Promise.all(Array.from({ length: 5 }, () => handleCustomerMessage(storeId, "5521988887777", now)));
    expect(results.filter(Boolean)).toHaveLength(1);
    await app.close();
    await resetDb();
  });

  it("equipe respondeu à mão: o robô fica quieto 2 h com aquele cliente; o eco do próprio robô não conta", async () => {
    const { app, storeId } = await proStoreWithWhatsapp();
    const t0 = new Date();
    // eco do robô (id da mensagem que ele mesmo enviou) não silencia ninguém
    await prisma.whatsAppOutbox.create({ data: { storeId, to: "5521988887777", kind: "WELCOME", dedupeKey: "x", text: "t", status: "SENT", sentAt: new Date(t0.getTime() - 60 * 60_000), providerMessageId: "ROBO-1" } });
    expect(await handleStoreMessage(storeId, "5521988887777", "ROBO-1", t0)).toBe(false);
    // a equipe escreveu (id desconhecido) ⇒ quieto
    expect(await handleStoreMessage(storeId, "5521988887777", "HUMANO-1", t0)).toBe(true);
    expect(await handleCustomerMessage(storeId, "5521988887777", new Date(t0.getTime() + 30 * 60_000))).toBe(false);
    expect(await handleCustomerMessage(storeId, "5521988887777", new Date(t0.getTime() + 3 * 60 * 60_000))).toBe(true);
    await app.close();
    await resetDb();
  });

  it("equipe responde logo depois de um aviso do robô: conta como equipe (o id decide, não o relógio)", async () => {
    const { app, storeId } = await proStoreWithWhatsapp();
    const t0 = new Date();
    const thirtySecondsAgo = new Date(t0.getTime() - 30_000);
    await prisma.whatsAppOutbox.create({ data: { storeId, to: "5521988887777", kind: "ORDER_STATUS", dedupeKey: "y", text: "t", status: "SENT", sentAt: thirtySecondsAgo, providerMessageId: "ROBO-2" } });
    expect(await handleStoreMessage(storeId, "5521988887777", "ROBO-2", t0)).toBe(false); // o eco do aviso
    expect(await handleStoreMessage(storeId, "5521988887777", "HUMANO-2", t0)).toBe(true); // a equipe, 30 s depois
    // Sem id para comparar (o eco veio sem id, ou a Evolution não devolveu o do envio): vale a janela de 2 min.
    expect(await handleStoreMessage(storeId, "5521988887777", null, t0)).toBe(false);
    await prisma.whatsAppOutbox.create({ data: { storeId, to: "5521977776666", kind: "ORDER_STATUS", dedupeKey: "z", text: "t", status: "SENT", sentAt: thirtySecondsAgo, providerMessageId: null } });
    expect(await handleStoreMessage(storeId, "5521977776666", "QUALQUER-ID", t0)).toBe(false);
    await app.close();
    await resetDb();
  });

  it("webhook: mensagem da equipe (fromMe) registra o atendimento e não responde", async () => {
    const { app, storeId, slug } = await proStoreWithWhatsapp();
    const token = { "x-evolution-token": "token-webhook-teste-01" };
    await app.inject({ method: "POST", url: "/api/whatsapp/webhook", headers: token, payload: upsert({ key: { remoteJid: "5521988887777@s.whatsapp.net", fromMe: true, id: "HUMANO-9" } }, slug) });
    await vi.waitFor(async () => expect((await prisma.whatsAppContact.findFirst({ where: { storeId } }))?.lastHumanAt).toBeTruthy(), ESPERA);
    await app.inject({ method: "POST", url: "/api/whatsapp/webhook", headers: token, payload: upsert({}, slug) });
    await new Promise((resolve) => setTimeout(resolve, 150));
    await __waitOutboxForTests();
    expect(fetchMock).not.toHaveBeenCalled();
    await app.close();
    await resetDb();
  });

  it("loja fechada: o cardápio vai com o aviso de que não está recebendo pedidos", async () => {
    const { app, storeId } = await proStoreWithWhatsapp();
    await prisma.store.update({ where: { id: storeId }, data: { acceptingOrders: false } });
    await handleCustomerMessage(storeId, "5521988887777");
    await __waitOutboxForTests();
    const [message] = sentTexts();
    // desligada: sem previsão de volta, a frase para no "fechados." (sem repetir "não está recebendo pedidos")
    expect(message.text.split("\n")[0]).toBe("Olá! No momento estamos fechados.");
    expect(message.text).toContain("/burgeria-do-ze");
    await app.close();
    await resetDb();
  });

  // — Etapa 2: recebido, pronto para retirada e cancelado —
  it("cancelado pela loja: avisa com a frase do motivo e descarta o aviso anterior ainda na fila", async () => {
    const { app, cookie, storeId, orderId } = await proStoreWithOrder();
    fetchMock.mockImplementation(async () => new Response("fora do ar", { status: 503 }));
    await notifyOrderStatus({ storeId, orderId, status: "CONFIRMADO" }); // fica na fila esperando nova tentativa
    await __waitOutboxForTests();
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ key: { id: "msg-ok" } }), { status: 200 }));
    fetchMock.mockClear();
    const res = await app.inject({ method: "POST", url: `/api/orders/${orderId}/cancel`, headers: { cookie }, payload: { reason: { code: "ITEM_EM_FALTA" } } });
    expect(res.statusCode).toBe(200);
    await vi.waitFor(async () => expect(await prisma.whatsAppOutbox.count({ where: { dedupeKey: `order:${orderId}:CANCELADO` } })).toBe(1), ESPERA);
    await __waitOutboxForTests();
    expect(await prisma.whatsAppOutbox.findUniqueOrThrow({ where: { dedupeKey: `order:${orderId}:CONFIRMADO` } })).toMatchObject({ status: "SKIPPED" });
    const texts = sentTexts().map((m) => m.text);
    expect(texts).toHaveLength(1);
    expect(texts[0]).toContain("✖ Seu pedido #T9301 foi cancelado.\nMotivo: Item indisponível no momento.");
    await app.close();
    await resetDb();
  });

  it("cancelado pelo próprio cliente: não avisa (ele já sabe); PIX nunca pago também não", async () => {
    const { app, storeId, orderId } = await proStoreWithOrder();
    await notifyOrderCanceled({ storeId, orderId, reasonCode: "CLIENTE_DESISTIU", source: "CUSTOMER" });
    await prisma.order.update({ where: { id: orderId }, data: { awaitingPayment: true } });
    await notifyOrderCanceled({ storeId, orderId, reasonCode: "PAGAMENTO_NAO_APROVADO", source: "SYSTEM" });
    await __waitOutboxForTests();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await prisma.whatsAppOutbox.count()).toBe(0);
    await app.close();
    await resetDb();
  });

  it("pronto: avisa a retirada no balcão; entrega e mesa não", async () => {
    const { app, storeId } = await proStoreWithWhatsapp();
    const make = (code: string, type: "BALCAO" | "DELIVERY") => prisma.order.create({ data: { storeId, code, type, status: "PRONTO", customerName: "Rui", customerPhone: "21999990002" } });
    const balcao = await make("T9401", "BALCAO");
    const entrega = await make("T9402", "DELIVERY");
    await notifyOrderStatus({ storeId, orderId: balcao.id, status: "PRONTO" });
    await notifyOrderStatus({ storeId, orderId: entrega.id, status: "PRONTO" });
    await __waitOutboxForTests();
    expect(sentTexts().map((m) => m.text)).toEqual([expect.stringContaining("T9401 está pronto para retirada")]);
    await app.close();
    await resetDb();
  });

  it("pedido feito pela loja pública: chega o 'recebemos seu pedido'", async () => {
    const { app, storeId, slug } = await proStoreWithWhatsapp();
    const category = await prisma.category.create({ data: { storeId, name: "Lanches" } });
    const product = await prisma.product.create({ data: { storeId, categoryId: category.id, name: "X-Burger", priceCents: 2500 } });
    const res = await app.inject({
      method: "POST",
      url: `/stores/${slug}/orders`,
      payload: { type: "BALCAO", customerName: "Lia", customerPhone: "21999990003", items: [{ productId: product.id, quantity: 1 }], paymentMethod: "DINHEIRO" },
    });
    expect(res.statusCode, res.body).toBe(201);
    await vi.waitFor(async () => expect(await prisma.whatsAppOutbox.count()).toBe(1), ESPERA);
    await __waitOutboxForTests();
    expect(sentTexts()[0]).toMatchObject({ number: "5521999990003", text: expect.stringContaining("Recebemos seu pedido") });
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
    const { response, cookie } = await registerStore(app, { plan: "RESTRITO", pix: false });
    const storeId = (JSON.parse(response.body) as { store?: { id?: string } }).store?.id;
    if (!cookie || !storeId) throw new Error(`cadastro de teste falhou: ${response.statusCode} ${response.body.slice(0, 300)}`);
    const result = await app.inject({ method: "POST", url: "/api/store/whatsapp/bot/connect", headers: { cookie } });
    expect(result.statusCode).toBe(402);
    expect(JSON.parse(result.body)).toMatchObject({ code: "FEATURE_LOCKED", feature: "whatsapp_auto" });
    expect(fetchMock).not.toHaveBeenCalled();
    await app.close();
    await resetDb();
  });

  it("saudação: o intervalo conta da ÚLTIMA mensagem do cliente (conversa contínua nunca recebe de novo)", async () => {
    const { app, storeId } = await proStoreWithWhatsapp();
    const t0 = new Date();
    const at = (min: number) => new Date(t0.getTime() + min * 60_000);
    expect(await handleCustomerMessage(storeId, "5521988887777", t0)).toBe(true);
    expect(await handleCustomerMessage(storeId, "5521988887777", at(60))).toBe(false);
    expect(await handleCustomerMessage(storeId, "5521988887777", at(120))).toBe(false); // 60 min desde a última
    expect(await handleCustomerMessage(storeId, "5521988887777", at(211))).toBe(true); // 91 min de silêncio
    await app.close();
    await resetDb();
  });

  it("Personalização: texto próprio, desligar e restaurar o padrão mudam o que o robô envia (e ficam na auditoria)", async () => {
    const { app, cookie, storeId } = await proStoreWithWhatsapp();
    await prisma.order.create({ data: { storeId, code: "T7001", type: "DELIVERY", status: "CONFIRMADO", customerName: "Maria Souza", customerPhone: "21999998888" } });
    const orderId = (await prisma.order.findFirstOrThrow()).id;

    const view = await app.inject({ method: "GET", url: "/api/store/whatsapp/bot/messages", headers: { cookie } });
    expect(view.statusCode).toBe(200);
    const body = JSON.parse(view.body) as { greetingIntervalMinutes: number; items: { kind: string; enabled: boolean; custom: boolean }[] };
    expect(body.greetingIntervalMinutes).toBe(90);
    expect(body.items.map((i) => i.kind)).toEqual(["GREETING", "ABSENCE", "RECEIVED", "CONFIRMED", "PREPARING", "OUT_FOR_DELIVERY", "READY_FOR_PICKUP", "COMPLETED", "CANCELED"]);
    expect(body.items.every((i) => i.enabled && !i.custom)).toBe(true);

    const put = (payload: unknown) => app.inject({ method: "PUT", url: "/api/store/whatsapp/bot/messages/CONFIRMED", headers: { cookie }, payload });
    expect((await put({ enabled: true, text: "Oi {nome}, o {pedido} foi aceito! {motivo}" })).statusCode).toBe(400); // variável de outra mensagem
    expect((await put({ enabled: true, text: "   " })).statusCode).toBe(400);
    expect((await put({ enabled: true, text: "Oi {nome}, o {pedido} foi aceito!" })).statusCode).toBe(200);
    await notifyOrderStatus({ storeId, orderId, status: "CONFIRMADO" });
    await __waitOutboxForTests();
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).text).toBe("Oi Maria, o #T7001 foi aceito!");

    fetchMock.mockClear();
    expect((await app.inject({ method: "PUT", url: "/api/store/whatsapp/bot/messages/PREPARING", headers: { cookie }, payload: { enabled: false, text: null } })).statusCode).toBe(200);
    await notifyOrderStatus({ storeId, orderId, status: "EM_PREPARO" });
    await __waitOutboxForTests();
    expect(fetchMock).not.toHaveBeenCalled(); // desligada: não sai

    const restored = await put({ enabled: true, text: null });
    expect((JSON.parse(restored.body) as { items: { kind: string; custom: boolean }[] }).items.find((i) => i.kind === "CONFIRMED")?.custom).toBe(false);
    expect((await app.inject({ method: "PUT", url: "/api/store/whatsapp/bot/messages/NAO_EXISTE", headers: { cookie }, payload: { enabled: true, text: null } })).statusCode).toBe(404);

    expect((await app.inject({ method: "PUT", url: "/api/store/whatsapp/bot/greeting-interval", headers: { cookie }, payload: { minutes: 0 } })).statusCode).toBe(400);
    expect((await app.inject({ method: "PUT", url: "/api/store/whatsapp/bot/greeting-interval", headers: { cookie }, payload: { minutes: 30 } })).statusCode).toBe(200);
    expect((await prisma.store.findUniqueOrThrow({ where: { id: storeId } })).whatsappGreetingIntervalMinutes).toBe(30);

    await vi.waitFor(async () => {
      expect(await prisma.auditLog.count({ where: { storeId, action: "whatsapp.message_updated" } })).toBe(3);
      expect(await prisma.auditLog.count({ where: { storeId, action: "whatsapp.greeting_interval_updated" } })).toBe(1);
    }, ESPERA);
    await app.close();
    await resetDb();
  });

  it("link do pedido: o aviso leva o endereço de acompanhamento com o token do cliente", async () => {
    const { app, storeId, slug } = await proStoreWithWhatsapp();
    const { sealOrderToken } = await import("../src/lib/orderLink");
    const order = await prisma.order.create({ data: { storeId, code: "T7002", type: "DELIVERY", status: "EM_PREPARO", customerName: "Ana", customerPhone: "21999998888", publicTokenEnc: sealOrderToken(storeId, "token-do-cliente") } });
    await notifyOrderStatus({ storeId, orderId: order.id, status: "EM_PREPARO" });
    await __waitOutboxForTests();
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).text).toContain(`Acompanhe: http://localhost:3000/loja/${slug}/pedido/${order.id}#token-do-cliente`);
    await app.close();
    await resetDb();
  });
});
