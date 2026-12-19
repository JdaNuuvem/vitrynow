import { prisma } from "@meucardapio/db";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { clientIpOf, SERVICE_RATE_MAX } from "../../lib/clientIp";
import { clientKey } from "../../lib/clientKey";
import { logAudit } from "../../lib/audit";
import { limited, tooMany } from "../../lib/slidingLimit";
import { requireFeature } from "../../lib/subscription";
import { deleteEvolutionInstance, evolutionConfig, getEvolutionConnectionState, logoutEvolutionInstance, numberFromJid, sendEvolutionText, WHATSAPP_WEBHOOK_HEADER, whatsappInstanceOf, whatsappNumber, webhookTokenMatches } from "./evolution";
import { handleCustomerMessage, handleStoreMessage } from "./notifications";
import { recordDirectSend } from "./outbox";
import { botTestMessage, getBotStatus, provisionInstance } from "./bot";
import { messagesView, TemplateInputError, updateGreetingInterval, updateTemplate } from "./whatsappSettings";
import { TEMPLATE_KINDS } from "./whatsappTemplates";

// API-41: webhook do Evolution (mensagem recebida ⇒ primeira mensagem com o cardápio da loja).
// O Evolution POSTA para cá em TUDO que acontece na instância (qrcode, status, conexões…): só `messages.upsert`
// interessa e o resto é 204 sem custo. Sem `EVOLUTION_WEBHOOK_TOKEN` configurado o recurso está desligado
// (204 silencioso); token divergente ⇒ 401 (nunca processar corpo de quem não é o nosso Evolution).

// LIMITE DO WEBHOOK: a Evolution é UM contêiner, ou seja, um IP só para as mensagens de TODAS as lojas. Por isso quem traz o token certo
// não conta por IP: tem um teto alto da plataforma e, dentro da rota, um teto POR LOJA (uma loja movimentada não atrasa as outras).
// Sem o token (ou com token errado) segue o limite baixo por IP. Estourou ⇒ 429, e a Evolution tenta de novo sozinha, com espera.
const UNTRUSTED_WEBHOOK_MAX = 60; // req/min por IP
export const STORE_WEBHOOK_MAX = 120; // mensagens/min por loja
const TRUSTED_WEBHOOK_KEY = "whatsapp-webhook:evolution";

/** Mensagem do cliente mais velha que isto não recebe saudação: ao reconectar (celular sem internet, número desconectado), o WhatsApp
 * entrega de uma vez tudo o que ficou para trás, e o robô não pode responder em massa a conversas de horas atrás. */
export const CUSTOMER_MESSAGE_MAX_AGE_MS = 30 * 60_000;
/** Chegam como "mensagem", mas ninguém escreveu: reação, voto em enquete e avisos internos do WhatsApp. */
const NOT_SPOKEN = new Set(["reactionMessage", "encReactionMessage", "pollUpdateMessage", "protocolMessage", "senderKeyDistributionMessage", "keepInChatMessage", "pinInChatMessage"]);

/** Hora da mensagem (a Evolution manda segundos). Sem hora legível, ou no futuro, vale agora. */
function messageTime(raw: unknown, now: Date): Date {
  const seconds = typeof raw === "number" || typeof raw === "string" ? Number(raw) : Number.NaN;
  return Number.isFinite(seconds) && seconds > 0 && seconds * 1000 < now.getTime() ? new Date(seconds * 1000) : now;
}

function webhookRateKey(request: FastifyRequest): string {
  const cfg = evolutionConfig();
  if (cfg && webhookTokenMatches(request.headers[WHATSAPP_WEBHOOK_HEADER], cfg.webhookToken)) return TRUSTED_WEBHOOK_KEY;
  return "whatsapp-webhook:ip:" + clientKey(clientIpOf(request));
}

const WhatsAppWebhookRoutes: FastifyPluginAsync = async (app) => {
  app.post(
    "/api/whatsapp/webhook",
    {
      bodyLimit: 2 * 1024 * 1024, // eventos de mídia trazem base64 no payload; ninguém aqui precisa dele
      config: {
        rateLimit: {
          max: (_request: FastifyRequest, key: string) => (key === TRUSTED_WEBHOOK_KEY ? SERVICE_RATE_MAX : UNTRUSTED_WEBHOOK_MAX),
          timeWindow: "1 minute",
          keyGenerator: webhookRateKey,
        },
      },
    },
    async (request, reply) => {
      const cfg = evolutionConfig();
      if (!cfg) return reply.code(204).send(); // modo fake: nada para autenticar
      if (!webhookTokenMatches(request.headers[WHATSAPP_WEBHOOK_HEADER], cfg.webhookToken)) {
        return reply.code(401).send({ error: "Token do webhook inválido.", code: "WEBHOOK_TOKEN_INVALID" });
      }
      const body = request.body as Record<string, unknown> | undefined;
      const event = typeof body?.event === "string" ? body.event.toLowerCase().replace(/[-_]/g, ".") : "";
      if (event !== "messages.upsert" || typeof body?.data !== "object" || body.data === null) return reply.code(204).send();
      const data = body.data as Record<string, unknown>;
      const key = (typeof data.key === "object" && data.key !== null ? data.key : {}) as Record<string, unknown>;
      // v2 manda o nome da instância na raiz do evento; versões antigas, dentro de data.
      const instance = typeof body.instance === "string" ? body.instance : data.instance;
      // Contas novas chegam como "@lid" (id anônimo): o número real vem em remoteJidAlt/senderPn. Grupo nunca.
      if (typeof key.remoteJid === "string" && /@(g\.us|broadcast|newsletter)$/.test(key.remoteJid)) return reply.code(204).send();
      if (typeof data.messageType === "string" && NOT_SPOKEN.has(data.messageType)) return reply.code(204).send();
      const remoteJid = [key.remoteJid, key.remoteJidAlt, key.senderPn].find((jid): jid is string => typeof jid === "string" && jid.endsWith("@s.whatsapp.net"));
      if (typeof instance !== "string" || !remoteJid) return reply.code(204).send();
      // A instância do Evolution é o SLUG da loja (whatsappInstanceOf): não existe loja com esse slug ⇒ não é nosso.
      const store = await prisma.store.findUnique({ where: { slug: instance }, select: { id: true } });
      if (!store) return reply.code(204).send();
      if (limited(`whatsapp-webhook:store:${store.id}`, STORE_WEBHOOK_MAX)) return tooMany(reply);
      const to = numberFromJid(remoteJid);
      if (!to) return reply.code(204).send();
      // fromMe = saiu do número da loja: eco do robô (ignora) ou a equipe atendendo (o robô fica quieto com o cliente).
      const now = new Date();
      const at = messageTime(data.messageTimestamp, now);
      if (key.fromMe === true) void handleStoreMessage(store.id, to, typeof key.id === "string" ? key.id : null, at);
      else if (now.getTime() - at.getTime() <= CUSTOMER_MESSAGE_MAX_AGE_MS) void handleCustomerMessage(store.id, to);
      return reply.code(204).send();
    },
  );

  // Estado do robô para o painel do lojista: leitura, qualquer membro autenticado da loja.
  app.get("/api/store/whatsapp/bot", { preHandler: app.requirePanelAuth }, async (request) => {
    const { storeId } = request.user;
    return getBotStatus(storeId);
  });

  // Teste de envio: só o dono, com o recurso no plano, para um número que ele informa. Rate limit baixo:
  // é um gatilho manual, não um canal do cliente. Nunca deixa o painel cair por causa da Evolution.
  app.post(
    "/api/store/whatsapp/bot/test",
    {
      preHandler: [app.requirePanelAuth, app.requireOwner, requireFeature("whatsapp_auto")],
      config: { rateLimit: { max: 5, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      const storeId = request.user.storeId;
      const body = request.body as Record<string, unknown> | undefined;
      const to = whatsappNumber(typeof body?.to === "string" ? body.to : null);
      if (!to) return reply.code(400).send({ error: "Informe um número de WhatsApp válido com DDI e DDD, ex. 5521999999999." });
      const store = await prisma.store.findUnique({ where: { id: storeId }, select: { name: true, slug: true } });
      if (!store) return reply.code(404).send({ error: "Loja não encontrada." });
      if (!evolutionConfig()) return reply.code(503).send({ error: "O robô de WhatsApp ainda não foi configurado no servidor." });
      const text = botTestMessage(store.name);
      const result = await sendEvolutionText({ instance: whatsappInstanceOf(store.slug), to, text });
      if (result.notOnWhatsApp) return reply.code(400).send({ error: "Este número não tem WhatsApp. Confira o DDD e os dígitos.", code: "WHATSAPP_NUMBER_NOT_FOUND" });
      if (!result.ok) return reply.code(502).send({ error: "Não foi possível enviar agora. Tente de novo." });
      // O eco do teste não pode contar como a equipe respondendo (o robô ficaria mudo com esse número por 2 h).
      await recordDirectSend(prisma, { storeId, to, text, providerMessageId: result.providerMessageId ?? null });
      return { sent: true };
    },
  );

  // Parear/conectar o robô: só o dono, com o recurso no plano. Cria a instância Evolution (batizada pelo slug) e devolve o QR Code
  // ou, com `method: "code"`, o CÓDIGO DE PAREAMENTO para o número de Minha loja (quem abre o painel no mesmo celular do WhatsApp).
  // A tela chama de novo a cada ~30 s enquanto espera (o QR do WhatsApp vence em segundos): por isso 10/min. Já conectado, não
  // recria nada. Nunca deixa o painel cair por causa da Evolution (falha vira 502 simples).
  app.post(
    "/api/store/whatsapp/bot/connect",
    {
      preHandler: [app.requirePanelAuth, app.requireOwner, requireFeature("whatsapp_auto")],
      config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      const storeId = request.user.storeId;
      const raw = (request.body as Record<string, unknown> | undefined)?.method;
      if (raw !== undefined && raw !== "qrcode" && raw !== "code") return reply.code(400).send({ error: "Escolha conectar por QR Code ou por código." });
      if (!evolutionConfig()) return reply.code(503).send({ error: "O robô de WhatsApp ainda não foi configurado no servidor." });
      const result = await provisionInstance(storeId, raw ?? "qrcode");
      if (result.status === "no_number") return reply.code(400).send({ error: "Cadastre o WhatsApp da loja em Minha loja para receber o código de conexão." });
      if (result.status === "unavailable") return reply.code(502).send({ error: "Não foi possível preparar a conexão agora. Tente de novo." });
      return result;
    },
  );

  // Modo teste: ligado, o robô só fala com os números da lista (até 10). Só o dono; sem exigir o plano (é uma trava
  // de segurança, não um recurso). Números inválidos ⇒ 400 dizendo qual.
  app.put(
    "/api/store/whatsapp/bot/test-mode",
    { preHandler: [app.requirePanelAuth, app.requireOwner], config: { rateLimit: { max: 20, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const body = request.body as Record<string, unknown> | undefined;
      if (typeof body?.enabled !== "boolean" || !Array.isArray(body.numbers)) return reply.code(400).send({ error: "Envie se o modo teste está ligado e a lista de números." });
      if (body.numbers.length > 10) return reply.code(400).send({ error: "Use no máximo 10 números de teste." });
      const numbers: string[] = [];
      for (const raw of body.numbers) {
        const n = whatsappNumber(typeof raw === "string" ? raw : null);
        if (!n) return reply.code(400).send({ error: `Número inválido: ${String(raw).slice(0, 30)}. Use DDD e número, ex. 21999999999.` });
        if (!numbers.includes(n)) numbers.push(n);
      }
      if (body.enabled && numbers.length === 0) return reply.code(400).send({ error: "Com o modo teste ligado, informe pelo menos um número para receber as mensagens." });
      await prisma.store.update({ where: { id: request.user.storeId }, data: { whatsappBotTestMode: body.enabled, whatsappBotTestNumbers: numbers } });
      return { testMode: { enabled: body.enabled, numbers } };
    },
  );

  // Desconectar: só o dono. Faz logout da sessão na Evolution (o celular deixa de aparecer em "Aparelhos conectados" e o robô
  // para de responder e de avisar). Também CANCELA uma conexão em andamento (QR gerado e não escaneado). A instância fica, pronta
  // para um QR novo. `reset: true` = começar do zero: apaga a instância (sessão travada, número trocado no celular); o próximo
  // Conectar cria outra. Sem exigir o plano: quem rebaixou o plano precisa conseguir tirar o número do robô. Fica na Auditoria.
  app.post(
    "/api/store/whatsapp/bot/disconnect",
    { preHandler: [app.requirePanelAuth, app.requireOwner], config: { rateLimit: { max: 5, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const { storeId, userId } = request.user;
      const reset = (request.body as Record<string, unknown> | undefined)?.reset === true;
      const store = await prisma.store.findUnique({ where: { id: storeId }, select: { slug: true } });
      if (!store) return reply.code(404).send({ error: "Loja não encontrada." });
      if (!evolutionConfig()) return reply.code(503).send({ error: "O robô de WhatsApp ainda não foi configurado no servidor." });
      const instance = whatsappInstanceOf(store.slug);
      if (reset) {
        if (!(await deleteEvolutionInstance(instance))) return reply.code(502).send({ error: "Não foi possível reiniciar a conexão agora. Tente de novo." });
        await logAudit({ storeId, userId, action: "whatsapp.connection_reset", targetType: "Store", targetId: storeId });
        return { disconnected: true, reset: true };
      }
      const state = await getEvolutionConnectionState(instance);
      if (state === "close") return { disconnected: true }; // já estava desconectado
      // Estado desconhecido (null) = a instância não existe OU a Evolution não respondeu: só o logout diz qual dos dois. Antes a tela
      // dizia "desconectado" com a Evolution fora do ar e o número seguia conectado.
      if (!(await logoutEvolutionInstance(instance))) return reply.code(502).send({ error: "Não foi possível desconectar agora. Tente de novo." });
      if (state !== null) await logAudit({ storeId, userId, action: state === "open" ? "whatsapp.disconnected" : "whatsapp.connect_canceled", targetType: "Store", targetId: storeId });
      return { disconnected: true };
    },
  );
  // Personalização: as mensagens do robô, uma por gatilho (ligar/desligar, texto próprio, restaurar o padrão).
  app.get("/api/store/whatsapp/bot/messages", { preHandler: [app.requirePanelAuth, app.requireOwner] }, async (request) =>
    messagesView(prisma, request.user.storeId),
  );

  app.put(
    "/api/store/whatsapp/bot/messages/:kind",
    { preHandler: [app.requirePanelAuth, app.requireOwner], config: { rateLimit: { max: 30, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const { kind } = request.params as { kind: string };
      const found = TEMPLATE_KINDS.find((k) => k === kind);
      if (!found) return reply.code(404).send({ error: "Mensagem não encontrada." });
      const body = request.body as Record<string, unknown> | undefined;
      if (typeof body?.enabled !== "boolean" || !(body.text === null || typeof body.text === "string")) {
        return reply.code(400).send({ error: "Envie se a mensagem está ativa e o texto (ou nada, para usar o padrão)." });
      }
      try {
        await updateTemplate(prisma, { storeId: request.user.storeId, userId: request.user.userId }, found, { enabled: body.enabled, text: body.text as string | null });
      } catch (error) {
        if (error instanceof TemplateInputError) return reply.code(400).send({ error: error.message });
        throw error;
      }
      return messagesView(prisma, request.user.storeId);
    },
  );

  app.put(
    "/api/store/whatsapp/bot/greeting-interval",
    { preHandler: [app.requirePanelAuth, app.requireOwner], config: { rateLimit: { max: 20, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const minutes = (request.body as Record<string, unknown> | undefined)?.minutes;
      try {
        await updateGreetingInterval(prisma, { storeId: request.user.storeId, userId: request.user.userId }, typeof minutes === "number" ? minutes : Number.NaN);
      } catch (error) {
        if (error instanceof TemplateInputError) return reply.code(400).send({ error: error.message });
        throw error;
      }
      return messagesView(prisma, request.user.storeId);
    },
  );
};

export default WhatsAppWebhookRoutes;
