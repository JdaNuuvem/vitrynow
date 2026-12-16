"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Order } from "@/core/domain/orders";
import { useCurrentRole } from "@/core/session/useCurrentRole";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { Button, PageHeading, StateMessage } from "@/shared/design/components";
import { Icon } from "@/shared/icons/Icon";
import type { CardAction } from "./orderActions";
import { CancelOrderDialog } from "./components/CancelOrderDialog";
import { CancelRequestDialog } from "./components/CancelRequestDialog";
import { OrderCard } from "./components/OrderCard";
import { HISTORY_OPEN_HREF, HISTORY_HREF, hiddenOpenParts } from "./hiddenOpen";
import { UndoToast } from "./components/UndoToast";
import { UndoReasonDialog } from "./components/UndoReasonDialog";
import { ConnectionNotice } from "./components/ConnectionNotice";
import { PrintHealthBanner } from "@/features/impressoras/PrintHealthBanner";
import { usePrintHealth } from "@/features/impressoras/hooks/usePrintHealth";
import Link from "next/link";
import { OrderDetailPanel } from "./detail/OrderDetailPanel";
import { detailRefreshKey } from "./detail/detailRefreshKey";
import { useNow } from "./hooks/useNow";
import { usePedidos } from "./hooks/usePedidos";
import { KANBAN_LANES, groupOrders, laneOrders } from "./kanban";
import "./pedidos.css";
import "./pedidos-acoes.css";
import "./pedidos-detalhe.css";
import { SetupHints } from "@/features/onboarding/SetupHints";

type CancelTarget = { order: Order; action: CardAction } | null;

// "Tentar estorno": a folha reabre já no passo de repetir o estorno (o estado vem do pedido, não da folha).
const RETRY_REFUND_ACTION: CardAction = { to: "CANCELADO", label: "Tentar estorno", kind: "CANCEL", primary: false, requiresReason: false, refund: true, disabledReason: null };

export function PedidosPage() {
  const printHealth = usePrintHealth();
  const p = usePedidos({ onEvent: printHealth.onRealtime });
  const nowMs = useNow();
  const role = useCurrentRole();
  const router = useRouter();
  const searchParams = useSearchParams();
  // Detalhe aberto = `?pedido=<id>` na URL (compartilhável entre abas; o botão voltar do navegador fecha o detalhe).
  const selectedId = searchParams.get("pedido");
  const desktop = useMediaQuery("(min-width: 1100px)");
  const openedHere = useRef(false);
  const lastOpened = useRef<string | null>(null);
  const groups = groupOrders(p.orders);
  const [cancelTarget, setCancelTarget] = useState<CancelTarget>(null);
  const [undoTarget, setUndoTarget] = useState<Order | null>(null);
  // P7: pedido para o qual a folha de PEDIR o cancelamento está aberta.
  const [requestTarget, setRequestTarget] = useState<Order | null>(null);
  // P7: pedidos de cancelamento esperando a decisão DESTE usuário (dono ou gerente). O servidor diz quem decide.
  const awaitingDecision = p.orders.filter((order) => order.cancelRequest && order.canDecideCancelRequest);
  // No celular o quadro usa abas por estado (spec 02 §3).
  const [tab, setTab] = useState<string>(KANBAN_LANES[0].id);
  const lanes = KANBAN_LANES.map((lane) => ({ lane, orders: laneOrders(groups, lane) }));

  // Pedido que o servidor já mudou/sumiu enquanto a folha estava aberta: a folha acompanha o pedido atual.
  const current = cancelTarget ? (p.orders.find((order) => order.id === cancelTarget.order.id) ?? cancelTarget.order) : null;
  // C6: agendado retido e PIX aguardando não vêm no quadro; o detalhe deles recarrega a cada recarga do quadro.
  const listedDetail = selectedId ? p.orders.find((order) => order.id === selectedId) : undefined;

  const openDetail = useCallback(
    (orderId: string) => {
      openedHere.current = true;
      lastOpened.current = orderId;
      router.push(`/dashboard/pedidos?pedido=${encodeURIComponent(orderId)}`);
    },
    [router],
  );
  // Fechar volta uma entrada se fomos nós que abrimos; se a pessoa chegou direto pelo link, só tira o parâmetro.
  const closeDetail = useCallback(() => {
    if (openedHere.current) {
      openedHere.current = false;
      router.back();
    } else {
      router.replace("/dashboard/pedidos");
    }
  }, [router]);

  // Painel lateral fechado: o foco volta ao cartão que o abriu (a folha modal já devolve sozinha ao fechar).
  useEffect(() => {
    if (selectedId || !desktop || !lastOpened.current) return;
    const id = lastOpened.current;
    lastOpened.current = null;
    const button = Array.from(document.querySelectorAll<HTMLElement>("[data-order-id]")).find((node) => node.getAttribute("data-order-id") === id)?.querySelector<HTMLElement>(".pedidos-card__open");
    button?.focus();
  }, [selectedId, desktop]);

  const card = (order: Order, readOnly = false) => (
    <OrderCard
      key={order.id}
      order={order}
      deliverers={p.deliverers}
      nowMs={nowMs}
      busy={p.busyId === order.id}
      readOnly={readOnly}
      canRetryRefund={role === "OWNER"}
      onOpen={(target) => openDetail(target.id)}
      onAdvance={p.transition}
      onOpenCancel={(target, action) => setCancelTarget({ order: target, action })}
      onUndo={setUndoTarget}
      onRetryRefund={(target) => setCancelTarget({ order: target, action: RETRY_REFUND_ACTION })}
      onAssignDeliverer={p.assignDeliverer}
      onRequestCancel={setRequestTarget}
    />
  );

  return (
    <main className={`pedidos${selectedId && desktop ? " pedidos--with-detail" : ""}`}>
      <div className="pedidos__content">
      <PageHeading title="Pedidos" actions={<>
        <nav aria-label="Consultas de pedidos" className="pedidos__views">
          <Link className="ds-button ds-button--secondary" href={HISTORY_HREF}>Histórico</Link>
          <Link className="ds-button ds-button--secondary" href="/dashboard/pedidos/pix">Pix pendentes</Link>
          <Link className="ds-button ds-button--secondary" href="/dashboard/pedidos/agendados">Agendados</Link>
          <Link className="ds-button ds-button--secondary" href="/dashboard/pedidos/cozinha">Modo cozinha</Link>
        </nav>
        <Link href="/dashboard/pedidos/novo" className="ds-button ds-button--primary"><Icon name="plus" size={17} />Novo pedido</Link>
      </>} />
      <SetupHints screen="pedidos" />

      {p.notice && (
        <div role="alert" className="pedidos__notice">
          <span>{p.notice}</span>
          <button type="button" onClick={p.dismissNotice} aria-label="Fechar aviso">
            <Icon name="close" size={18} />
          </button>
        </div>
      )}

      <ConnectionNotice />
      <PrintHealthBanner health={printHealth.health} owner={role === "OWNER"} />

      {/* P5 (auditoria de exceções): caixa fechado com diferença acima da tolerância. Só o dono recebe o evento. */}
      {p.cashAlert && (
        <StateMessage tone="warning" title="Um caixa foi fechado com diferença acima da tolerância."
          action={<>
            <Link className="ds-button ds-button--secondary" href="/dashboard/caixa">Ver o caixa</Link>
            <Button onClick={p.dismissCashAlert}>Fechar</Button>
          </>}>
          Confira a contagem e o motivo informado no fechamento.
        </StateMessage>
      )}

      {/* P7 (auditoria de exceções): a equipe pediu o cancelamento; só quem decide vê a faixa. "Ver" abre o primeiro pedido. */}
      {awaitingDecision.length > 0 && (
        <StateMessage tone="warning"
          title={awaitingDecision.length === 1 ? "1 pedido de cancelamento esperando sua decisão." : `${awaitingDecision.length} pedidos de cancelamento esperando sua decisão.`}
          action={<Button onClick={() => openDetail(awaitingDecision[0].id)}>Ver</Button>}>
          Abra o pedido para cancelar ou recusar com o motivo.
        </StateMessage>
      )}

      {/* 1ª carga: nem abas nem colunas, para "carregando" nunca parecer "nenhum pedido". */}
      {p.loadState === "loading" && (
        <div role="status" className="pedidos__loading">
          <span className="pedidos__spinner" aria-hidden="true" />
          Carregando pedidos…
        </div>
      )}
      {p.loadState === "error" && (
        <StateMessage tone="danger" title="Não foi possível carregar os pedidos. Verifique sua internet."
          action={<Button onClick={p.retryLoad}>Tentar de novo</Button>} />
      )}

      {/* API-70: o teto de abertos deixou pedidos ANTIGOS de fora do quadro (os mais novos sempre aparecem). A faixa diz quantos. */}
      {p.loadState === "ready" && p.openHidden > 0 && (
        <div role="status" className="pedidos__capped">
          <svg className="pedidos__capped-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
            <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
            <line x1="12" y1="9" x2="12" y2="13" />
            <line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
          <p>
            {hiddenOpenParts(p.openHidden).before}
            <Link href={HISTORY_OPEN_HREF} className="pedidos__capped-link">
              {hiddenOpenParts(p.openHidden).link}
            </Link>
            {hiddenOpenParts(p.openHidden).after}
          </p>
        </div>
      )}

      {/* FACIL: quadro vazio (1º dia) diz como o pedido chega e o que fazer, em vez de só "Nenhum pedido aqui." em cada coluna. */}
      {p.loadState === "ready" && p.orders.length === 0 && p.openHidden === 0 && (
        <aside className="order-hint" aria-label="Como os pedidos chegam">
          <div>
            <strong>Nenhum pedido aberto agora</strong>
            <p>Compartilhe o link do cardápio com seus clientes. Os pedidos aparecem aqui assim que chegam. Se o cliente pedir no balcão ou por telefone, registre o pedido nesta tela.</p>
          </div>
          <div className="setup__actions">
            <Link className="ds-button ds-button--primary" href="/dashboard/pedidos/novo">Lançar pedido do balcão</Link>
            <Link className="ds-button ds-button--secondary" href="/dashboard">Mandar o link do cardápio</Link>
          </div>
        </aside>
      )}

      {p.loadState === "ready" && (
      <div className="pedidos__tabs" role="group" aria-label="Etapas do pedido">
        {lanes.map(({ lane, orders }) => (
          <button key={lane.id} type="button" aria-pressed={tab === lane.id} className={tab === lane.id ? "is-active" : undefined} onClick={() => setTab(lane.id)}>
            {lane.label} <span className="pedidos__count">{orders.length}</span>
          </button>
        ))}
      </div>
      )}

      {p.loadState === "ready" && (
      <>
      {/* Todas as etapas aparecem sempre, mesmo vazias (pedido do dono): a equipe enxerga o fluxo inteiro. */}
      <div className="pedidos__board" id="pedidos-quadro" role="region" aria-label="Quadro de pedidos por etapa" tabIndex={0}>
        {lanes.map(({ lane, orders }) => (
          <section key={lane.id} className={`pedidos__column${tab === lane.id ? " is-active" : ""}`} aria-label={lane.label}
            data-lane={lane.id} data-occupied={orders.length > 0 || undefined}>
            <h2>
              {lane.label} <span className="pedidos__count">{orders.length}</span>
            </h2>
            <div className="pedidos__list">
              {orders.map((order) => card(order))}
              {orders.length === 0 && (
                <div className="pedidos__empty">
                  <Icon name={lane.icon} size={56} />
                  <p>Nenhum pedido aqui.</p>
                </div>
              )}
            </div>
          </section>
        ))}
        {/* Coletor: pedido com status que esta tela ainda não conhece nunca some (contrato B3 §10). Sem ações. */}
        {groups.others.length > 0 && (
          <section className="pedidos__column pedidos__column--others is-active" aria-label="Outros" data-occupied>
            <h2>Outros</h2>
            <p className="pedidos__column-hint">Pedidos com um status que esta tela ainda não conhece. Eles ficam aqui para você não perder nenhum.</p>
            <div className="pedidos__list">{groups.others.map((order) => card(order, true))}</div>
          </section>
        )}
      </div>
      </>
      )}

      {p.undoOffer && <UndoToast text={p.undoOffer.text} onUndo={() => p.undo(p.undoOffer!.orderId, { code: "TOQUE_ERRADO" })} onDismiss={p.dismissUndo} />}
      {/* P2 (auditoria de exceções): desfazer pelo cartão ou pelo detalhe pede o motivo. */}
      {undoTarget && <UndoReasonDialog order={undoTarget} onConfirm={(reason) => p.undo(undoTarget.id, reason)} onClose={() => setUndoTarget(null)} />}

      {requestTarget && (
        <CancelRequestDialog order={requestTarget} onConfirm={(draft) => p.requestCancel(requestTarget, draft)} onClose={() => setRequestTarget(null)} />
      )}

      {cancelTarget && current && (
        <CancelOrderDialog
          order={current}
          refund={cancelTarget.action.refund}
          onConfirm={(draft, acknowledgeClosedCash) => p.cancel(current, draft, acknowledgeClosedCash)}
          onRetryRefund={() => p.retryRefund(current)}
          onClose={() => setCancelTarget(null)}
        />
      )}
      </div>

      {selectedId && (
        <OrderDetailPanel
          orderId={selectedId}
          listOrder={listedDetail}
          refreshKey={listedDetail ? detailRefreshKey(listedDetail) : `fora-do-quadro:${p.boardVersion}`}
          deliverers={p.deliverers}
          nowMs={nowMs}
          busy={p.busyId === selectedId}
          canRetryRefund={role === "OWNER"}
          desktop={desktop}
          onClose={closeDetail}
          onAdvance={p.transition}
          onOpenCancel={(target, action) => setCancelTarget({ order: target, action })}
          onUndo={setUndoTarget}
          onRetryRefund={(target) => setCancelTarget({ order: target, action: RETRY_REFUND_ACTION })}
          onAssignDeliverer={p.assignDeliverer}
          onRequestCancel={setRequestTarget}
        />
      )}
    </main>
  );
}
