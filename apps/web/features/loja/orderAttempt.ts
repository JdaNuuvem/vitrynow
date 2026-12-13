// S-05/C2 (auditoria de pedidos): chave de idempotência do "Finalizar pedido". No 4G a resposta pode se perder DEPOIS de o pedido ser
// gravado; o "Tentar de novo" mandava um segundo pedido para a cozinha. Agora a mesma tentativa (mesmo conteúdo) reusa a chave e o
// servidor devolve o pedido já gravado. Resposta definitiva (sucesso ou recusa) encerra a tentativa; a próxima ganha chave nova.
export type OrderAttempt = { key: string; body: string };

export function newAttemptKey(): string {
  return "vitrine-" + Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(16).padStart(8, "0")).join("");
}

/** Mesmo conteúdo da tentativa anterior (ainda sem resposta definitiva) ⇒ a MESMA chave; conteúdo novo ⇒ chave nova. */
export function attemptFor(previous: OrderAttempt | null, body: string): OrderAttempt {
  return previous && previous.body === body ? previous : { key: newAttemptKey(), body };
}

/** Resultado desconhecido (rede caiu, servidor fora) ou o 1º envio ainda em andamento: o pedido pode existir, a chave continua. */
export function keepsAttempt(result: { ok: boolean; status?: number; code?: string }): boolean {
  if (result.ok) return false;
  if (result.code === "ORDER_IN_PROGRESS") return true;
  return !result.code && [0, 408, 502, 503, 504].includes(result.status ?? 0);
}
