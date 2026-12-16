import { useEffect, useRef } from "react";

// P12 (auditoria de exceções, E11): o cardápio aberto confere a disponibilidade sozinho. Sem isso, o cliente só descobria que o
// produto esgotou ao enviar o pedido. A cada minuto (aba visível) e ao voltar para a aba, busca de novo EM SILÊNCIO: sem
// "carregando" e sem erro na tela; se falhar, fica o cardápio que já está aberto. Mesmo padrão de `usePrintHealth`.
export const MENU_REFRESH_MS = 60_000;
// Voltar para a aba logo depois de uma busca não busca de novo.
export const MENU_REFRESH_MIN_GAP_MS = 15_000;

export function useMenuAutoRefresh(refresh: () => void, enabled = true, everyMs = MENU_REFRESH_MS) {
  const latest = useRef(refresh);
  useEffect(() => {
    latest.current = refresh;
  }, [refresh]);

  useEffect(() => {
    if (!enabled) return;
    let last = Date.now();
    const run = () => {
      last = Date.now();
      latest.current();
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") run(); // aba escondida não consulta
    }, everyMs);
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - last >= MENU_REFRESH_MIN_GAP_MS) run();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, everyMs]);
}
