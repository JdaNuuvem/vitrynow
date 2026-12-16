// S-05/C2 (auditoria de pedidos): chave de idempotência do "Finalizar pedido". No 4G a resposta pode se perder DEPOIS de o pedido ser
// gravado; o "Tentar de novo" mandava um segundo pedido para a cozinha. Agora a mesma tentativa (mesmo conteúdo) reusa a chave e o
// servidor devolve o pedido já gravado. Resposta definitiva (sucesso ou recusa) encerra a tentativa; a próxima ganha chave nova.
// P3 ("pedido nunca sai duas vezes"): a tentativa em aberto também fica no sessionStorage (por aba, some ao fechar), uma por loja na vitrine
// e uma por loja + mesa no QR, para sobreviver a recarregar a página depois de uma falha de rede. Só vão para lá a chave, uma impressão digital
// do conteúdo e a hora de início: nome, telefone, endereço e itens ficam em memória (como no balcão).
export type OrderAttempt = { key: string; fingerprint: string; startedAt: number };
/** Onde a tentativa vale: a vitrine da loja (`slug`) ou uma mesa do QR (`table` = token do QR). */
export type AttemptScope = { slug: string; table?: string };
type AttemptOrigin = "vitrine" | "mesa";

// A impressão digital do corpo no servidor é zerada depois de 24 h (tech.cleanup): passado isso a chave não confirma mais o pedido.
export const ATTEMPT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const KEY_FORMAT = /^(vitrine|mesa)-[0-9a-f]{32}$/; // o formato que newAttemptKey gera (aceito pela API)
const FINGERPRINT_FORMAT = /^[0-9a-f]{16}$/;

export function newAttemptKey(origin: AttemptOrigin = "vitrine"): string {
  return origin + "-" + Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(16).padStart(8, "0")).join("");
}

// Impressão digital do conteúdo (64 bits, cyrb53). Não é segurança: só responde "é o mesmo pedido?" sem guardar o pedido. Uma colisão daria a
// mesma chave a conteúdos diferentes e o servidor recusaria (409); nunca vira pedido duplicado.
function contentFingerprint(body: string): string {
  let h1 = 0xdeadbeef ^ body.length;
  let h2 = 0x41c6ce57 ^ body.length;
  for (let i = 0; i < body.length; i += 1) {
    const ch = body.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return [h2, h1].map((h) => (h >>> 0).toString(16).padStart(8, "0")).join("");
}

/** Mesmo conteúdo da tentativa anterior (ainda sem resposta definitiva) ⇒ a MESMA chave; conteúdo novo ⇒ chave nova. */
export function attemptFor(previous: OrderAttempt | null, body: string, origin: AttemptOrigin = "vitrine", now = Date.now()): OrderAttempt {
  const fingerprint = contentFingerprint(body);
  const alive = previous && now - previous.startedAt < ATTEMPT_MAX_AGE_MS;
  return alive && previous.fingerprint === fingerprint ? previous : { key: newAttemptKey(origin), fingerprint, startedAt: now };
}

/** Resultado desconhecido (rede caiu, servidor fora) ou o 1º envio ainda em andamento: o pedido pode existir, a chave continua. */
export function keepsAttempt(result: { ok: boolean; status?: number; code?: string }): boolean {
  if (result.ok) return false;
  if (result.code === "ORDER_IN_PROGRESS") return true;
  return !result.code && [0, 408, 502, 503, 504].includes(result.status ?? 0);
}

// ---------- tentativa guardada na aba (P3) ----------
export const attemptStorageKey = (scope: AttemptScope) => (scope.table ? `order-attempt:${scope.slug}:mesa:${scope.table}` : `order-attempt:${scope.slug}`);

function parseAttempt(raw: string, now: number): OrderAttempt | null {
  try {
    const { key, fingerprint, startedAt } = (JSON.parse(raw) ?? {}) as Record<string, unknown>;
    const valid = typeof key === "string" && KEY_FORMAT.test(key) && typeof fingerprint === "string" && FINGERPRINT_FORMAT.test(fingerprint)
      && typeof startedAt === "number" && startedAt <= now && now - startedAt < ATTEMPT_MAX_AGE_MS;
    return valid ? { key, fingerprint, startedAt } : null;
  } catch {
    return null;
  }
}

/** Tentativa em aberto guardada nesta aba, ou null. Valor fora do formato (ou vencido) é descartado. */
export function readAttempt(scope: AttemptScope, now = Date.now()): OrderAttempt | null {
  const name = attemptStorageKey(scope);
  let raw: string | null;
  try {
    raw = sessionStorage.getItem(name);
  } catch {
    return null; // storage bloqueado (modo privado): a tentativa fica só na memória de quem chamou
  }
  if (raw === null) return null;
  const attempt = parseAttempt(raw, now);
  if (!attempt) {
    try { sessionStorage.removeItem(name); } catch { /* nada a limpar */ }
  }
  return attempt;
}

/** Abre (ou retoma) a tentativa deste envio: a da memória ou a guardada na aba, se o conteúdo é o mesmo; senão uma nova. Fica guardada até a resposta definitiva. */
export function beginAttempt(scope: AttemptScope, previous: OrderAttempt | null, body: string, origin: AttemptOrigin = "vitrine", now = Date.now()): OrderAttempt {
  const attempt = attemptFor(previous ?? readAttempt(scope, now), body, origin, now);
  try { sessionStorage.setItem(attemptStorageKey(scope), JSON.stringify(attempt)); } catch { /* sem storage: vale a memória */ }
  return attempt;
}

/** Depois da resposta: definitiva (sucesso ou recusa) encerra a tentativa e devolve false; desconhecida mantém a chave guardada e devolve true. */
export function settleAttempt(scope: AttemptScope, attempt: OrderAttempt, result: { ok: boolean; status?: number; code?: string }): boolean {
  if (keepsAttempt(result)) return true;
  // Só apaga se a guardada ainda é ESTA (como o balcão): não derruba a de outro envio.
  try {
    const name = attemptStorageKey(scope);
    const stored = sessionStorage.getItem(name);
    if (stored !== null && (JSON.parse(stored) as { key?: unknown } | null)?.key === attempt.key) sessionStorage.removeItem(name);
  } catch { /* nada a limpar */ }
  return false;
}
