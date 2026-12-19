import { prisma } from "@meucardapio/db";
import { getSubscriptionView, hasFeature } from "../../lib/subscription";
import { isPrivacySaltConfigured } from "../privacy/doNotContact";
import { evolutionConfig, getEvolutionConnectionState, getEvolutionInstanceInfo, provisionEvolutionQrCode, whatsappInstanceOf, whatsappNumber } from "./evolution";

// API-41: estado e ações do Robô de WhatsApp para o painel do lojista (um serviço, uma fonte de verdade).
// Nada aqui escreve no banco nem lança: é o retrato de pareamento, o gatilho da conexão (QR Code) e o envio
// de teste. provisionInstance só fala com a Evolution (cria a instância + devolve o QR) e não persiste nada.
export type BotConnectionState = "open" | "close" | "connecting" | null;

// SEGURANÇA (18/12/2026): o retrato NÃO leva mais o token do webhook (EVOLUTION_WEBHOOK_TOKEN é UM segredo da plataforma inteira:
// quem o tivesse forjaria "mensagens recebidas" em nome de qualquer loja) nem a URL/instruções de pareamento manual: a instância é
// criada e apontada pela própria API no Conectar.
export type BotStatus = {
  feature: { available: boolean };
  serverConfigured: boolean;
  provisionable: boolean;
  instanceName: string;
  connection: {
    state: BotConnectionState;
    /** WhatsApp cadastrado em Minha loja (o que o cliente vê no cardápio). */
    number: string | null;
    /** Quem está de fato conectado ao robô (só com a sessão aberta). */
    connectedNumber: string | null;
    profileName: string | null;
    /** Conectado com OUTRO número que o cadastrado: o cliente manda mensagem para um e o robô responde de outro. null = não dá para saber. */
    sameNumber: boolean | null;
  };
  testMode: { enabled: boolean; numbers: string[] };
};

export async function getBotStatus(storeId: string): Promise<BotStatus> {
  const [store, view] = await Promise.all([
    prisma.store.findUnique({ where: { id: storeId }, select: { slug: true, whatsapp: true, whatsappBotTestMode: true, whatsappBotTestNumbers: true } }),
    getSubscriptionView(storeId),
  ]);
  const cfg = evolutionConfig();
  // Sem o sal da lista de "não contatar" nenhuma mensagem sai (canNotify falha fechado): não é um servidor pronto, mesmo com a Evolution no ar.
  const ready = cfg !== null && isPrivacySaltConfigured();
  const number = store?.whatsapp ? whatsappNumber(store.whatsapp) : null;
  const instanceName = store?.slug ?? "";
  // Estado ao vivo só faz sentido com a Evolution configurada e a loja existente; senão null (não cai em rede).
  const state = cfg && store ? await getEvolutionConnectionState(whatsappInstanceOf(instanceName)) : null;
  // Só com a sessão aberta vale perguntar QUEM está conectado (uma chamada a mais; falha não derruba o retrato).
  const info = state === "open" ? await getEvolutionInstanceInfo(whatsappInstanceOf(instanceName)) : null;
  const connectedNumber = info?.ownerNumber ?? null;
  return {
    feature: { available: hasFeature(view, "whatsapp_auto") },
    serverConfigured: ready,
    provisionable: ready && instanceName.length > 0,
    instanceName,
    connection: {
      state,
      number,
      connectedNumber,
      profileName: info?.profileName ?? null,
      sameNumber: connectedNumber && number ? connectedNumber === number : null,
    },
    testMode: { enabled: store?.whatsappBotTestMode ?? true, numbers: store?.whatsappBotTestNumbers ?? [] },
  };
}

/** Texto FIXO do teste de envio (mesma convenção das mensagens do robô: pt-BR, sem emoji). */
export function botTestMessage(storeName: string): string {
  return `Olá! Este é um teste do robô de WhatsApp da ${storeName}. Se você recebeu esta mensagem, o robô está funcionando.`;
}

// — Conexão / pareamento (etapa do QR Code, API-41) —
export type BotConnectStatus = "qrcode" | "pairingcode" | "scanned" | "connected" | "timedout" | "unavailable" | "no_number";
/** "qrcode" = escanear com outro aparelho; "code" = código de 8 caracteres no MESMO celular do WhatsApp (usa o número de Minha loja). */
export type BotConnectMethod = "qrcode" | "code";

export type BotConnect = {
  instanceName: string;
  qrcode: string | null; // base64, sem prefixo data: (o painel monta data:image/png;base64,<qrcode>)
  pairingCode: string | null;
  status: BotConnectStatus;
};

/** O connect da Evolution pode devolver "connected" (aberto) sem QR, ou um status desconhecido. Normaliza para o nosso vocabulário. */
function mapEvolutionConnectStatus(status: BotConnectStatus, hasCode: boolean): BotConnectStatus {
  if (!hasCode && status !== "connected") return "unavailable";
  return status;
}

/**
 * Prepara a instância da loja na Evolution e devolve o QR Code (ou o estado de conexão) para a tela do painel.
 * Nunca lança: falha vira `status: "unavailable"` (o painel mostra aviso e deixa tentar de novo). Se já está
 * aberta, não recria a instância — só relê o estado. A criação/leitura é sempre por SLUG da loja.
 */
export async function provisionInstance(storeId: string, method: BotConnectMethod = "qrcode"): Promise<BotConnect> {
  const store = await prisma.store.findUnique({ where: { id: storeId }, select: { slug: true, whatsapp: true } });
  const instanceName = store?.slug ?? "";
  if (!instanceName || !evolutionConfig()) return { instanceName, qrcode: null, pairingCode: null, status: "unavailable" };
  // O código de pareamento sai para o número de Minha loja: é ele que o cliente vê no cardápio (conectar outro número confunde).
  const number = method === "code" ? whatsappNumber(store?.whatsapp) : null;
  if (method === "code" && !number) return { instanceName, qrcode: null, pairingCode: null, status: "no_number" };
  const result = await provisionEvolutionQrCode(whatsappInstanceOf(instanceName), { number });
  const pairingCode = method === "code" ? result.pairingCode : null;
  const hasCode = method === "code" ? pairingCode !== null : result.qrcode !== null;
  return { instanceName, qrcode: result.qrcode, pairingCode, status: mapEvolutionConnectStatus(result.status, hasCode) };
}
