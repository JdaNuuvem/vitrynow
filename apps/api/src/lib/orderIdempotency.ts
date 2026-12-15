import { createHmac } from "node:crypto";
import { prisma } from "@meucardapio/db";
import { getJwtSecret } from "./securityConfig";
import { hashToken } from "./tokenHash";

// Idempotência da criação de pedido (RN-B2-10 no painel; S-05/C2 na vitrine). Fonte ÚNICA do formato da chave e da impressão digital do corpo.
// A chave identifica UMA tentativa de pedido (uma abertura do formulário / um "Finalizar"): mesma chave + mesmo corpo = o MESMO pedido de volta;
// mesma chave + corpo diferente = 409. Guardada em `Order.manualKey` (único por loja) e a impressão em `Order.manualBodyHash` (zerada pelo tech.cleanup).

export const IDEMPOTENCY_HEADER = "idempotency-key";
export const IDEMPOTENCY_KEY = /^[A-Za-z0-9._:-]{8,100}$/;

/** Lê a chave do cabeçalho: `undefined` = não veio; `null` = veio inválida (400). */
export function idempotencyKeyOf(headers: Record<string, unknown>): string | undefined | null {
  const raw = headers[IDEMPOTENCY_HEADER];
  if (raw === undefined) return undefined;
  return typeof raw === "string" && IDEMPOTENCY_KEY.test(raw) ? raw : null;
}

// Impressão digital CANÔNICA do corpo (chaves em ordem): mesmo conteúdo = mesma impressão, qualquer que seja a ordem dos campos.
const canonical = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(canonical).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(",")}}` : JSON.stringify(v) ?? "null";

const derivedKey = (purpose: string) => createHmac("sha256", getJwtSecret()).update(purpose).digest();

// HMAC com chave derivada do segredo do servidor (LGPD, Nightingale): o corpo tem nome, telefone e endereço do cliente; um SHA-256 puro de telefone se
// reverte por força bruta com o banco na mão. Com o segredo, o valor gravado não é reversível e não liga o pedido a um telefone conhecido.
// `purpose` separa os domínios (painel x vitrine): a mesma entrada nunca dá a mesma impressão em dois lugares.
export function orderBodyHash(purpose: "manual-order-body-v1" | "storefront-order-body-v1" | "table-order-body-v1", body: unknown): string {
  return createHmac("sha256", derivedKey(purpose)).update(canonical(body)).digest("hex");
}

/** Vitrine: a requisição é a REPETIÇÃO de um pedido que já existe nesta loja (mesma chave)? O portão de horário deixa passar: não é pedido novo. */
export async function isStorefrontReplay(storeId: string, headers: Record<string, unknown>): Promise<boolean> {
  const key = idempotencyKeyOf(headers);
  if (!key) return false;
  return (await prisma.order.count({ where: { storeId, manualKey: key, source: "CLIENTE" } })) > 0;
}

/**
 * Vitrine: o token de acompanhamento (NG-16) de um pedido criado COM chave é derivado do segredo + loja + chave, para que a repetição (a resposta se
 * perdeu na rede e o cliente reenviou) devolva o MESMO token sem guardá-lo em claro. Só quem tem a chave E o mesmo corpo recebe o token de volta.
 */
export function storefrontOrderToken(storeId: string, key: string): { token: string; hash: string } {
  const token = "mco_" + createHmac("sha256", derivedKey("storefront-order-token-v1")).update(`${storeId}:${key}`).digest("base64url");
  return { token, hash: hashToken(token) };
}

/**
 * Mesa (QR, A6): mesma ideia da vitrine. O token do pedido E o token do aparelho (quando o aparelho ainda não tinha um) são derivados do
 * segredo + loja + chave: a repetição devolve os MESMOS tokens sem guardá-los em claro.
 */
export function tableOrderTokens(storeId: string, key: string): { order: { token: string; hash: string }; device: { token: string; hash: string } } {
  const derive = (purpose: string) => createHmac("sha256", derivedKey(purpose)).update(`${storeId}:${key}`).digest("base64url");
  const order = "mco_" + derive("table-order-token-v1");
  const device = "mcd_" + derive("table-device-token-v1");
  return { order: { token: order, hash: hashToken(order) }, device: { token: device, hash: hashToken(device) } };
}
