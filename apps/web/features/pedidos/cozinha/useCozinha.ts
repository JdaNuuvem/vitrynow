"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CancelRequestKitchenAnswer, KitchenBoardView, KitchenOrderView } from "@meucardapio/shared-types";
import { statusLabel } from "@/core/domain/orderLabels";
import type { OrderStatus } from "@/core/domain/orders";
import type { RealtimeEvent } from "@/core/gateways/RealtimeGateway";
import { usePanelServices } from "@/core/services/PanelServices";
import { apiFetch } from "@/lib/api";
import { orderLabel } from "@/shared/format/orderCode";
import { clockSkewMs } from "../orderAge";
import { explainOrderError } from "../orderErrors";
import { affectsBoard, RELOAD_DEBOUNCE_MS } from "../hooks/usePedidos";

export type KitchenLoad = "loading" | "ready" | "error";
// Sem evento em tempo real (rede instável), a tela ainda se atualiza sozinha de tempos em tempos.
export const KITCHEN_POLL_MS = 60_000;

/** `onEvent`: recebe cada evento do tempo real antes do filtro (ex.: a faixa de impressão), sem abrir outra conexão. */
export function useCozinha(options: { onEvent?: (event?: RealtimeEvent) => void } = {}) {
  const onEventRef = useRef(options.onEvent);
  onEventRef.current = options.onEvent;
  const router = useRouter();
  const { orders: ordersGateway, realtime } = usePanelServices();
  const [board, setBoard] = useState<KitchenBoardView | null>(null);
  const [loadState, setLoadState] = useState<KitchenLoad>("loading");
  const [skewMs, setSkewMs] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [undoOffer, setUndoOffer] = useState<{ orderId: string; text: string } | null>(null);
  // Cancelados que a cozinha já viu (toque em "Ok, vi"): saem da tela deste aparelho antes do tempo. Só na memória da aba.
  const [seenCanceled, setSeenCanceled] = useState<ReadonlySet<string>>(() => new Set());

  // Recargas em paralelo podem responder fora de ordem: só a mais nova vale.
  const seq = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++seq.current;
    const response = await apiFetch("/api/orders/kitchen");
    if (mine !== seq.current) return;
    if (response.status === 401) return router.push("/login");
    if (!response.ok) return setLoadState((current) => (current === "ready" ? current : "error"));
    const data = (await response.json()) as KitchenBoardView;
    if (mine !== seq.current) return;
    setBoard(data);
    setSkewMs(clockSkewMs(data.serverNow, Date.now()));
    setLoadState("ready");
  }, [router]);

  useEffect(() => {
    void reload();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = realtime.subscribe((event) => {
      onEventRef.current?.(event);
      if (!affectsBoard(event)) return;
      clearTimeout(timer);
      timer = setTimeout(() => void reload(), RELOAD_DEBOUNCE_MS);
    });
    const poll = window.setInterval(() => void reload(), KITCHEN_POLL_MS);
    return () => {
      clearTimeout(timer);
      window.clearInterval(poll);
      seq.current += 1; // resposta que chegar depois de sair da tela é descartada
      stop();
    };
  }, [reload, realtime]);

  // Mesma rota do quadro: o servidor confere se o passo ainda vale (outro aparelho pode ter andado o pedido antes).
  const advance = useCallback(
    async (order: KitchenOrderView, to: string) => {
      setNotice(null);
      setBusyId(order.id);
      const result = await ordersGateway.transition(order.id, to as OrderStatus);
      if (!result.ok) {
        setBusyId(null);
        if (result.status === 401) return router.push("/login");
        const explained = explainOrderError(result);
        setNotice(explained.message);
        if (explained.reload) void reload();
        return;
      }
      await reload(); // o botão só volta depois de a tela mostrar o novo estado (um 2º toque não manda o passo velho)
      setBusyId(null);
      setUndoOffer(result.data.order.canUndo ? { orderId: order.id, text: `${orderLabel(order.code)} · ${statusLabel(to)}` } : null);
    },
    [ordersGateway, reload, router],
  );

  const undo = useCallback(
    async (orderId: string) => {
      setNotice(null);
      setUndoOffer(null);
      const result = await ordersGateway.undo(orderId, { code: "TOQUE_ERRADO" }); // só o aviso logo depois do toque desfaz aqui
      if (!result.ok) return setNotice(explainOrderError(result).message);
      await reload();
    },
    [ordersGateway, reload],
  );

  // P7: a cozinha responde ao pedido de cancelamento (já preparou ou não). Quem decide vê a resposta no detalhe do pedido.
  const answerCancelRequest = useCallback(
    async (order: KitchenOrderView, answer: CancelRequestKitchenAnswer) => {
      setNotice(null);
      setBusyId(order.id);
      const result = await ordersGateway.answerCancelRequest(order.id, answer);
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

  return {
    board,
    loadState,
    skewMs,
    busyId,
    notice,
    undoOffer,
    advance,
    undo,
    answerCancelRequest,
    retryLoad: reload,
    dismissNotice: () => setNotice(null),
    dismissUndo: () => setUndoOffer(null),
    seenCanceled,
    markCanceledSeen: (orderId: string) => setSeenCanceled((current) => new Set(current).add(orderId)),
  };
}
