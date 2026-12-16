"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { statusLabel } from "@/core/domain/orderLabels";
import type { Deliverer, Order } from "@/core/domain/orders";
import type { HttpResult } from "@/core/http/HttpClient";
import { usePanelServices } from "@/core/services/PanelServices";
import { isResync, type RealtimeEvent } from "@/core/gateways/RealtimeGateway";
import { useSecurityConfirm } from "@/features/seguranca/SecurityConfirmProvider";
import { buildCancelBody, type CancelDraft } from "../cancelReasons";
import { hiddenOpenCount } from "../hiddenOpen";
import { explainOrderError } from "../orderErrors";
import type { CardAction } from "../orderActions";
import { orderLabel } from "@/shared/format/orderCode";

export type LoadState = "loading" | "ready" | "error";

// Oferta de "Desfazer" depois de avançar um pedido (spec 02 §4). Um por vez.
export type UndoOffer = { orderId: string; text: string };

// Resultado de cancelar/recusar (contrato B3 §2.2): o pedido só muda quando o estorno é aceito.
export type CancelOutcome =
  | { kind: "done" }
  // Estorno ainda não aceito (HTTP 202): o pedido CONTINUA como está; a folha fica aberta com "Tentar de novo".
  | { kind: "refund-pending" }
  // C5: pedido em dinheiro de um caixa JÁ FECHADO. O dono precisa confirmar que entende o efeito no caixa; a folha pede e reenvia.
  | { kind: "needs-cash-ack"; message: string }
  | { kind: "error"; message: string };

// C7: só o que muda o quadro dispara recarga (impressão reclamada, alerta de estoque, caixa e ping não mudam nada aqui).
// `print.printed` entra: o pedido ganha `printedAt`, que a folha de cancelamento usa.
export function affectsBoard(event?: RealtimeEvent): boolean {
  const type = event?.type;
  if (!type || isResync(event)) return true;
  return type.startsWith("order.") || type.startsWith("payment.") || type.startsWith("table.") || type === "print.printed";
}
// Vários eventos seguidos (pedido novo → tíquete → impresso) viram UMA recarga.
export const RELOAD_DEBOUNCE_MS = 300;

/** `onEvent`: recebe cada evento do tempo real antes do filtro do quadro (ex.: a faixa de impressão), sem abrir outra conexão. */
export function usePedidos(options: { onEvent?: (event?: RealtimeEvent) => void } = {}) {
  const onEventRef = useRef(options.onEvent);
  onEventRef.current = options.onEvent;
  const router = useRouter();
  const { runProtected } = useSecurityConfirm();
  const { orders: ordersGateway, deliverers: deliverersGateway, realtime } = usePanelServices();
  const [orders, setOrders] = useState<Order[]>([]);
  // Abertos que o teto da API deixou de fora (API-70): a faixa do quadro diz quantos. Falha de recarga mantém o último valor.
  const [openHidden, setOpenHidden] = useState(0);
  const [deliverers, setDeliverers] = useState<Deliverer[]>([]);
  // Erro de uma ação, mostrado na página (role=alert) em vez de alert() nativo.
  const [notice, setNotice] = useState<string | null>(null);
  // P5 (auditoria de exceções): o servidor avisa SÓ o dono (evento restrito) quando um caixa fecha com diferença acima da tolerância.
  const [cashAlert, setCashAlert] = useState(false);
  const [undoOffer, setUndoOffer] = useState<UndoOffer | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  // C6: conta as recargas bem-sucedidas do quadro. O detalhe de um pedido que NÃO está no quadro (agendado retido, PIX aguardando)
  // usa este número para recarregar depois de uma ação ou evento; antes ele ficava parado no estado antigo.
  const [boardVersion, setBoardVersion] = useState(0);

  // Carregando é diferente de vazio: antes da 1ª resposta a tela NÃO pode dizer "Nenhum pedido aqui".
  const [loadState, setLoadState] = useState<LoadState>("loading");

  // C7: recargas em paralelo podem responder fora de ordem; só a mais nova vale (uma resposta velha não volta o quadro no tempo).
  const loadSeq = useRef(0);
  const reload = useCallback(async () => {
    const seq = ++loadSeq.current;
    const result = await ordersGateway.list();
    if (seq !== loadSeq.current) return;
    if (!result.ok) {
      if (result.status === 401) router.push("/login");
      // Falha depois de já ter mostrado pedidos: mantém a última lista; só a 1ª carga vira erro.
      else setLoadState((current) => (current === "ready" ? current : "error"));
      return;
    }
    setOrders(result.data.orders);
    setOpenHidden(hiddenOpenCount(result.data));
    setLoadState("ready");
    setBoardVersion((version) => version + 1);
  }, [ordersGateway, router]);

  useEffect(() => {
    reload();
    const loadDeliverers = () =>
      deliverersGateway.list().then((result) => {
        if (result.ok) setDeliverers(result.data.deliverers);
      });
    void loadDeliverers();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = realtime.subscribe((event) => {
      onEventRef.current?.(event);
      if (event?.type === "cashier.difference_over_tolerance") setCashAlert(true);
      if (!affectsBoard(event)) return;
      if (isResync(event)) void loadDeliverers();
      clearTimeout(timer);
      timer = setTimeout(() => void reload(), RELOAD_DEBOUNCE_MS);
    });
    return () => {
      clearTimeout(timer);
      loadSeq.current += 1; // resposta que chegar depois de sair da tela é descartada
      stop();
    };
  }, [reload, deliverersGateway, realtime]);

  // Falha de uma ação: mostra o texto certo e, se o pedido mudou por outro lado, recarrega.
  const fail = useCallback(
    (result: Extract<HttpResult<unknown>, { ok: false }>): string => {
      if (result.status === 401) router.push("/login");
      const explained = explainOrderError(result);
      if (explained.reload) void reload();
      return explained.message;
    },
    [reload, router],
  );

  // Avança o pedido pela aresta que o SERVIDOR listou (allowedTransitions). A tela não decide o fluxo.
  const transition = useCallback(
    async (order: Order, action: CardAction) => {
      setNotice(null);
      setBusyId(order.id);
      const result = await ordersGateway.transition(order.id, action.to);
      if (!result.ok) {
        setBusyId(null);
        return setNotice(fail(result));
      }
      // C8: o botão só volta a valer DEPOIS de o quadro mostrar o novo estado (senão um 2º toque manda a transição velha e dá 409).
      await reload();
      setBusyId(null);
      setUndoOffer(result.data.order.canUndo ? { orderId: order.id, text: `${orderLabel(order.code)} · ${statusLabel(action.to)}` } : null);
    },
    [ordersGateway, reload, fail],
  );

  // P2: o aviso logo depois do toque manda "Toque errado"; o cartão e o detalhe mandam o motivo escolhido na folha.
  const undo = useCallback(
    async (orderId: string, reason?: { code: string; text?: string }) => {
      setNotice(null);
      setUndoOffer(null);
      const result = await ordersGateway.undo(orderId, reason);
      if (!result.ok) return setNotice(fail(result));
      await reload();
    },
    [ordersGateway, reload, fail],
  );

  // Cancela/recusa com motivo. Com dinheiro online a API pode pedir o código de segurança (MFA): o
  // runProtected abre o passo extra e repete a chamada com o comprovante.
  const cancel = useCallback(
    async (order: Order, draft: CancelDraft, acknowledgeClosedCash = false): Promise<CancelOutcome> => {
      const body = buildCancelBody(draft, acknowledgeClosedCash);
      const result = await runProtected("refund", (options) => ordersGateway.cancel(order.id, body, options));
      if (!result.ok && result.code === "CASH_CLOSED_ACK_REQUIRED" && !acknowledgeClosedCash) return { kind: "needs-cash-ack", message: result.error };
      if (!result.ok) return { kind: "error", message: fail(result) };
      if (result.data.ifoodCancelRequested) {
        // Pedido do iFood: o cancelamento é PEDIDO ao iFood; o pedido segue aberto até o iFood confirmar (aí cancela sozinho).
        setUndoOffer(null);
        setNotice("Cancelamento pedido ao iFood. O pedido fica aberto até o iFood confirmar.");
        await reload();
        return { kind: "done" };
      }
      if (result.data.refund === "PENDING") {
        void reload();
        return { kind: "refund-pending" };
      }
      setUndoOffer(null);
      await reload();
      return { kind: "done" };
    },
    [ordersGateway, reload, fail, runProtected],
  );

  // P7: pede o cancelamento (o pedido não muda; o dono ou o gerente decide). Devolve o texto do erro, ou null quando deu certo.
  const requestCancel = useCallback(
    async (order: Order, draft: CancelDraft): Promise<string | null> => {
      if (!draft.code) return "Escolha um motivo para continuar.";
      const text = draft.text.trim();
      const result = await ordersGateway.requestCancel(order.id, { code: draft.code, ...(draft.code === "OUTRO" && text ? { text } : {}) });
      if (!result.ok) return fail(result);
      await reload();
      return null;
    },
    [ordersGateway, reload, fail],
  );

  const retryRefund = useCallback(
    async (order: Order): Promise<CancelOutcome> => {
      const result = await runProtected("refund", (options) => ordersGateway.retryRefund(order.id, options));
      if (!result.ok) return { kind: "error", message: fail(result) };
      await reload();
      return result.data.refund === "PENDING" ? { kind: "refund-pending" } : { kind: "done" };
    },
    [ordersGateway, reload, fail, runProtected],
  );

  // C4: a recusa do servidor (pedido ainda não aceito, entregador fora do turno ou inativo) aparece no aviso da página; antes o select
  // só "voltava" sem explicação. Devolve se deu certo, para quem chamou poder reagir.
  const assignDeliverer = useCallback(
    async (order: Order, delivererId: string): Promise<boolean> => {
      setNotice(null);
      const result = await ordersGateway.assignDeliverer(order.id, delivererId || null);
      if (!result.ok) {
        setNotice(fail(result));
        return false;
      }
      await reload();
      return true;
    },
    [ordersGateway, reload, fail],
  );

  return {
    orders,
    openHidden,
    loadState,
    retryLoad: () => {
      setLoadState("loading");
      void reload();
    },
    boardVersion,
    deliverers,
    notice,
    undoOffer,
    busyId,
    transition,
    undo,
    cancel,
    retryRefund,
    requestCancel,
    assignDeliverer,
    dismissNotice: () => setNotice(null),
    dismissUndo: () => setUndoOffer(null),
    cashAlert,
    dismissCashAlert: () => setCashAlert(false),
  };
}
