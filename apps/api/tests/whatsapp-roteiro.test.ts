// Roteiro do robô de WhatsApp do começo ao fim, mensagem por mensagem, como o dono e o cliente vivem.
// API real (rotas, banco de teste, fila) + uma Evolution FALSA (servidor HTTP local) no papel do WhatsApp: cada mensagem
// enviada fica gravada como se tivesse chegado no celular do cliente. Nada sai para a internet.
// Cada passo confere QUEM recebeu e O QUE recebeu, na ordem. Com WA_REPORT=<arquivo.md> o roteiro também grava um
// relatório legível de todas as mensagens (útil para revisar os textos com o time).
import { createHmac } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { connectPixAccount, makeApp, registerStore, resetDb } from "./helpers";
import { paymentExpireJob } from "../src/jobs/paymentExpire";
import { InMemoryObjectStorage, setObjectStorage } from "../src/lib/objectStorage";
import { FakePixGateway } from "../src/modules/storePayments/gateway";
import { __waitOutboxForTests, processOutbox } from "../src/modules/whatsapp/outbox";

const LOJA_NUM = "5521977776666"; // número de WhatsApp da loja
const MARIA = "5521988887777"; // entra na lista de teste primeiro
const JOAO = "5521955554444"; // entra na lista depois
const ESTRANHO = "5521911112222"; // contato real fora da lista
const SEM_ZAP = "5521944443333"; // número que não tem WhatsApp

type Sent = { instance: string; number: string; text: string; id: string };
type Fake = {
  server: Server;
  url: string;
  sent: Sent[];
  instances: Map<string, { state: "open" | "close"; webhook: Record<string, unknown> | null }>;
  failNext: number;
  notOnWhatsApp: Set<string>;
};

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks).toString("utf8");
  try {
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Evolution v2 falsa: só as rotas que o robô usa, com as mesmas respostas (incluindo os erros que importam). */
async function startFakeEvolution(apiKey: string): Promise<Fake> {
  const fake: Fake = { server: null as unknown as Server, url: "", sent: [], instances: new Map(), failNext: 0, notOnWhatsApp: new Set() };
  let seq = 0;
  fake.server = createServer(async (req, res) => {
    const body = await readBody(req);
    const url = req.url ?? "";
    const send = (status: number, json: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(json));
    };
    if (req.headers.apikey !== apiKey) return send(401, { error: "apikey inválida" });
    const name = decodeURIComponent(url.split("/").pop() ?? "");
    if (req.method === "GET" && url.startsWith("/instance/connectionState/")) {
      const inst = fake.instances.get(name);
      return inst ? send(200, { instance: { instanceName: name, state: inst.state } }) : send(404, { error: "not found" });
    }
    if (req.method === "POST" && url === "/instance/create") {
      const n = String(body.instanceName);
      if (fake.instances.has(n)) return send(403, { error: "already in use" });
      fake.instances.set(n, { state: "close", webhook: (body.webhook as Record<string, unknown>) ?? null });
      return send(201, { instance: { instanceName: n, status: "created" } });
    }
    if (req.method === "POST" && url.startsWith("/webhook/set/")) {
      const inst = fake.instances.get(name);
      if (inst) inst.webhook = (body.webhook as Record<string, unknown>) ?? null;
      return send(201, { ok: true });
    }
    if (req.method === "GET" && url.startsWith("/instance/connect/")) {
      if (fake.instances.get(name)?.state === "open") return send(200, { instance: { state: "open" } });
      return send(200, { base64: "data:image/png;base64,iVBORw0KGgoQRFALSO", pairingCode: "ABCD-1234", count: 1 });
    }
    if (req.method === "DELETE" && url.startsWith("/instance/logout/")) {
      const inst = fake.instances.get(name);
      if (inst) inst.state = "close";
      return send(200, { status: "SUCCESS" });
    }
    if (req.method === "POST" && url.startsWith("/message/sendText/")) {
      const number = String(body.number);
      if (fake.failNext > 0) {
        fake.failNext -= 1;
        return send(500, { error: "Evolution fora do ar (simulado)" });
      }
      if (fake.notOnWhatsApp.has(number)) return send(400, { response: { message: [{ exists: false, jid: `${number}@s.whatsapp.net`, number }] } });
      if (fake.instances.get(name)?.state !== "open") return send(400, { response: { message: ["Connection Closed"] } });
      seq += 1;
      const id = `BAE5FAKE${seq}`;
      fake.sent.push({ instance: name, number, text: String(body.text), id });
      return send(201, { key: { id, remoteJid: `${number}@s.whatsapp.net`, fromMe: true }, status: "PENDING" });
    }
    return send(404, { error: "rota falsa não existe" });
  });
  await new Promise<void>((resolve) => fake.server.listen(0, "127.0.0.1", () => resolve()));
  fake.url = `http://127.0.0.1:${(fake.server.address() as { port: number }).port}`;
  return fake;
}

/** O que um passo deve entregar: para quem, e um trecho (ou padrão) do texto. Lista vazia = nenhuma mensagem. */
type Expected = [to: string, text: string | RegExp];

const ENV_KEYS = [
  "EVOLUTION_API_KEY",
  "EVOLUTION_API_URL",
  "EVOLUTION_API_VERSION",
  "EVOLUTION_WEBHOOK_TOKEN",
  "PUBLIC_API_URL",
  "WEB_ORIGIN",
  "EVOLUTION_QR_RETRY_MS",
  "PRIVACY_HASH_SALT",
] as const;

describe("roteiro do robô de WhatsApp (do conectar ao desconectar, mensagem por mensagem)", () => {
  const slug = "pizzaria-teste";
  const savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};
  const report: string[] = [];
  const problems: string[] = [];
  let fake: Fake;
  let app: ReturnType<typeof makeApp>;
  let cookie = "";
  let storeId = "";
  let productId = "";
  let stepNo = 0;
  let seen = 0;

  beforeAll(async () => {
    await resetDb();
    for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
    process.env.EVOLUTION_API_KEY = "chave-falsa-local";
    fake = await startFakeEvolution(process.env.EVOLUTION_API_KEY);
    process.env.EVOLUTION_API_URL = fake.url;
    process.env.EVOLUTION_API_VERSION = "v2";
    process.env.EVOLUTION_WEBHOOK_TOKEN = "token-do-webhook-local";
    process.env.PUBLIC_API_URL = "https://app.vitryfood.com.br";
    process.env.WEB_ORIGIN = "https://app.vitryfood.com.br";
    process.env.EVOLUTION_QR_RETRY_MS = "0";
    process.env.PRIVACY_HASH_SALT = "sal-local-0123456789";
    FakePixGateway.reset(); // Mercado Pago falso (o código já usa este gateway quando não há credencial real)
    setObjectStorage(new InMemoryObjectStorage()); // comprovante do Pix pela chave
    app = makeApp();
    await app.ready();
  });

  afterAll(async () => {
    if (process.env.WA_REPORT) writeFileSync(process.env.WA_REPORT, report.join("\n"), "utf8");
    await __waitOutboxForTests();
    await app?.close();
    await new Promise((resolve) => fake?.server.close(() => resolve(null)));
    setObjectStorage(undefined);
    FakePixGateway.reset();
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
    await resetDb();
    await prisma.$disconnect();
  });

  const log = (line = "") => report.push(line);
  const who = (n: string) => ({ [MARIA]: "Maria", [JOAO]: "João", [ESTRANHO]: "contato fora da lista", [SEM_ZAP]: "cliente sem WhatsApp" })[n] ?? n;
  const check = (ok: boolean, what: string) => {
    if (!ok) problems.push(`Passo ${stepNo}: ${what}`);
  };

  /** Espera o que é fire-and-forget (webhook, avisos, fila) assentar antes de olhar o "celular". */
  async function settle() {
    for (let i = 0; i < 40; i++) {
      await new Promise((resolve) => setTimeout(resolve, 120));
      await __waitOutboxForTests();
      const due = await prisma.whatsAppOutbox.count({ where: { status: "PENDING", availableAt: { lte: new Date() }, attempts: 0 } });
      if (due === 0 && i > 2) break;
    }
    await __waitOutboxForTests();
  }

  function newMessages(): Sent[] {
    const out = fake.sent.slice(seen);
    seen = fake.sent.length;
    return out;
  }

  async function step(title: string, action: () => Promise<string | void>, expected: Expected[]) {
    stepNo += 1;
    log(`### Passo ${stepNo}: ${title}`);
    let note: string | void = "";
    try {
      note = await action();
    } catch (error) {
      note = `ERRO: ${error instanceof Error ? error.message : String(error)}`;
      problems.push(`Passo ${stepNo} (${title}): ${note}`);
    }
    await settle();
    if (note) log(`- ${note}`);
    const msgs = newMessages();
    if (!msgs.length) log("- **Nenhuma mensagem enviada.**");
    for (const m of msgs) log(`- **Mensagem para ${who(m.number)} (${m.number}):**\n\`\`\`\n${m.text}\n\`\`\``);
    const got = msgs.map((m) => `${who(m.number)}: ${JSON.stringify(m.text)}`);
    if (msgs.length !== expected.length) {
      problems.push(`Passo ${stepNo} (${title}): esperava ${expected.length} mensagem(ns), saíram ${msgs.length} → ${got.join(" | ") || "nenhuma"}`);
    } else {
      expected.forEach(([to, text], i) => {
        const m = msgs[i];
        const matches = typeof text === "string" ? m.text.includes(text) : text.test(m.text);
        if (m.number !== to || !matches) problems.push(`Passo ${stepNo} (${title}): mensagem ${i + 1} esperava ${who(to)} com ${String(text)}, saiu ${got[i]}`);
      });
    }
    log("");
  }

  const get = (url: string) => app.inject({ method: "GET", url, headers: { cookie } });
  const send = (method: "POST" | "PUT", url: string, payload?: unknown) => app.inject({ method, url, headers: { cookie }, payload: payload as object });
  const webhook = (from: string, opts: { fromMe?: boolean; id?: string; token?: string } = {}) => {
    const headers = opts.token ? { "x-evolution-token": opts.token } : ((fake.instances.get(slug)?.webhook?.headers as Record<string, string> | undefined) ?? {});
    const id = opts.id ?? `IN${Math.random().toString(36).slice(2)}`;
    return app.inject({
      method: "POST",
      url: "/api/whatsapp/webhook",
      headers,
      payload: { event: "messages.upsert", instance: slug, data: { key: { remoteJid: `${from}@s.whatsapp.net`, fromMe: opts.fromMe === true, id }, message: { conversation: "oi" } } },
    });
  };
  /** Faz de conta que passaram `minutes` minutos desde a última mensagem do cliente e a última saudação. */
  const shiftContact = (phone: string, minutes: number) =>
    prisma.$executeRaw`UPDATE "WhatsAppContact" SET "lastCustomerAt" = "lastCustomerAt" - make_interval(mins => ${minutes}::int), "lastWelcomeAt" = "lastWelcomeAt" - make_interval(mins => ${minutes}::int) WHERE "storeId" = ${storeId} AND "phone" = ${phone}`;
  const lastHumanAt = async (phone: string) => (await prisma.whatsAppContact.findFirst({ where: { storeId, phone } }))?.lastHumanAt ?? null;
  const order = async (payload: Record<string, unknown>) => {
    const res = await app.inject({ method: "POST", url: `/stores/${slug}/orders`, payload: { items: [{ productId, quantity: 2 }], paymentMethod: "DINHEIRO", ...payload } });
    if (res.statusCode !== 201) throw new Error(`pedido recusado ${res.statusCode}: ${res.body.slice(0, 200)}`);
    const body = JSON.parse(res.body) as { orderId: string; code: string; token: string };
    return { id: body.orderId, code: body.code, token: body.token };
  };
  const move = async (orderId: string, to: string) => {
    const res = await send("POST", `/api/orders/${orderId}/transition`, { to });
    check(res.statusCode === 200, `transição para ${to} devolveu HTTP ${res.statusCode}: ${res.body.slice(0, 160)}`);
    return `Painel: pedido → ${to} (HTTP ${res.statusCode})`;
  };
  /** Aviso do Mercado Pago para a API, assinado como o de verdade (MP_WEBHOOK_SECRET da suíte). */
  const pixWebhook = (providerPaymentId: string) => {
    const ts = String(Date.now());
    const requestId = `req-${Math.random().toString(36).slice(2)}`;
    const v1 = createHmac("sha256", process.env.MP_WEBHOOK_SECRET ?? "")
      .update(`id:${providerPaymentId.toLowerCase()};request-id:${requestId};ts:${ts};`)
      .digest("hex");
    return app.inject({ method: "POST", url: "/api/payments/webhook", headers: { "x-signature": `ts=${ts},v1=${v1}`, "x-request-id": requestId }, payload: { type: "payment", data: { id: providerPaymentId } } });
  };
  const paymentOf = (orderId: string) => prisma.payment.findFirstOrThrow({ where: { orderId } });
  const orderRow = (orderId: string) => prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { payment: true } });
  const PROOF_BOUNDARY = "----comprovante";
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
  const sendProof = (orderId: string, token: string) =>
    app.inject({
      method: "POST",
      url: `/stores/${slug}/orders/${orderId}/payment-proof`,
      headers: { "x-order-token": token, "content-type": `multipart/form-data; boundary=${PROOF_BOUNDARY}` },
      payload: Buffer.concat([
        Buffer.from(`--${PROOF_BOUNDARY}\r\nContent-Disposition: form-data; name="file"; filename="comprovante.png"\r\nContent-Type: image/png\r\n\r\n`),
        PNG,
        Buffer.from(`\r\n--${PROOF_BOUNDARY}--\r\n`),
      ]),
    });
  const quietLog = { info: () => {}, warn: () => {}, error: () => {} };
  const queueRow = (orderId: string) => prisma.whatsAppOutbox.findFirst({ where: { orderId }, orderBy: { createdAt: "desc" } });

  it("cada passo entrega exatamente as mensagens esperadas", async () => {
    log("# Roteiro do robô de WhatsApp: mensagem por mensagem");
    log("");
    log("API real + banco de teste + Evolution FALSA (servidor HTTP local no lugar do WhatsApp). Nada saiu para a internet.");
    log("");

    log("## 1. Loja e conexão");
    log("");
    await step('Dono cria a loja "Pizzaria Teste" (Premium), cadastra o WhatsApp da loja e abre o caixa', async () => {
      const r = await registerStore(app, { storeName: "Pizzaria Teste", slug, pix: false });
      cookie = r.cookie!;
      storeId = (JSON.parse(r.response.body) as { store: { id: string } }).store.id;
      await prisma.store.update({ where: { id: storeId }, data: { whatsapp: LOJA_NUM } });
      const cat = JSON.parse((await send("POST", "/api/catalog/categories", { name: "Pizzas" })).body).category.id as string;
      productId = JSON.parse((await send("POST", "/api/catalog/products", { categoryId: cat, name: "Pizza Calabresa", priceCents: 4500 })).body).product.id as string;
      // Pedido em dinheiro só conclui com o caixa aberto (CASH_REQUIRED): o dia começa com o caixa aberto.
      const cash = await send("POST", "/api/cashier/open", { openingBalanceCents: 0 });
      check(cash.statusCode === 201, `caixa aberto (HTTP ${cash.statusCode})`);
      return `Loja criada (HTTP ${r.response.statusCode}); produto "Pizza Calabresa" R$ 45,00; caixa aberto.`;
    }, []);

    await step("Dono abre Minha loja → Robô de WhatsApp (estado inicial)", async () => {
      const b = JSON.parse((await get("/api/store/whatsapp/bot")).body);
      check(b.feature.available === true && b.serverConfigured === true, "recurso no plano e servidor configurado");
      check(b.testMode.enabled === true && b.testMode.numbers.length === 0, "loja nova começa em modo teste, lista vazia");
      return `Recurso no plano: ${b.feature.available}; servidor configurado: ${b.serverConfigured}; conexão: ${b.connection.state ?? "sem instância"}; modo teste: ${b.testMode.enabled ? "LIGADO" : "desligado"} com ${b.testMode.numbers.length} número(s).`;
    }, []);

    await step("Dono clica em Conectar (gera o QR Code)", async () => {
      const r = await send("POST", "/api/store/whatsapp/bot/connect");
      const b = JSON.parse(r.body);
      const wh = fake.instances.get(slug)?.webhook as { url?: string; events?: string[]; headers?: Record<string, string> } | null;
      check(r.statusCode === 200 && Boolean(b.qrcode) && b.pairingCode === null, "QR Code (o código de pareamento só sai pedindo method: code)");
      const rc = await send("POST", "/api/store/whatsapp/bot/connect", { method: "code" });
      check(rc.statusCode === 200 && JSON.parse(rc.body).pairingCode === "ABCD-1234", "código de pareamento para o número de Minha loja");
      check(wh?.url === "https://app.vitryfood.com.br/api/whatsapp/webhook" && Boolean(wh?.headers), "webhook apontado para a API, com o token no cabeçalho");
      return `HTTP ${r.statusCode}, status "${b.status}", QR ${b.qrcode ? "recebido" : "AUSENTE"}, código de pareamento ${b.pairingCode ?? "-"}. Webhook: ${wh?.url} (eventos: ${wh?.events?.join(", ")}).`;
    }, []);

    await step('Dono escaneia o QR no celular (a Evolution passa a "open")', async () => {
      fake.instances.get(slug)!.state = "open";
      const b = JSON.parse((await get("/api/store/whatsapp/bot")).body);
      check(b.connection.state === "open", "painel mostra conectado");
      return `Painel mostra conexão: ${b.connection.state}; número da loja: ${b.connection.number}.`;
    }, []);

    log("## 2. Modo teste (trava de segurança)");
    log("");
    await step('Um contato real (fora da lista) manda "oi": modo teste ligado com a lista vazia', async () => `Webhook HTTP ${(await webhook(ESTRANHO)).statusCode}.`, []);

    await step("Dono põe o número da Maria na lista de teste", async () => {
      const r = await send("PUT", "/api/store/whatsapp/bot/test-mode", { enabled: true, numbers: ["21988887777"] });
      check(r.statusCode === 200, "lista de teste salva");
      return `HTTP ${r.statusCode}: ${r.body}`;
    }, []);

    await step('Dono usa "Enviar teste" para o número da Maria (e o eco do teste volta pelo webhook)', async () => {
      const r = await send("POST", "/api/store/whatsapp/bot/test", { to: "21988887777" });
      check(r.statusCode === 200, "teste enviado");
      const echo = fake.sent[fake.sent.length - 1];
      await webhook(MARIA, { fromMe: true, id: echo?.id });
      await settle();
      check((await lastHumanAt(MARIA)) === null, "o eco do teste NÃO pode contar como a equipe respondendo");
      return `HTTP ${r.statusCode}: ${r.body}`;
    }, [[MARIA, "Este é um teste do robô de WhatsApp da Pizzaria Teste"]]);

    log("## 3. Cliente puxa conversa");
    log("");
    await step('Maria manda "oi" (loja aberta)', async () => `Webhook HTTP ${(await webhook(MARIA)).statusCode}.`, [[MARIA, "Seja bem-vindo(a) à Pizzaria Teste"]]);
    await step("Maria manda outra mensagem logo em seguida", async () => `Webhook HTTP ${(await webhook(MARIA)).statusCode}.`, []);
    await step("Webhook com token errado (alguém tentando se passar pela Evolution)", async () => {
      const r = await webhook(MARIA, { token: "token-errado" });
      check(r.statusCode === 401, "token errado é recusado");
      return `HTTP ${r.statusCode}: ${r.body}`;
    }, []);
    await step("O contato fora da lista escreve de novo", async () => `Webhook HTTP ${(await webhook(ESTRANHO)).statusCode}.`, []);
    await step("Passam 91 minutos de silêncio e a Maria escreve de novo", async () => {
      await shiftContact(MARIA, 91);
      return `Webhook HTTP ${(await webhook(MARIA)).statusCode}.`;
    }, [[MARIA, "Seja bem-vindo(a) à Pizzaria Teste"]]);
    await step('Loja fecha por hoje ("Fechar hoje") e o João (posto na lista) escreve', async () => {
      await send("PUT", "/api/store/whatsapp/bot/test-mode", { enabled: true, numbers: ["21988887777", "21955554444"] });
      await prisma.store.update({ where: { id: storeId }, data: { closedUntil: new Date(Date.now() + 20 * 60 * 60_000) } });
      return `Webhook HTTP ${(await webhook(JOAO)).statusCode}.`;
    }, [[JOAO, /^Olá! No momento estamos fechados\. Abrimos (hoje|amanhã) às \d{2}:\d{2}\.\n/]]);
    await prisma.store.update({ where: { id: storeId }, data: { closedUntil: null } });

    log("## 4. Pedido de ENTREGA, do começo ao fim");
    log("");
    let delivery = { id: "", code: "" };
    await step("Maria faz um pedido de entrega pelo cardápio (2x Pizza Calabresa, dinheiro)", async () => {
      delivery = await order({ type: "DELIVERY", address: "Rua das Flores, 100 - Centro", customerName: "Maria Souza", customerPhone: "(21) 98888-7777" });
      return `Pedido ${delivery.code} criado.`;
    }, [[MARIA, /^Olá, Maria! Recebemos seu pedido #0001[\s\S]*Acompanhe: https:\/\/app\.vitryfood\.com\.br\/loja\/pizzaria-teste\/pedido\/\w+#/]]);
    await step("Loja ACEITA o pedido", () => move(delivery.id, "CONFIRMADO"), [[MARIA, "Olá, Maria! Seu pedido #0001 foi confirmado"]]);
    await step("Loja manda para o PREPARO", () => move(delivery.id, "EM_PREPARO"), [[MARIA, "Seu pedido #0001 está sendo preparado"]]);
    await step('Loja marca PRONTO (entrega: não avisa, o próximo aviso é "saiu")', () => move(delivery.id, "PRONTO"), []);
    await step("Pedido SAI PARA ENTREGA", () => move(delivery.id, "SAIU_PARA_ENTREGA"), [[MARIA, "Seu pedido #0001 saiu para entrega"]]);
    await step("Pedido CONCLUÍDO", () => move(delivery.id, "CONCLUIDO"), [[MARIA, "A Pizzaria Teste agradece a sua preferência"]]);
    await step("A Evolution devolve o eco da última mensagem do próprio robô (fromMe)", async () => {
      await webhook(MARIA, { fromMe: true, id: fake.sent[fake.sent.length - 1].id });
      await settle();
      const at = await lastHumanAt(MARIA);
      check(at === null, "o eco do robô não pode contar como a equipe respondendo");
      return `Eco ignorado como resposta da equipe? ${at ? "NÃO" : "sim"}.`;
    }, []);

    log("## 5. Pedido de RETIRADA no balcão");
    log("");
    let balcao = { id: "", code: "" };
    await step("João faz um pedido para retirar no balcão", async () => {
      balcao = await order({ type: "BALCAO", customerName: "João Pedro", customerPhone: "21955554444" });
      return `Pedido ${balcao.code} criado.`;
    }, [[JOAO, "Olá, João! Recebemos seu pedido #0002"]]);
    await step("Loja aceita", () => move(balcao.id, "CONFIRMADO"), [[JOAO, "Seu pedido #0002 foi confirmado"]]);
    await step("Loja manda para o preparo", () => move(balcao.id, "EM_PREPARO"), [[JOAO, "Seu pedido #0002 está sendo preparado"]]);
    await step("Loja marca PRONTO (retirada: avisa)", () => move(balcao.id, "PRONTO"), [[JOAO, "Seu pedido #0002 está pronto para retirada"]]);
    await step("João retira e a loja conclui", () => move(balcao.id, "CONCLUIDO"), [[JOAO, "A Pizzaria Teste agradece a sua preferência"]]);

    log("## 6. Cancelamentos");
    log("");
    let canc = { id: "", code: "" };
    await step("Maria faz outro pedido de entrega", async () => {
      canc = await order({ type: "DELIVERY", address: "Rua das Flores, 100", customerName: "Maria Souza", customerPhone: "21988887777" });
      return `Pedido ${canc.code} criado.`;
    }, [[MARIA, "Recebemos seu pedido #0003"]]);
    await step("Loja CANCELA: item em falta", async () => {
      const r = await send("POST", `/api/orders/${canc.id}/cancel`, { reason: { code: "ITEM_EM_FALTA" } });
      check(r.statusCode === 200, "cancelamento pela loja");
      return `HTTP ${r.statusCode}.`;
    }, [[MARIA, /Seu pedido #0003 foi cancelado\.\nMotivo: Item indisponível no momento\./]]);
    await step("João faz um pedido e ele mesmo cancela pelo link do pedido (cliente que cancela não recebe aviso)", async () => {
      const self = await order({ type: "BALCAO", customerName: "João Pedro", customerPhone: "21955554444" });
      await settle();
      const received = newMessages();
      check(received.length === 1 && received[0].text.includes("Recebemos seu pedido #0004"), 'o "recebemos" do pedido 0004');
      const r = await app.inject({ method: "POST", url: `/stores/${slug}/orders/${self.id}/cancel`, headers: { "x-order-token": self.token }, payload: {} });
      check(r.statusCode === 200, "cancelamento pelo cliente");
      return `Pedido ${self.code}: cancelamento pelo cliente HTTP ${r.statusCode} (o "recebemos" deste pedido saiu e foi conferido à parte).`;
    }, []);

    log("## 7. Atendimento humano");
    log("");
    await step("Alguém da equipe responde a Maria à mão, segundos depois do aviso de cancelamento do robô", async () => {
      await webhook(MARIA, { fromMe: true, id: "HUMANO-1" });
      await settle();
      const at = await lastHumanAt(MARIA);
      check(at !== null, "resposta da equipe logo depois de um aviso do robô tem de ser registrada");
      return `Resposta da equipe registrada? ${at ? "sim" : "NÃO (confundida com eco do robô)"}.`;
    }, []);
    await step("95 minutos depois a Maria escreve (a equipe atendeu há menos de 2 h: o robô fica quieto)", async () => {
      await shiftContact(MARIA, 95);
      return `Webhook HTTP ${(await webhook(MARIA)).statusCode}.`;
    }, []);
    await step("Os avisos de pedido continuam saindo mesmo com a equipe atendendo (novo pedido da Maria)", async () => {
      const o = await order({ type: "BALCAO", customerName: "Maria Souza", customerPhone: "21988887777" });
      return `Pedido ${o.code} criado.`;
    }, [[MARIA, "Recebemos seu pedido #0005"]]);

    log("## 8. Personalização das mensagens");
    log("");
    await step('Dono troca o texto da Confirmação e DESLIGA o "Em preparo"', async () => {
      const a = await send("PUT", "/api/store/whatsapp/bot/messages/CONFIRMED", { enabled: true, text: "Oba, {nome}! A {loja} aceitou o pedido {pedido}. Já já começa o preparo." });
      const b = await send("PUT", "/api/store/whatsapp/bot/messages/PREPARING", { enabled: false, text: null });
      const bad = await send("PUT", "/api/store/whatsapp/bot/messages/CONFIRMED", { enabled: true, text: "Pedido {numero}" });
      check(a.statusCode === 200 && b.statusCode === 200, "texto novo e mensagem desligada salvos");
      check(bad.statusCode === 400 && String(JSON.parse(bad.body).error).includes("{numero}"), "variável inexistente recusada com explicação");
      const view = JSON.parse((await get("/api/store/whatsapp/bot/messages")).body) as { items: { kind: string; preview: string }[] };
      const received = view.items.find((item) => item.kind === "RECEIVED")?.preview ?? "";
      check(received.includes("Acompanhe: https://app.vitryfood.com.br/loja/pizzaria-teste/pedido/…"), `prévia do painel mostra o link de acompanhamento real (veio ${JSON.stringify(received)})`);
      return `Confirmação HTTP ${a.statusCode}; Em preparo desligado HTTP ${b.statusCode}; variável inexistente → HTTP ${bad.statusCode}: ${JSON.parse(bad.body).error}`;
    }, []);
    await step("Novo pedido do João, aceito e mandado ao preparo", async () => {
      const o = await order({ type: "BALCAO", customerName: "João Pedro", customerPhone: "21955554444" });
      await move(o.id, "CONFIRMADO");
      await settle();
      await move(o.id, "EM_PREPARO");
      return `Pedido ${o.code}: recebido → aceito → preparo.`;
    }, [
      [JOAO, "Recebemos seu pedido #0006"],
      [JOAO, "Oba, João! A Pizzaria Teste aceitou o pedido #0006. Já já começa o preparo."],
    ]);
    await step("Dono restaura os padrões", async () => {
      await send("PUT", "/api/store/whatsapp/bot/messages/CONFIRMED", { enabled: true, text: null });
      await send("PUT", "/api/store/whatsapp/bot/messages/PREPARING", { enabled: true, text: null });
      const audit = await prisma.auditLog.count({ where: { storeId, action: "whatsapp.message_updated" } });
      check(audit === 4, `4 alterações na auditoria (veio ${audit})`);
      return `Alterações registradas na auditoria: ${audit}.`;
    }, []);

    log("## 9. Falhas do WhatsApp");
    log("");
    let flaky = { id: "", code: "" };
    await step('Evolution fora do ar na hora do "recebemos" (pedido da Maria)', async () => {
      fake.failNext = 1;
      flaky = await order({ type: "BALCAO", customerName: "Maria Souza", customerPhone: "21988887777" });
      await settle();
      const row = await queueRow(flaky.id);
      check(row?.status === "PENDING" && row.attempts === 1, "mensagem fica na fila para nova tentativa");
      return `Pedido ${flaky.code} criado (o pedido não falha). Fila: ${row?.status}, tentativas ${row?.attempts}, "${row?.lastError}".`;
    }, []);
    await step('Loja aceita o pedido enquanto o "recebemos" ainda espera nova tentativa', () => move(flaky.id, "CONFIRMADO"), []);
    await step("Passam 16 segundos: a fila tenta de novo (ordem preservada)", async () => {
      await processOutbox({ db: prisma, now: new Date(Date.now() + 16_000), limit: 20 });
      await processOutbox({ db: prisma, now: new Date(Date.now() + 16_000), limit: 20 });
      return "Nova rodada da fila.";
    }, [
      [MARIA, "Recebemos seu pedido #0007"],
      [MARIA, "Seu pedido #0007 foi confirmado"],
    ]);
    await step("Cliente com número que não tem WhatsApp faz pedido", async () => {
      fake.notOnWhatsApp.add(SEM_ZAP);
      await send("PUT", "/api/store/whatsapp/bot/test-mode", { enabled: true, numbers: ["21988887777", "21955554444", "21944443333"] });
      const o = await order({ type: "BALCAO", customerName: "Sem Zap", customerPhone: "21944443333" });
      await settle();
      const row = await queueRow(o.id);
      check(row?.status === "FAILED" && row.lastError === "Este número não tem WhatsApp.", "número sem WhatsApp vira falha definitiva");
      return `Pedido ${o.code} criado. Fila: ${row?.status}: "${row?.lastError}".`;
    }, []);

    log("## 10. Pedidos com Pix");
    log("");
    log("### Pix pela chave da loja (o cliente manda o comprovante)");
    log("");
    await step("Dono cadastra a chave Pix da loja (sem Mercado Pago)", async () => {
      const r = await send("POST", "/api/store/profile", { pix: { type: "PHONE", key: "(21) 97777-6666", receiverName: "Pizzaria Teste", city: "Rio de Janeiro" } });
      check(r.statusCode === 200, `chave Pix salva (HTTP ${r.statusCode})`);
      return `HTTP ${r.statusCode}.`;
    }, []);
    let keyOrder = { id: "", code: "", token: "" };
    await step("Maria pede pagando com Pix pela chave e ainda não mandou o comprovante", async () => {
      keyOrder = await order({ type: "BALCAO", customerName: "Maria Souza", customerPhone: "21988887777", paymentMethod: "PIX" });
      const o = await orderRow(keyOrder.id);
      check(o.awaitingPayment && o.paymentProofRequired, "pedido espera o comprovante");
      return `Pedido ${keyOrder.code} criado, aguardando o comprovante (a loja ainda não vê o pedido: nada de "recebemos").`;
    }, []);
    await step("Maria envia o comprovante pelo link do pedido", async () => {
      const r = await sendProof(keyOrder.id, keyOrder.token);
      check(r.statusCode === 201, `comprovante aceito (HTTP ${r.statusCode}: ${r.body.slice(0, 120)})`);
      return `Comprovante: HTTP ${r.statusCode}. O pedido vai para a loja.`;
    }, [[MARIA, /^Olá, Maria! Recebemos seu pedido #0009/]]);
    await step('Loja confere o dinheiro no banco e marca "Pix recebido"', async () => {
      const r = await send("POST", `/api/orders/${keyOrder.id}/pix-received`);
      check(r.statusCode === 200, `Pix recebido (HTTP ${r.statusCode}: ${r.body.slice(0, 120)})`);
      return `HTTP ${r.statusCode}.`;
    }, []);
    await step("Loja aceita o pedido", () => move(keyOrder.id, "CONFIRMADO"), [[MARIA, "Seu pedido #0009 foi confirmado"]]);
    await step("João pede com Pix pela chave, nunca manda o comprovante e a loja cancela", async () => {
      const o = await order({ type: "BALCAO", customerName: "João Pedro", customerPhone: "21955554444", paymentMethod: "PIX" });
      const r = await send("POST", `/api/orders/${o.id}/cancel`, { reason: { code: "ITEM_EM_FALTA" } });
      check(r.statusCode === 200, `cancelamento (HTTP ${r.statusCode}: ${r.body.slice(0, 120)})`);
      return `Pedido ${o.code}: cancelado pela loja, HTTP ${r.statusCode} (o pedido nunca chegou a ser anunciado ao cliente).`;
    }, []);

    log("### Pix automático (Mercado Pago)");
    log("");
    await step("Dono conecta a conta do Mercado Pago (a cobrança automática passa a valer no lugar da chave)", async () => {
      await connectPixAccount(storeId);
      const menu = JSON.parse((await app.inject({ method: "GET", url: `/stores/${slug}/menu` })).body).store.payment;
      check(menu.pixAvailable === true && menu.pixMode === "GATEWAY", `cardápio oferece o Pix automático (${JSON.stringify(menu)})`);
      return `Cardápio: ${JSON.stringify(menu)}.`;
    }, []);
    let mpOrder = { id: "", code: "", token: "" };
    await step("João pede com Pix automático (QR Code na tela) e ainda não pagou", async () => {
      mpOrder = await order({ type: "BALCAO", customerName: "João Pedro", customerPhone: "21955554444", paymentMethod: "PIX" });
      const o = await orderRow(mpOrder.id);
      check(o.awaitingPayment && o.payment?.status === "PENDENTE", "cobrança aberta esperando o pagamento");
      return `Pedido ${mpOrder.code} criado, cobrança ${o.payment?.status}.`;
    }, []);
    await step("João paga e o Mercado Pago avisa a API (webhook)", async () => {
      const { providerPaymentId } = await paymentOf(mpOrder.id);
      FakePixGateway.approve(providerPaymentId!);
      const r = await pixWebhook(providerPaymentId!);
      check(r.statusCode < 300, `webhook aceito (HTTP ${r.statusCode})`);
      return `Webhook HTTP ${r.statusCode}; pagamento ${(await paymentOf(mpOrder.id)).status}.`;
    }, [[JOAO, /^Olá, João! Recebemos seu pedido #0011/]]);
    await step("O Mercado Pago repete o mesmo aviso (reentrega)", async () => {
      const r = await pixWebhook((await paymentOf(mpOrder.id)).providerPaymentId!);
      return `Webhook HTTP ${r.statusCode}.`;
    }, []);
    await step("Loja aceita o pedido", () => move(mpOrder.id, "CONFIRMADO"), [[JOAO, "Seu pedido #0011 foi confirmado"]]);
    await step("Loja cancela o pedido JÁ PAGO (item em falta): o aviso fala do estorno", async () => {
      const r = await send("POST", `/api/orders/${mpOrder.id}/cancel`, { reason: { code: "ITEM_EM_FALTA" } });
      check(r.statusCode === 200, `cancelamento (HTTP ${r.statusCode}: ${r.body.slice(0, 120)})`);
      return `HTTP ${r.statusCode}; pagamento ${(await paymentOf(mpOrder.id)).status}.`;
    }, [[JOAO, "Seu pedido #0011 foi cancelado.\nMotivo: Item indisponível no momento. O valor de R$ 90,00 foi estornado. O prazo para aparecer depende do seu banco."]]);
    let expired = { id: "", code: "", token: "" };
    await step("Maria pede com Pix automático, não paga, e depois de 30 min o sistema cancela", async () => {
      expired = await order({ type: "BALCAO", customerName: "Maria Souza", customerPhone: "21988887777", paymentMethod: "PIX" });
      await paymentExpireJob.runOnce({ now: new Date(Date.now() + 31 * 60_000), db: prisma, log: quietLog, limit: 100 });
      const o = await orderRow(expired.id);
      check(o.status === "CANCELADO", `pedido vencido cancelado (veio ${o.status})`);
      return `Pedido ${expired.code}: ${o.status}, cobrança ${o.payment?.status}.`;
    }, []);
    await step("Maria paga DEPOIS do pedido já cancelado: estorno automático e aviso do estorno (sem \"recebemos\")", async () => {
      const { providerPaymentId } = await paymentOf(expired.id);
      FakePixGateway.approve(providerPaymentId!);
      const r = await pixWebhook(providerPaymentId!);
      const o = await orderRow(expired.id);
      check(o.status === "CANCELADO", "o pedido continua cancelado");
      return `Webhook HTTP ${r.statusCode}; pedido ${o.status}; pagamento ${o.payment?.status}.`;
    }, [[MARIA, "Seu pedido #0012 foi cancelado.\nMotivo: O pagamento chegou depois do cancelamento do pedido. O valor de R$ 90,00 foi estornado. O prazo para aparecer depende do seu banco."]]);
    await step("João pede com Pix automático e desiste antes de pagar (cancela pelo link)", async () => {
      const o = await order({ type: "BALCAO", customerName: "João Pedro", customerPhone: "21955554444", paymentMethod: "PIX" });
      const r = await app.inject({ method: "POST", url: `/stores/${slug}/orders/${o.id}/cancel`, headers: { "x-order-token": o.token }, payload: {} });
      check(r.statusCode === 200, `cancelamento pelo cliente (HTTP ${r.statusCode}: ${r.body.slice(0, 120)})`);
      return `Pedido ${o.code}: cancelado pelo cliente, HTTP ${r.statusCode}.`;
    }, []);

    log("## 11. Pedidos que o robô não acompanha (lançados pela equipe e mesa)");
    log("");
    log("O robô só acompanha entrega e retirada pedidas pelo próprio cliente no cardápio online/reels. Todos estes usam o número da Maria, que está na lista de teste: se algo vazasse, a mensagem chegaria.");
    log("");
    const manual = async (payload: Record<string, unknown>) => {
      const r = await send("POST", "/api/orders", { items: [{ productId, quantity: 1 }], ...payload });
      if (r.statusCode !== 201) throw new Error(`pedido manual recusado ${r.statusCode}: ${r.body.slice(0, 200)}`);
      const id = (JSON.parse(r.body) as { orderId: string }).orderId;
      const o = await prisma.order.findUniqueOrThrow({ where: { id }, select: { code: true, source: true, status: true } });
      check(o.source === "PAINEL", `pedido manual nasce com origem PAINEL (veio ${o.source})`);
      return { id, code: o.code };
    };
    await step("Equipe lança no painel um pedido de ENTREGA por telefone, com o número da Maria", async () => {
      const o = await manual({ type: "DELIVERY", customerName: "Maria Souza", customerPhone: "21988887777", address: "Rua das Flores, 100", paymentMethod: "DINHEIRO" });
      await move(o.id, "EM_PREPARO");
      await move(o.id, "PRONTO");
      await move(o.id, "SAIU_PARA_ENTREGA");
      return `Pedido ${o.code}: lançado (já confirmado) → preparo → pronto → saiu para entrega.`;
    }, []);
    await step("Equipe lança um pedido de RETIRADA para a Maria e depois cancela", async () => {
      const o = await manual({ type: "BALCAO", customerName: "Maria Souza", customerPhone: "21988887777", paymentMethod: "DINHEIRO" });
      const r = await send("POST", `/api/orders/${o.id}/cancel`, { reason: { code: "ITEM_EM_FALTA" } });
      check(r.statusCode === 200, `cancelamento (HTTP ${r.statusCode}: ${r.body.slice(0, 120)})`);
      return `Pedido ${o.code}: lançado e cancelado (HTTP ${r.statusCode}).`;
    }, []);
    let tableId = "";
    await step("Garçom lança um pedido na MESA 5 com o telefone da Maria", async () => {
      const t = await send("POST", "/api/tables", { label: "5" });
      check(t.statusCode === 201, `mesa criada (HTTP ${t.statusCode}: ${t.body.slice(0, 120)})`);
      tableId = (JSON.parse(t.body) as { table: { id: string } }).table.id;
      const o = await manual({ type: "MESA", tableId, customerName: "Maria Souza", customerPhone: "21988887777" });
      await move(o.id, "EM_PREPARO");
      return `Pedido ${o.code}: lançado na mesa 5 → preparo.`;
    }, []);
    await step("Cliente pede pelo QR da mesa 5 (deixando o telefone para promoções) e a loja aceita", async () => {
      const { qrToken } = await prisma.table.findUniqueOrThrow({ where: { id: tableId }, select: { qrToken: true } });
      const r = await app.inject({ method: "POST", url: `/stores/${slug}/tables/${qrToken}/orders`, payload: { items: [{ productId, quantity: 1 }], customerName: "Maria", customerPhone: "(21) 98888-7777" } });
      check(r.statusCode === 201, `pedido pelo QR (HTTP ${r.statusCode}: ${r.body.slice(0, 120)})`);
      const o = JSON.parse(r.body) as { orderId: string; code: string };
      await move(o.orderId, "CONFIRMADO");
      return `Pedido ${o.code}: feito pelo QR da mesa → aceito.`;
    }, []);

    log("## 12. Modo teste desligado e desconexão");
    log("");
    await step("Dono desliga o modo teste e o contato de fora escreve", async () => {
      const r = await send("PUT", "/api/store/whatsapp/bot/test-mode", { enabled: false, numbers: [] });
      return `Modo teste: HTTP ${r.statusCode}. Webhook HTTP ${(await webhook(ESTRANHO)).statusCode}.`;
    }, [[ESTRANHO, "Seja bem-vindo(a) à Pizzaria Teste"]]);
    await step("Dono clica em Desconectar", async () => {
      const r = await send("POST", "/api/store/whatsapp/bot/disconnect");
      const b = JSON.parse((await get("/api/store/whatsapp/bot")).body);
      check(r.statusCode === 200 && b.connection.state === "close", "painel mostra desconectado");
      return `HTTP ${r.statusCode}: ${r.body}. Painel mostra conexão: ${b.connection.state}.`;
    }, []);
    await step("Com o número desconectado, o João faz um pedido", async () => {
      const o = await order({ type: "BALCAO", customerName: "João Pedro", customerPhone: "21955554444" });
      await settle();
      const row = await queueRow(o.id);
      check(row?.status === "PENDING" && row.attempts === 1, "mensagem espera a loja reconectar");
      return `Pedido ${o.code} criado. Fila: ${row?.status}, tentativas ${row?.attempts}, "${row?.lastError}".`;
    }, []);

    log("## Divergências");
    log("");
    log(problems.length ? problems.map((p) => `- ${p}`).join("\n") : "- Nenhuma: cada passo entregou exatamente o esperado.");
    expect(problems).toEqual([]);
  }, 180_000);
});
