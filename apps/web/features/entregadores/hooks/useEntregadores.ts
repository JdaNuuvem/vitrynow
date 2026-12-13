"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DelivererProfile } from "@/core/domain/deliveries";
import type { HttpResult } from "@/core/http/HttpClient";
import { usePanelServices } from "@/core/services/PanelServices";
import { isResync } from "@/core/gateways/RealtimeGateway";

// Estado da tela de entregadores. Recarrega sozinho quando um pedido muda (entrega aceita, saiu, concluída, cancelada).
// `version` sobe a cada recarga: as abas que buscam os próprios dados (entregas, pagamentos) recarregam junto.
export function useEntregadores() {
  const router = useRouter();
  const { deliverers: gateway, realtime } = usePanelServices();
  const [deliverers, setDeliverers] = useState<DelivererProfile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const seq = useRef(0);

  const reload = useCallback(async () => {
    const current = ++seq.current;
    setError(null);
    const result = await gateway.profiles();
    if (current !== seq.current) return;
    if (!result.ok) {
      if (result.status === 401) router.push("/login");
      setError(result.error);
      return;
    }
    setDeliverers(result.data.deliverers);
    setVersion((v) => v + 1);
  }, [gateway, router]);

  useEffect(() => {
    void reload();
    let timer: number | undefined;
    const stop = realtime.subscribe((event) => {
      if (!isResync(event) && event?.type !== "order.updated" && event?.type !== "order.created") return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void reload(), 400); // várias mudanças seguidas = uma recarga
    });
    return () => { seq.current += 1; window.clearTimeout(timer); stop(); };
  }, [reload, realtime]);

  /** Roda a ação; deu certo, recarrega e devolve null; deu errado, devolve a mensagem. */
  const run = useCallback(async (action: () => Promise<HttpResult<unknown>>): Promise<string | null> => {
    const result = await action();
    if (!result.ok) {
      if (result.status === 401) router.push("/login");
      return result.error;
    }
    await reload();
    return null;
  }, [reload, router]);

  return { deliverers, error, reload, run, version, gateway };
}
