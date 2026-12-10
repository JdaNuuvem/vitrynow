import { prisma } from "@meucardapio/db";
import { getSubscriptionView, hasFeature } from "../../lib/subscription";
import { evolutionConfig, getEvolutionConnectionState, provisionEvolutionQrCode, WHATSAPP_WEBHOOK_HEADER, whatsappInstanceOf, whatsappNumber } from "./evolution";

// API-41: estado e ações do Robô de WhatsApp para o painel do lojista (um serviço, uma fonte de verdade).
// Nada aqui escreve no banco nem lança: é o retrato de pareamento, o gatilho da conexão (QR Code) e o envio
// de teste. provisionInstance só fala com a Evolution (cria a instância + devolve o QR) e não persiste nada.
export type BotConnectionState = "open" | "close" | "connecting" | null;

export type BotStatus = {
  feature: { available: boolean };
  serverConfigured: boolean;
  provisionable: boolean;
  instanceName: string;
  pairing: { url: string | null; headerName: string; token: string | null };
  connection: { state: BotConnectionState; number: string | null };
  testMode: { enabled: boolean; numbers: string[] };
};

/** Origem pública da API (a URL do webhook que o lojista aponta na instância dele). Sem env, null. */
function publicApiOrigin(): string | null {
  const raw = (process.env.PUBLIC_API_URL ?? "").trim().replace(/\/+$/, "");
  return raw || null;
}

export async function getBotStatus(storeId: string): Promise<BotStatus> {
  const [store, view] = await Promise.all([
    prisma.store.findUnique({ where: { id: storeId }, select: { slug: true, whatsapp: true, whatsappBotTestMode: true, whatsappBotTestNumbers: true } }),
    getSubscriptionView(storeId),
  ]);
  const cfg = evolutionConfig();
  const number = store?.whatsapp ? whatsappNumber(store.whatsapp) : null;
  const instanceName = store?.slug ?? "";
  // Estado ao vivo só faz sentido com a Evolution configurada e a loja existente; senão null (não cai em rede).
  const state = cfg && store ? await getEvolutionConnectionState(whatsappInstanceOf(instanceName)) : null;
  const origin = publicApiOrigin();
  return {
    feature: { available: hasFeature(view, "whatsapp_auto") },
    serverConfigured: cfg !== null,
    provisionable: cfg !== null && instanceName.length > 0,
    instanceName,
    pairing: {
      url: origin ? `${origin}/api/whatsapp/webhook` : null,
      headerName: WHATSAPP_WEBHOOK_HEADER,
      token: cfg?.webhookToken ? cfg.webhookToken : null,
    },
    connection: { state, number },
    testMode: { enabled: store?.whatsappBotTestMode ?? true, numbers: store?.whatsappBotTestNumbers ?? [] },
  };
}

/** Texto FIXO do teste de envio (mesma convenção das mensagens do robô: pt-BR, sem emoji). */
export function botTestMessage(storeName: string): string {
  return `Olá! Este é um teste do robô de WhatsApp da ${storeName}. Se você recebeu esta mensagem, o robô está funcionando.`;
}

// — Conexão / pareamento (etapa do QR Code, API-41) —
export type BotConnectStatus = "qrcode" | "pairingcode" | "scanned" | "connected" | "timedout" | "unavailable";

export type BotConnect = {
  instanceName: string;
  qrcode: string | null; // base64, sem prefixo data: (o painel monta data:image/png;base64,<qrcode>)
  pairingCode: string | null;
  status: BotConnectStatus;
};

/** O connect da Evolution pode devolver "connected" (aberto) sem QR, ou um status desconhecido. Normaliza para o nosso vocabulário. */
function mapEvolutionConnectStatus(status: BotConnectStatus, hasQr: boolean): BotConnectStatus {
  if (!hasQr && status !== "connected") return "unavailable";
  return status;
}

/**
 * Prepara a instância da loja na Evolution e devolve o QR Code (ou o estado de conexão) para a tela do painel.
 * Nunca lança: falha vira `status: "unavailable"` (o painel mostra aviso e deixa tentar de novo). Se já está
 * aberta, não recria a instância — só relê o estado. A criação/leitura é sempre por SLUG da loja.
 */
export async function provisionInstance(storeId: string): Promise<BotConnect> {
  const store = await prisma.store.findUnique({ where: { id: storeId }, select: { slug: true } });
  const instanceName = store?.slug ?? "";
  if (!instanceName || !evolutionConfig()) return { instanceName, qrcode: null, pairingCode: null, status: "unavailable" };
  const result = await provisionEvolutionQrCode(whatsappInstanceOf(instanceName));
  return { instanceName, qrcode: result.qrcode, pairingCode: result.pairingCode, status: mapEvolutionConnectStatus(result.status, result.qrcode !== null) };
}
