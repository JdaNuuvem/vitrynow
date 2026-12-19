import { timingSafeEqual } from "node:crypto";

// API-41 / ADR-0006 v2: provedor de WhatsApp da loja via Evolution API. UMA instância Evolution por
// loja, batizada com o SLUG da loja (`whatsappInstanceOf`). Sem EVOLUTION_API_URL + EVOLUTION_API_KEY
// o robô roda em modo fake (a mensagem só vai para o log), como os outros provedores sem credencial
// (Resend, DISH3D): o resto do fluxo funciona e é testável sem rede.

const DEFAULT_TIMEOUT_MS = 10_000;
/** O envio tem prazo maior: a Evolution confere o número e busca a prévia do link antes de mandar. Desistir cedo de um envio que
 * saiu vira nova tentativa, e o cliente recebe a mesma mensagem duas vezes. */
const SEND_TIMEOUT_MS = 30_000;

export const WHATSAPP_WEBHOOK_HEADER = "x-evolution-token";

export type EvolutionConfig = { baseUrl: string; apiKey: string; version: "v1" | "v2"; webhookToken: string };

/** Lê as variáveis a cada chamada (sem cache): teste troca o ambiente e o boot não congela valores. */
export function evolutionConfig(): EvolutionConfig | null {
  const baseUrl = (process.env.EVOLUTION_API_URL ?? "").trim().replace(/\/+$/, "");
  const apiKey = process.env.EVOLUTION_API_KEY ?? "";
  if (!baseUrl || !apiKey) return null;
  const rawVersion = (process.env.EVOLUTION_API_VERSION ?? "v2").trim().toLowerCase();
  return { baseUrl, apiKey, version: rawVersion === "v1" ? "v1" : "v2", webhookToken: process.env.EVOLUTION_WEBHOOK_TOKEN ?? "" };
}

/** URL que a Evolution chama a cada evento (só messages.upsert interessa). EVOLUTION_WEBHOOK_URL vence: no Docker a
 * Evolution enxerga a API pela rede interna, não pelo endereço público. Sem nenhuma das duas, null (não configura webhook). */
export function evolutionWebhookUrl(): string | null {
  const explicit = (process.env.EVOLUTION_WEBHOOK_URL ?? "").trim();
  if (explicit) return explicit;
  const origin = (process.env.PUBLIC_API_URL ?? "").trim().replace(/\/+$/, "");
  return origin ? `${origin}/api/whatsapp/webhook` : null;
}

export function whatsappInstanceOf(storeSlug: string): string {
  return storeSlug;
}

/**
 * Telefone do Brasil no formato único do robô: 55 + DDD + número. null = número não utilizável.
 * - 10/11 dígitos é sempre DDD + número, inclusive no DDD 55 (RS).
 * - Celular ganha o 9 da frente quando falta: fora de SP/RJ/ES (DDD 31+) o WhatsApp identifica muita conta SEM ele
 *   (553188887777) e o pedido traz COM ele (31 98888-7777). É a mesma pessoa: sem isso, a lista de teste, o "não contatar" e o
 *   silêncio depois da equipe não a reconhecem. Para enviar tanto faz: a Evolution acha a conta nos dois formatos.
 */
export function whatsappNumber(raw: string | null | undefined): string | null {
  const digits = (raw ?? "").replace(/\D/g, "");
  const hasCountry = (digits.length === 12 || digits.length === 13) && digits.startsWith("55");
  const national = hasCountry ? digits.slice(2) : digits;
  if (national.length !== 10 && national.length !== 11) return null;
  return `55${/^\d{2}[6-9]\d{7}$/.test(national) ? `${national.slice(0, 2)}9${national.slice(2)}` : national}`;
}

/** Número de um JID do WhatsApp (5521…@s.whatsapp.net). O JID SEMPRE traz o DDI: número de fora do Brasil fica como está (nunca ganha 55). */
export function numberFromJid(jid: string): string | null {
  const digits = jid.split("@")[0].split(":")[0].replace(/\D/g, "");
  if (digits.startsWith("55")) return digits.length === 12 || digits.length === 13 ? whatsappNumber(digits) : null;
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

/** Comparação em tempo constante do token do webhook (o token viaja na URL do Evolution: não vaza por divergência instantânea). */
export function webhookTokenMatches(provided: unknown, token: string): boolean {
  if (typeof provided !== "string" || !token) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(token, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

type ConnectStatus = "qrcode" | "pairingcode" | "scanned" | "connected" | "timedout" | "unavailable";

/** Uma chamada à Evolution com timeout. NUNCA lança: rede/timeout vira `null`; resposta não-JSON vira `{}`. */
async function evolutionFetch(
  cfg: EvolutionConfig,
  path: string,
  init: { method?: "GET" | "POST" | "DELETE"; body?: unknown; timeoutMs?: number } = {},
): Promise<{ status: number; json: Record<string, unknown> } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    const response = await fetch(`${cfg.baseUrl}${path}`, {
      method: init.method ?? "GET",
      headers: init.body === undefined ? { apikey: cfg.apiKey } : { apikey: cfg.apiKey, "content-type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: controller.signal,
    });
    const json = (await response.json().catch(() => ({}))) as unknown;
    return { status: response.status, json: typeof json === "object" && json !== null ? (json as Record<string, unknown>) : {} };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function stateOf(json: Record<string, unknown>): "open" | "close" | "connecting" | null {
  // v2: { instance: { instanceName, state } }; v1: { state } (ou { instance: { state } } conforme a versão).
  const nested = typeof json.instance === "object" && json.instance !== null ? (json.instance as Record<string, unknown>).state : undefined;
  const raw = typeof nested === "string" ? nested : typeof json.state === "string" ? json.state : "";
  const state = raw.toLowerCase();
  return state === "open" || state === "close" || state === "connecting" ? state : null;
}

/** Estado da instância na Evolution (para a tela do painel). `null` = sem configuração, instância inexistente ou indisponível. NUNCA lança. */
export async function getEvolutionConnectionState(instance: string): Promise<"open" | "close" | "connecting" | null> {
  const cfg = evolutionConfig();
  if (!cfg) return null;
  const path = cfg.version === "v1" ? `/instance/state/${encodeURIComponent(instance)}` : `/instance/connectionState/${encodeURIComponent(instance)}`;
  const res = await evolutionFetch(cfg, path);
  if (!res || res.status !== 200) return null; // instância ainda não criada (404) ou indisponível
  return stateOf(res.json);
}

export type EvolutionInstanceInfo = { state: "open" | "close" | "connecting" | null; ownerNumber: string | null; profileName: string | null };

/**
 * Quem está conectado na instância: o número (dono da sessão) e o nome do perfil, para o painel mostrar QUAL WhatsApp responde.
 * v2 devolve uma lista; o formato do item mudou entre versões ({ instance: { owner, profileName, status } } na 2.0 e
 * { name, ownerJid, profileName, connectionStatus } a partir da 2.1): lemos os dois. NUNCA lança; falha = null.
 */
export async function getEvolutionInstanceInfo(instance: string): Promise<EvolutionInstanceInfo | null> {
  const cfg = evolutionConfig();
  if (!cfg || cfg.version === "v1") return null;
  const res = await evolutionFetch(cfg, `/instance/fetchInstances?instanceName=${encodeURIComponent(instance)}`);
  if (!res || res.status !== 200) return null;
  const list: unknown[] = Array.isArray(res.json) ? (res.json as unknown[]) : [res.json];
  for (const raw of list) {
    if (typeof raw !== "object" || raw === null) continue;
    const outer = raw as Record<string, unknown>;
    const item = (typeof outer.instance === "object" && outer.instance !== null ? outer.instance : outer) as Record<string, unknown>;
    const name = typeof item.instanceName === "string" ? item.instanceName : typeof item.name === "string" ? item.name : null;
    if (name !== null && name !== instance) continue;
    const owner = typeof item.ownerJid === "string" ? item.ownerJid : typeof item.owner === "string" ? item.owner : "";
    const status = String(item.connectionStatus ?? item.status ?? "").toLowerCase();
    return {
      state: status === "open" || status === "close" || status === "connecting" ? status : null,
      ownerNumber: owner ? numberFromJid(owner) : null,
      profileName: typeof item.profileName === "string" && item.profileName.trim() ? item.profileName.trim().slice(0, 80) : null,
    };
  }
  return null;
}

/** Webhook da instância: só MESSAGES_UPSERT, com o nosso token no cabeçalho (o webhook recusa quem não traz). */
function webhookConfig(cfg: EvolutionConfig): Record<string, unknown> | null {
  const url = evolutionWebhookUrl();
  if (!url || !cfg.webhookToken) return null;
  return { enabled: true, url, byEvents: false, base64: false, headers: { [WHATSAPP_WEBHOOK_HEADER]: cfg.webhookToken }, events: ["MESSAGES_UPSERT"] };
}

/**
 * Cria a instância (se ainda não existe), garante o webhook e busca o QR Code para parear na tela do painel (API-41).
 * Nunca lança. `status: "unavailable"` = servidor sem Evolution, rede falhou ou instância indisponível (o painel mostra
 * aviso). `status: "connected"` = já está aberta (sem QR). `qrcode` vem em base64 SEM o prefixo data: (o painel monta).
 */
export async function provisionEvolutionQrCode(
  instance: string,
  options: { number?: string | null } = {},
): Promise<{ qrcode: string | null; pairingCode: string | null; status: ConnectStatus }> {
  const cfg = evolutionConfig();
  if (!cfg) return { qrcode: null, pairingCode: null, status: "unavailable" };
  const name = encodeURIComponent(instance);

  if (cfg.version === "v1") return provisionV1(cfg, name);

  // Já aberta: não recria nem pede QR (recriar derrubaria a sessão); só garante o webhook.
  const current = await evolutionFetch(cfg, `/instance/connectionState/${name}`);
  if (!current) return { qrcode: null, pairingCode: null, status: "unavailable" };
  const webhook = webhookConfig(cfg);
  if (current.status === 200 && stateOf(current.json) === "open") {
    if (webhook) await setWebhook(cfg, name, webhook);
    return { qrcode: null, pairingCode: null, status: "connected" };
  }
  if (current.status === 404) {
    // Sem qrcode: true a criação é instantânea (com ele a Evolution segura a resposta ~10 s gerando o QR); o QR
    // sai do connect abaixo. Nome repetido devolve 403 ("already in use"): corrida com outro clique, segue.
    const created = await evolutionFetch(cfg, "/instance/create", {
      method: "POST",
      body: { instanceName: instance, integration: "WHATSAPP-BAILEYS", groupsIgnore: true, ...(webhook ? { webhook } : {}) },
    });
    if (!created) return { qrcode: null, pairingCode: null, status: "unavailable" };
  } else if (webhook && !(await setWebhook(cfg, name, webhook))) {
    return { qrcode: null, pairingCode: null, status: "unavailable" }; // conectaria "surdo": envia, mas nunca ouve o cliente
  }

  // Com `number`, a Evolution devolve também o CÓDIGO DE PAREAMENTO (8 caracteres) para quem abre o painel no MESMO celular do
  // WhatsApp (não dá para escanear a própria tela): no app, Aparelhos conectados > Conectar com número de telefone.
  const connectPath = `/instance/connect/${name}${options.number ? `?number=${encodeURIComponent(options.number)}` : ""}`;
  // A sessão nova leva um instante para gerar o QR: o connect pode voltar { count: 0 } sem código. Tenta de novo.
  for (let attempt = 0; attempt < CONNECT_ATTEMPTS; attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, connectRetryMs()));
    const res = await evolutionFetch(cfg, connectPath, { timeoutMs: QR_TIMEOUT_MS });
    if (!res || res.status !== 200) return { qrcode: null, pairingCode: null, status: "unavailable" };
    if (stateOf(res.json) === "open") return { qrcode: null, pairingCode: null, status: "connected" };
    const qr = qrFrom(res.json);
    if (qr) return qr;
  }
  return { qrcode: null, pairingCode: null, status: "unavailable" };
}

async function setWebhook(cfg: EvolutionConfig, name: string, webhook: Record<string, unknown>): Promise<boolean> {
  const res = await evolutionFetch(cfg, `/webhook/set/${name}`, { method: "POST", body: { webhook } });
  const ok = res !== null && res.status >= 200 && res.status < 300;
  if (!ok) console.error(`[whatsapp] webhook da instância ${name} não foi gravado (${res ? res.status : "sem resposta"}): o robô não ouviria os clientes`);
  return ok;
}

const CONNECT_ATTEMPTS = 4;
/** Gerar o QR de uma sessão nova leva ~5 s na Evolution: o connect tem prazo próprio, maior que o do envio. */
const QR_TIMEOUT_MS = 20_000;
/** Pausa entre leituras do QR (os testes zeram por env para não esperar). */
function connectRetryMs(): number {
  const raw = Number(process.env.EVOLUTION_QR_RETRY_MS);
  return Number.isFinite(raw) && raw >= 0 ? raw : 800;
}

/** QR (base64 sem o prefixo data:) ou código de pareamento de uma resposta da Evolution; null se ainda não há. */
function qrFrom(value: unknown): { qrcode: string | null; pairingCode: string | null; status: ConnectStatus } | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  const base64 = typeof v.base64 === "string" ? v.base64.replace(/^data:image\/[a-z]+;base64,/i, "") : "";
  const pairingCode = typeof v.pairingCode === "string" && v.pairingCode ? v.pairingCode : null;
  if (base64) return { qrcode: base64, pairingCode, status: "qrcode" };
  if (pairingCode) return { qrcode: null, pairingCode, status: "pairingcode" };
  return null;
}

/** Evolution v1 (legado): cria pelo caminho com nome e lê o QR do connect. */
async function provisionV1(cfg: EvolutionConfig, name: string): Promise<{ qrcode: string | null; pairingCode: string | null; status: ConnectStatus }> {
  await evolutionFetch(cfg, `/instance/create/${name}`, { method: "POST", body: { qrcode: true } });
  const res = await evolutionFetch(cfg, `/instance/connect/${name}`);
  if (!res || res.status !== 200) return { qrcode: null, pairingCode: null, status: "unavailable" };
  const qrcode = typeof res.json.qrcode === "string" && res.json.qrcode ? res.json.qrcode : null;
  const pairingCode = typeof res.json.pairingCode === "string" && res.json.pairingCode ? res.json.pairingCode : null;
  const raw = typeof res.json.statusCode === "string" ? res.json.statusCode.toLowerCase() : "";
  if (raw === "success") return { qrcode: null, pairingCode: null, status: "connected" };
  if (raw === "qrcode" || raw === "pairingcode" || raw === "scanned" || raw === "timedout") return { qrcode, pairingCode, status: raw };
  return { qrcode, pairingCode, status: qrcode || pairingCode ? "qrcode" : "unavailable" };
}

/**
 * Apaga a instância na Evolution (o "começar do zero" quando a sessão travou: QR que não vence, número trocado no celular).
 * O próximo Conectar cria outra do zero. 404 conta como sucesso (já não existia). NUNCA lança.
 */
export async function deleteEvolutionInstance(instance: string): Promise<boolean> {
  const cfg = evolutionConfig();
  if (!cfg) return false;
  const res = await evolutionFetch(cfg, `/instance/delete/${encodeURIComponent(instance)}`, { method: "DELETE" });
  return res !== null && ((res.status >= 200 && res.status < 300) || res.status === 404);
}

/** Desconecta o número da loja (logout na Evolution). A instância fica, pronta para um QR novo. 400 ("não está conectada") e 404
 * (não existe) contam como sucesso: o fim desejado já vale. NUNCA lança. */
export async function logoutEvolutionInstance(instance: string): Promise<boolean> {
  const cfg = evolutionConfig();
  if (!cfg) return false;
  const res = await evolutionFetch(cfg, `/instance/logout/${encodeURIComponent(instance)}`, { method: "DELETE" });
  return res !== null && ((res.status >= 200 && res.status < 300) || res.status === 400 || res.status === 404);
}

/**
 * Envia um texto por instância. NUNCA lança: falha vira log + `{ ok: false }` (o robô nunca atrasa nem
 * derruba o fluxo do pedido). Em modo fake (sem configuração) também não lança — só loga.
 */
export async function sendEvolutionText(input: { instance: string; to: string; text: string }): Promise<{ ok: boolean; notOnWhatsApp?: boolean; providerMessageId?: string | null }> {
  const cfg = evolutionConfig();
  const preview = input.text.split("\n")[0].slice(0, 80);
  if (!cfg) {
    console.warn(`[whatsapp] Evolution não configurada: mensagem para ${input.to} (instância ${input.instance}) ficou só no log: ${preview}`);
    return { ok: false };
  }
  const name = encodeURIComponent(input.instance);
  const res =
    cfg.version === "v1"
      ? await evolutionFetch(cfg, `/message/sendText/${name}/${input.to}`, { method: "POST", body: { text: input.text }, timeoutMs: SEND_TIMEOUT_MS })
      : await evolutionFetch(cfg, `/message/sendText/${name}`, { method: "POST", body: { number: input.to, text: input.text }, timeoutMs: SEND_TIMEOUT_MS });
  if (!res) {
    console.error(`[whatsapp] falha ao chamar a Evolution (instância ${input.instance}, destino ${input.to})`);
    return { ok: false };
  }
  if (res.status < 200 || res.status >= 300) {
    // 400 com { exists: false }: o número não tem WhatsApp (não é falha do robô).
    const messages = (res.json.response as { message?: unknown } | undefined)?.message;
    const notOnWhatsApp = res.status === 400 && Array.isArray(messages) && messages.some((m) => typeof m === "object" && m !== null && (m as { exists?: unknown }).exists === false);
    console.error(`[whatsapp] Evolution respondeu ${res.status} ao enviar para ${input.to} (instância ${input.instance})${notOnWhatsApp ? ": número sem WhatsApp" : ""}`);
    return notOnWhatsApp ? { ok: false, notOnWhatsApp: true } : { ok: false };
  }
  const key = res.json.key as { id?: unknown } | undefined;
  return { ok: true, providerMessageId: typeof key?.id === "string" ? key.id : null };
}
