import type { OrderType } from "@meucardapio/db";
import { serviceModesOf, type ServiceMode, type ServiceModeSwitches } from "@meucardapio/shared-types";
import { CodedError } from "../shared/errors";
import type { Entitlements } from "./subscription";

// MODALIDADES (docs/ANALISE-MODALIDADES.md): fonte ÚNICA de "a loja aceita pedido NOVO desta modalidade?". As rotas conferem
// antes, para recusar cedo; a criação do pedido (modules/orders/orders.create) confere SEMPRE, então rota nova não esquece.
// Só vale para pedido novo: o que já está aberto segue até o fim, e histórico, caixa e relatórios nunca filtram por aqui.

/** Colunas da loja que decidem as modalidades (para os `select` das rotas). */
export const SERVICE_MODE_SELECT = { deliveryEnabled: true, pickupEnabled: true, tableEnabled: true } as const;

const REFUSALS = {
  DELIVERY: { error: "Esta loja não está fazendo entregas no momento.", code: "DELIVERY_DISABLED" },
  PICKUP: { error: "Esta loja não está aceitando retirada no momento.", code: "PICKUP_DISABLED" },
  TABLE: { error: "Esta loja não está atendendo nas mesas no momento.", code: "TABLE_DISABLED" },
} as const satisfies Record<ServiceMode, { error: string; code: string }>;

/** Corpo da recusa (409) quando a modalidade está desligada; null = pode. `mode` null = pedido que não depende de modalidade. */
export function serviceModeRefusal(store: ServiceModeSwitches, mode: ServiceMode | null) {
  return mode === null || serviceModesOf(store).includes(mode) ? null : REFUSALS[mode];
}

/** O mesmo, como erro de domínio (dentro da transação que cria o pedido). */
export function assertServiceMode(store: ServiceModeSwitches, mode: ServiceMode | null): void {
  const refusal = serviceModeRefusal(store, mode);
  if (refusal) throw new CodedError(409, refusal.code, refusal.error);
}

// BALCAO no banco é duas coisas: RETIRADA (o cliente pede antes e vem buscar) e VENDA NO BALCÃO (o cliente está na loja).
// No painel, só telefone e WhatsApp são retirada; balcão, "outro" e sem canal são venda na loja (decisão do dono, 17/12/2026).
const PICKUP_CHANNELS: readonly string[] = ["TELEFONE", "WHATSAPP"];

/**
 * Modalidade que o pedido usa. null = não depende das chaves da loja: venda no balcão e pedido do iFood (já aceito e pago lá;
 * recusar aqui só o perderia).
 */
export function serviceModeOf(order: { origin: "STOREFRONT" | "TABLE" | "MANUAL" | "IFOOD"; type: OrderType; channel?: string | null }): ServiceMode | null {
  if (order.origin === "IFOOD") return null;
  if (order.type === "DELIVERY") return "DELIVERY";
  if (order.type === "MESA") return "TABLE";
  return order.origin === "MANUAL" && !PICKUP_CHANNELS.includes(order.channel ?? "") ? null : "PICKUP";
}

/**
 * O cliente pode pedir pelo QR da mesa? Modalidade Mesa + chave do QR + recurso `table_qr` do plano. Sem o recurso a resposta é a
 * mesma de QR desligado, sem citar plano (RN-A-02). Assinatura sem pedido público (Consulta) tem aviso próprio: aqui não interfere.
 */
export function qrOrderingActive(store: { tableEnabled: boolean; qrOrderingEnabled: boolean }, entitlements: Pick<Entitlements, "features" | "access">): boolean {
  return store.tableEnabled && store.qrOrderingEnabled && (!entitlements.access.publicOrders || entitlements.features.includes("table_qr"));
}
