import { prisma } from "@meucardapio/db";
import { getSubscriptionView, hasFeature } from "../../lib/subscription";
import { evolutionConfig, getEvolutionConnectionState, WHATSAPP_WEBHOOK_HEADER, whatsappInstanceOf, whatsappNumber } from "./evolution";

// API-41: estado e ações do Robô de WhatsApp para o painel do lojista (um serviço, uma fonte de verdade).
// Nada aqui escreve no banco nem lança: é o retrato de pareamento + o envio de teste. A criação da
// instância (QR Code) fica na etapa de conexão (provisionInstance), não na leitura de status.
export type BotConnectionState = "open" | "close" | "connecting" | null;

export type BotStatus = {
  feature: { available: boolean };
  serverConfigured: boolean;
  provisionable: boolean;
  instanceName: string;
  pairing: { url: string | null; headerName: string; token: string | null };
  connection: { state: BotConnectionState; number: string | null };
};

/** Origem pública da API (a URL do webhook que o lojista aponta na instância dele). Sem env, null. */
function publicApiOrigin(): string | null {
  const raw = (process.env.PUBLIC_API_URL ?? "").trim().replace(/\/+$/, "");
  return raw || null;
}

export async function getBotStatus(storeId: string): Promise<BotStatus> {
  const [store, view] = await Promise.all([
    prisma.store.findUnique({ where: { id: storeId }, select: { slug: true, whatsapp: true } }),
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
  };
}

/** Texto FIXO do teste de envio (mesma convenção das mensagens do robô: pt-BR, sem emoji). */
export function botTestMessage(storeName: string): string {
  return `Olá! Este é um teste do robô de WhatsApp da ${storeName}. Se você recebeu esta mensagem, o robô está funcionando.`;
}
