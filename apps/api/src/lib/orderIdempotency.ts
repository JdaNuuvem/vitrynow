import { createHmac } from "node:crypto";
import { prisma, type OrderSource } from "@meucardapio/db";
import { getJwtSecret } from "./securityConfig";
import { hashToken } from "./tokenHash";

// Idempotência da criação de pedido (RN-B2-10 no painel; S-05/C2 na vitrine; P3 no QR da mesa). Fonte ÚNICA do formato da chave e da impressão digital do corpo.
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
// `purpose` separa os domínios (painel x vitrine x mesa): a mesma entrada nunca dá a mesma impressão em dois lugares.
export function orderBodyHash(purpose: "manual-order-body-v1" | "storefront-order-body-v1" | "table-order-body-v1", body: unknown): string {
  return createHmac("sha256", derivedKey(purpose)).update(canonical(body)).digest("hex");
}

/** Vitrine e QR da mesa: a requisição é a REPETIÇÃO de um pedido que já existe nesta loja (mesma chave, mesma origem)? O portão de horário deixa passar: não é pedido novo. */
export async function isPublicOrderReplay(storeId: string, source: OrderSource, headers: Record<string, unknown>): Promise<boolean> {
  const key = idempotencyKeyOf(headers);
  if (!key) return false;
  return (await prisma.order.count({ where: { storeId, manualKey: key, source } })) > 0;
}

// Token derivado do segredo + loja + chave (a chave é única por loja): a repetição recalcula o mesmo valor, nada fica guardado em claro.
const derivedToken = (prefix: "mco_" | "mcd_", purpose: string, storeId: string, key: string) => {
  const token = prefix + createHmac("sha256", derivedKey(purpose)).update(`${storeId}:${key}`).digest("base64url");
  return { token, hash: hashToken(token) };
};

/**
 * Vitrine: o token de acompanhamento (NG-16) de um pedido criado COM chave é derivado do segredo + loja + chave, para que a repetição (a resposta se
 * perdeu na rede e o cliente reenviou) devolva o MESMO token sem guardá-lo em claro. Só quem tem a chave E o mesmo corpo recebe o token de volta.
 */
export function storefrontOrderToken(storeId: string, key: string): { token: string; hash: string } {
  return derivedToken("mco_", "storefront-order-token-v1", storeId, key);
}

/**
 * QR da mesa (P3): o mesmo, para o token do pedido e para o token do APARELHO quando é o servidor que o emite (cliente sem `x-device-token`).
 * A repetição devolve os mesmos dois: sem o do aparelho, o cliente cuja resposta se perdeu não veria o pedido em "Minha mesa".
 * 32 bytes em base64url = 43 caracteres: o token do aparelho fica no formato que a rota aceita de volta.
 */
export function tableOrderTokens(storeId: string, key: string) {
  return { order: derivedToken("mco_", "table-order-token-v1", storeId, key), device: derivedToken("mcd_", "table-device-token-v1", storeId, key) };
}
