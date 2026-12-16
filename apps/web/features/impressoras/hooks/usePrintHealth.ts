"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeEvent } from "@/core/gateways/RealtimeGateway";
import { affectsPrintHealth, loadPrintHealth, type PrintHealth } from "../printHealth";

// Vários eventos seguidos (tíquete criado → pego → impresso) viram UMA consulta.
export const PRINT_HEALTH_DEBOUNCE_MS = 500;

// P13: saúde da impressão para as telas de operação. Lê ao montar e a cada `pollMs`; NÃO abre tempo real: a tela que já escuta os
// eventos chama `reload` quando chega `print.*` ou `device.*`. Sem permissão (401/403) fica `null` (sem aviso); falha de rede ou 5xx
// mantém o último valor conhecido, para a faixa não piscar.
export function usePrintHealth(pollMs = 60_000): { health: PrintHealth | null; reload: () => Promise<void>; onRealtime: (event?: RealtimeEvent) => void } {
  const [health, setHealth] = useState<PrintHealth | null>(null);
  const revision = useRef(0);
  const debounce = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const reload = useCallback(async () => {
    const request = ++revision.current;
    const result = await loadPrintHealth();
    if (request !== revision.current) return; // chegou uma resposta mais nova (ou a tela saiu)
    if (result.ok) setHealth(result.data);
    else if (result.status === 401 || result.status === 403) setHealth(null);
  }, []);

  useEffect(() => {
    void reload();
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") void reload(); // aba escondida não consulta
    }, pollMs);
    const onVisible = () => {
      if (document.visibilityState === "visible") void reload(); // voltou para a aba: atualiza já
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      clearTimeout(debounce.current);
      document.removeEventListener("visibilitychange", onVisible);
      revision.current += 1;
    };
  }, [reload, pollMs]);

  // A tela que já escuta o tempo real repassa cada evento aqui (sem abrir outra conexão).
  const onRealtime = useCallback((event?: RealtimeEvent) => {
    if (!affectsPrintHealth(event)) return;
    clearTimeout(debounce.current);
    debounce.current = setTimeout(() => void reload(), PRINT_HEALTH_DEBOUNCE_MS);
  }, [reload]);

  return { health, reload, onRealtime };
}
