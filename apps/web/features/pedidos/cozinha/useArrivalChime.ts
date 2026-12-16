"use client";

import { useEffect, useRef, useState } from "react";
import { newArrivals, playChime, unlockChime } from "./chime";

// Apita quando chega um pedido novo à lista (cozinha: pedido aceito; garçom: prato pronto). Ligado ou não: preferência do
// aparelho, guardada em `prefKey`. A 1ª carga não apita e quem já passou pela lista não apita de novo (ver `newArrivals`).
// `onArrive` recebe os que chegaram (com som ligado ou não): o Modo garçom vibra e mostra a notificação do navegador.
export function useArrivalChime(ids: string[] | null, prefKey: string, onArrive?: (arrived: string[]) => void) {
  const [enabled, setEnabled] = useState(true);
  const known = useRef<Set<string> | null>(null);
  const arriveRef = useRef(onArrive);
  useEffect(() => {
    arriveRef.current = onArrive; // a versão mais nova, sem refazer o efeito de chegada a cada render
  });
  useEffect(() => {
    try {
      setEnabled(window.localStorage.getItem(prefKey) !== "off");
    } catch {
      /* armazenamento bloqueado: fica ligado */
    }
  }, [prefKey]);
  const key = ids?.join("|") ?? null;
  useEffect(() => {
    if (ids === null) return;
    const next = newArrivals(known.current, ids);
    known.current = next.known;
    if (next.arrived.length === 0) return;
    if (enabled) playChime();
    arriveRef.current?.(next.arrived);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` resume a lista; a lista nova a cada render refaria o efeito
  }, [key, enabled]);
  const toggle = () => {
    const value = !enabled;
    setEnabled(value);
    if (value) unlockChime(); // o toque libera o som no navegador
    try {
      window.localStorage.setItem(prefKey, value ? "on" : "off");
    } catch {
      /* sem armazenamento: vale só nesta aba */
    }
  };
  return { enabled, toggle };
}
