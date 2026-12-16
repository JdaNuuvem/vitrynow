import type { ReelEventSource, ReelEventType } from "@meucardapio/shared-types";
import { apiFetch } from "@/lib/api";

// REELS: avisa a API que um vídeo começou a tocar, foi assistido até o fim ou levou o prato ao carrinho.
// Só contadores (nada de quem assistiu). Uma vez por vídeo, tipo e origem nesta aba: rolar para cima e para baixo não infla o número.
// Fogo e esquece: a métrica nunca trava nem atrasa o vídeo ou o carrinho.
export type ReelEventHandler = (reelId: string, type: ReelEventType) => void;

const sent = new Set<string>();

function alreadySent(key: string): boolean {
  if (sent.has(key)) return true;
  sent.add(key);
  try {
    if (sessionStorage.getItem(key)) return true;
    sessionStorage.setItem(key, "1");
  } catch { /* sem sessionStorage: vale a memória desta página */ }
  return false;
}

export function trackReelEvent(slug: string, reelId: string, type: ReelEventType, source: ReelEventSource): void {
  if (alreadySent(`vitrynow.reel.${slug}.${reelId}.${type}.${source}`)) return;
  void apiFetch(`/stores/${encodeURIComponent(slug)}/reels/${encodeURIComponent(reelId)}/events`, {
    method: "POST",
    body: JSON.stringify({ type, source }),
    keepalive: true,
  }).catch(() => undefined);
}

/** Só para teste. */
export function resetReelMetrics(): void {
  sent.clear();
}
