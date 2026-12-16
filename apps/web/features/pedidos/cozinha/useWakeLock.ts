"use client";

import { useEffect } from "react";

// Tela sempre acesa enquanto a tela de operação (Modo cozinha, Modo garçom) está aberta. O navegador solta a trava quando a
// aba some e ela é pedida de novo ao voltar. Navegador sem suporte: a tela apaga como de costume.
export function useWakeLock() {
  useEffect(() => {
    type Sentinel = { release: () => Promise<void> };
    const wakeLock = (navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<Sentinel> } }).wakeLock;
    if (!wakeLock) return;
    let sentinel: Sentinel | null = null;
    let active = true;
    const acquire = () => {
      if (document.visibilityState !== "visible") return;
      wakeLock.request("screen").then((s) => (active ? (sentinel = s) : void s.release().catch(() => undefined))).catch(() => undefined);
    };
    acquire();
    document.addEventListener("visibilitychange", acquire); // o navegador solta a trava quando a aba some; pede de novo ao voltar
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", acquire);
      void sentinel?.release().catch(() => undefined);
    };
  }, []);
}
