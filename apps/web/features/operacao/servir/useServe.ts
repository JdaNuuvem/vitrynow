"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ServeBoardView, ServeOrderView } from "@meucardapio/shared-types";
import type { OrderStatus } from "@/core/domain/orders";
import { usePanelServices } from "@/core/services/PanelServices";
import { apiFetch } from "@/lib/api";
import { clockSkewMs } from "@/features/pedidos/orderAge";
import { explainOrderError } from "@/features/pedidos/orderErrors";
import { affectsBoard, RELOAD_DEBOUNCE_MS } from "@/features/pedidos/hooks/usePedidos";

// Sem evento em tempo real (rede instável), o aviso ainda se atualiza sozinho.
export const SERVE_POLL_MS = 30_000;

/** Pratos de mesa prontos na cozinha e ainda não entregues (aviso ao garçom). O Modo garçom usa o mesmo carregamento com a
 *  rota que também traz os chamados das mesas (`path`) e uma checagem mais frequente (`pollMs`). */
export function useServe<T extends ServeBoardView = ServeBoardView>(path = "/api/orders/ready-to-serve", pollMs = SERVE_POLL_MS) {
  const router = useRouter();
  const { orders: ordersGateway, realtime } = usePanelServices();
  const [board, setBoard] = useState<T | null>(null);
  const [skewMs, setSkewMs] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const seq = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++seq.current;
    const response = await apiFetch(path);
    if (mine !== seq.current) return;
    if (response.status === 401) return router.push("/login");
    // Falha de carga mantém o que já estava na tela e a próxima recarga tenta de novo. A faixa do Salão é um extra e não avisa;
    // o Modo garçom avisa pelo `loadFailed`.
    if (!response.ok) return setLoadFailed(true);
    const data = (await response.json()) as T;
    if (mine !== seq.current) return;
    setBoard(data);
    setLoadFailed(false);
    setSkewMs(clockSkewMs(data.serverNow, Date.now()));
  }, [path, router]);

  useEffect(() => {
    void reload();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = realtime.subscribe((event) => {
      if (!affectsBoard(event)) return;
      clearTimeout(timer);
      timer = setTimeout(() => void reload(), RELOAD_DEBOUNCE_MS);
    });
    const poll = window.setInterval(() => void reload(), pollMs);
    return () => {
      clearTimeout(timer);
      window.clearInterval(poll);
      seq.current += 1;
      stop();
    };
  }, [reload, realtime, pollMs]);

  // "Entregue na mesa": mesma rota e mesma regra do quadro de Pedidos (o servidor confere se o passo ainda vale).
  const serve = useCallback(
    async (order: ServeOrderView) => {
      if (!order.serve) return;
      setNotice(null);
      setBusyId(order.id);
      const result = await ordersGateway.transition(order.id, order.serve.to as OrderStatus);
      if (!result.ok) {
        setBusyId(null);
        if (result.status === 401) return router.push("/login");
        const explained = explainOrderError(result);
        setNotice(explained.message);
        if (explained.reload) void reload();
        return;
      }
      await reload();
      setBusyId(null);
    },
    [ordersGateway, reload, router],
  );

  return { board, loadFailed, orders: board?.orders ?? null, skewMs, busyId, setBusyId, notice, setNotice, serve, reload, dismissNotice: () => setNotice(null) };
}
