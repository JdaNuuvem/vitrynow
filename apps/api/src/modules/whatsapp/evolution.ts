import { timingSafeEqual } from "node:crypto";

// API-41 / ADR-0006 v2: provedor de WhatsApp da loja via Evolution API. UMA instância Evolution por
// loja, batizada com o SLUG da loja (`whatsappInstanceOf`). Sem EVOLUTION_API_URL + EVOLUTION_API_KEY
// o robô roda em modo fake (a mensagem só vai para o log), como os outros provedores sem credencial
// (Resend, DISH3D): o resto do fluxo funciona e é testável sem rede.

const SEND_TIMEOUT_MS = 10_000;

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

export function whatsappInstanceOf(storeSlug: string): string {
  return storeSlug;
}

/** Só os dígitos, normalizados para o formato que a Evolution espera (DDI + DDD + número). null = número não utilizável. */
export function whatsappNumber(raw: string | null | undefined): string | null {
  const digits = (raw ?? "").replace(/\D/g, "");
  if ((digits.length === 10 || digits.length === 11) && !digits.startsWith("55")) return `55${digits}`;
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) return digits;
  return null;
}

/** Comparação em tempo constante do token do webhook (o token viaja na URL do Evolution: não vaza por divergência instantânea). */
export function webhookTokenMatches(provided: unknown, token: string): boolean {
  if (typeof provided !== "string" || !token) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(token, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Estado da instância na Evolution (para a tela do painel). `null` = sem configuração, instância inexistente ou indisponível. NUNCA lança. */
export async function getEvolutionConnectionState(instance: string): Promise<"open" | "close" | "connecting" | null> {
  const cfg = evolutionConfig();
  if (!cfg) return null;
  const url =
    cfg.version === "v1"
      ? `${cfg.baseUrl}/instance/state/${encodeURIComponent(instance)}`
      : `${cfg.baseUrl}/evolution/v2/instance/connectionState/${encodeURIComponent(instance)}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
    const response = await fetch(url, { headers: { apikey: cfg.apiKey }, signal: controller.signal });
    clearTimeout(timer);
    if (!response.ok) return null; // instância ainda não criada (404) ou instância indisponível
    const payload = (await response.json()) as { state?: unknown };
    const state = typeof payload.state === "string" ? payload.state.toLowerCase() : "";
    return state === "open" || state === "close" || state === "connecting" ? state : null;
  } catch {
    return null;
  }
}

/** Abre a conexão da instância (se existe) só para descobrir se já está aberta. `false` = sem configuração, instância
 * inexistente ou indisponível. NUNCA lança. Usado para NÃO tentar recriar uma instância que já está aberta. */
async function evolutionInstanceIsOpen(instance: string): Promise<boolean> {
  const cfg = evolutionConfig();
  if (!cfg) return false;
  const url =
    cfg.version === "v1"
      ? `${cfg.baseUrl}/instance/connect/${encodeURIComponent(instance)}`
      : `${cfg.baseUrl}/evolution/v2/instance/connect/${encodeURIComponent(instance)}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
    const response = await fetch(url, { headers: { apikey: cfg.apiKey }, signal: controller.signal });
    clearTimeout(timer);
    if (!response.ok) return false;
    const payload = (await response.json()) as { statusCode?: unknown };
    const status = typeof payload.statusCode === "string" ? payload.statusCode : "";
    return status.toLowerCase() === "success";
  } catch {
    return false;
  }
}

/**
 * Cria a instância e busca o QR Code para parear na tela do painel (API-41). Uma chamada só ao caller; nunca lança.
 * `status: "unavailable"` = servidor sem Evolution, rede falhou ou instância ainda indisponível (o painel mostra aviso).
 * `status: "connected"` = já está aberto (sem QR, o painel mostra conectado). `qrcode` vem em base64 (sem prefixo data:).
 */
export async function provisionEvolutionQrCode(
  instance: string,
): Promise<{ qrcode: string | null; pairingCode: string | null; status: "qrcode" | "pairingcode" | "scanned" | "connected" | "timedout" | "unavailable" }> {
  const cfg = evolutionConfig();
  if (!cfg) return { qrcode: null, pairingCode: null, status: "unavailable" };

  // Se já está aberta não recria: o connect abaixo só leria o estado atual (e recriar pode derrubar uma sessão ativa).
  if (!(await evolutionInstanceIsOpen(instance))) {
    const createUrl =
      cfg.version === "v1"
        ? `${cfg.baseUrl}/instance/create/${encodeURIComponent(instance)}`
        : `${cfg.baseUrl}/evolution/v2/instance/create/${encodeURIComponent(instance)}`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
      await fetch(createUrl, {
        method: "POST",
        headers: { apikey: cfg.apiKey, "content-type": "application/json" },
        body: JSON.stringify(cfg.version === "v1" ? { qrcode: true } : { qrcode: true, token: cfg.webhookToken || undefined }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      // instância já criada (4xx) é ok: quem dá o QR é o conect abaixo.
    } catch {
      // rede caiu: segue tentando ler o QR; se também falhar, vira "unavailable".
    }
  }

  const url =
    cfg.version === "v1"
      ? `${cfg.baseUrl}/instance/connect/${encodeURIComponent(instance)}`
      : `${cfg.baseUrl}/evolution/v2/instance/connect/${encodeURIComponent(instance)}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
    const response = await fetch(url, { headers: { apikey: cfg.apiKey }, signal: controller.signal });
    clearTimeout(timer);
    if (!response.ok) return { qrcode: null, pairingCode: null, status: "unavailable" };
    const payload = (await response.json()) as Record<string, unknown>;
    const qrcode = typeof payload.qrcode === "string" && payload.qrcode ? payload.qrcode : null;
    const pairingCode = typeof payload.pairingCode === "string" && payload.pairingCode ? payload.pairingCode : null;
    const rawStatus = typeof payload.statusCode === "string" ? payload.statusCode.toLowerCase() : "";
    const status: "qrcode" | "pairingcode" | "scanned" | "connected" | "timedout" | "unavailable" =
      rawStatus === "qrcode" || rawStatus === "pairingcode" || rawStatus === "scanned" || rawStatus === "timedout" || rawStatus === "success"
        ? rawStatus === "success"
          ? "connected"
          : rawStatus
        : qrcode || pairingCode
          ? "qrcode"
          : "unavailable";
    return { qrcode, pairingCode, status };
  } catch {
    return { qrcode: null, pairingCode: null, status: "unavailable" };
  }
}

/**
 * Envia um texto por instância. NUNCA lança: falha vira log + `{ ok: false }` (o robô nunca atrasa nem
 * derruba o fluxo do pedido). Em modo fake (sem configuração) também não lança — só loga.
 */
export async function sendEvolutionText(input: { instance: string; to: string; text: string }): Promise<{ ok: boolean }> {
  const cfg = evolutionConfig();
  const preview = input.text.split("\n")[0].slice(0, 80);
  if (!cfg) {
    console.warn(`[whatsapp] Evolution não configurada: mensagem para ${input.to} (instância ${input.instance}) ficou só no log: ${preview}`);
    return { ok: false };
  }
  const url =
    cfg.version === "v1"
      ? `${cfg.baseUrl}/message/sendText/${encodeURIComponent(input.instance)}/${input.to}`
      : `${cfg.baseUrl}/evolution/v2/message/sendText/${encodeURIComponent(input.instance)}/${input.to}`;
  const body = cfg.version === "v1" ? { text: input.text } : { text: { text: input.text } };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
    const response = await fetch(url, {
      method: "POST",
      headers: { apikey: cfg.apiKey, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!response.ok) {
      console.error(`[whatsapp] Evolution respondeu ${response.status} ao enviar para ${input.to} (instância ${input.instance})`);
      return { ok: false };
    }
    return { ok: true };
  } catch (error) {
    console.error(`[whatsapp] falha ao chamar a Evolution (instância ${input.instance}, destino ${input.to}):`, error instanceof Error ? error.message : String(error));
    return { ok: false };
  }
}
