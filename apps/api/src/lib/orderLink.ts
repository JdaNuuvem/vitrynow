import { decryptSecret, encryptSecret } from "./paymentCrypto";

// Link de acompanhamento do pedido que abre em QUALQUER celular (mandado pelo robô de WhatsApp). A chave do pedido
// continua conferida só pelo hash (publicTokenHash); aqui ela é guardada cifrada (AES-GCM, chave dos pagamentos, contexto
// loja + "order" + "publicToken") apenas para remontar o link depois. Sem a chave de cifra configurada, não há link:
// as mensagens tiram a linha do link (renderTemplate) e nada quebra.

const ctxFor = (storeId: string) => ({ storeId, provider: "order", field: "publicToken" });

/** Cifra a chave do pedido para gravar em Order.publicTokenEnc. null se a cifra não está configurada. Nunca lança. */
export function sealOrderToken(storeId: string, token: string): string | null {
  try {
    return encryptSecret(token, ctxFor(storeId));
  } catch {
    return null;
  }
}

/** Começo do endereço da página de acompanhamento (sem o id do pedido): também serve à prévia do painel. */
export function orderTrackingBaseUrl(slug: string): string {
  const origin = (process.env.WEB_ORIGIN ?? "http://localhost:3000").replace(/\/+$/, "");
  return `${origin}/loja/${encodeURIComponent(slug)}/pedido`;
}

/** URL pública do acompanhamento. A chave vai no fragmento (#): o navegador não a manda ao servidor nem a grava em log. */
export function orderTrackingUrl(input: { storeId: string; slug: string; orderId: string; publicTokenEnc: string | null }): string | null {
  if (!input.publicTokenEnc) return null;
  try {
    const token = decryptSecret(input.publicTokenEnc, ctxFor(input.storeId));
    return `${orderTrackingBaseUrl(input.slug)}/${encodeURIComponent(input.orderId)}#${token}`;
  } catch {
    return null;
  }
}
