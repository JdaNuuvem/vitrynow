"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type RefObject } from "react";
import { CANCEL_REQUEST_KITCHEN_ANSWERS, CANCEL_REQUEST_KITCHEN_LABELS, type CancelRequestKitchenAnswer, type KitchenCanceledView, type KitchenOrderView } from "@meucardapio/shared-types";
import { cancelRequestReason } from "../cancelRequest";
import { Button, PageHeading, StateMessage } from "@/shared/design/components";
import { Icon } from "@/shared/icons/Icon";
import { orderHash } from "@/shared/format/orderCode";
import { ageText } from "../orderAge";
import { useNow } from "../hooks/useNow";
import { UndoToast } from "../components/UndoToast";
import { canceledInLane, canceledReasonText, KITCHEN_LANES, kitchenAdvance, kitchenChimeIds, kitchenLevel, kitchenMinutes, kitchenWho, laneOf, waitingAcceptText } from "./kitchen";
import { useCozinha } from "./useCozinha";
import { CHIME_PREF_KEY } from "./chime";
import { useArrivalChime } from "./useArrivalChime";
import { useWakeLock } from "./useWakeLock";
import { ConnectionNotice } from "../components/ConnectionNotice";
import { PrintHealthBanner } from "@/features/impressoras/PrintHealthBanner";
import { usePrintHealth } from "@/features/impressoras/hooks/usePrintHealth";
import "../pedidos.css";
import "../pedidos-acoes.css";
import "./cozinha.css";

// Tela cheia só da área da cozinha (sem o menu do painel) e tela sempre acesa enquanto ela está aberta (ver `useWakeLock`).
// Navegador sem suporte: o botão não aparece e a tela funciona igual.
function useKitchenScreen(target: RefObject<HTMLElement | null>) {
  const [canFullscreen, setCanFullscreen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    setCanFullscreen(typeof document !== "undefined" && Boolean(document.fullscreenEnabled));
    const sync = () => setFullscreen(document.fullscreenElement === target.current && target.current !== null);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, [target]);

  useWakeLock();

  const toggle = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void target.current?.requestFullscreen().catch(() => undefined);
  };
  return { canFullscreen, fullscreen, toggle };
}

type KitchenCardProps = {
  order: KitchenOrderView;
  nowMs: number;
  skewMs: number;
  busy: boolean;
  onAdvance: (order: KitchenOrderView, to: string) => void;
  onAnswerCancel: (order: KitchenOrderView, answer: CancelRequestKitchenAnswer) => void;
};

function KitchenCard({ order, nowMs, skewMs, busy, onAdvance, onAnswerCancel }: KitchenCardProps) {
  const minutes = kitchenMinutes(order, nowMs, skewMs);
  const level = kitchenLevel(minutes);
  const next = kitchenAdvance(order);
  return (
    <article className="cozinha-card" aria-label={`Pedido ${order.code}`} data-urgency={level}>
      <header className="cozinha-card__head">
        <strong className="cozinha-card__code">{orderHash(order.code)}</strong>
        <span className="cozinha-card__who">{kitchenWho(order)}</span>
        {minutes !== null && (
          <span className={`cozinha-card__age cozinha-card__age--${level}`}>
            {level === "danger" && <span aria-hidden="true">⛔ </span>}
            {level === "warn" && <span aria-hidden="true">⚠ </span>}
            {ageText(minutes)}
          </span>
        )}
      </header>
      {/* P7: pediram o cancelamento. A cozinha segura o preparo e diz se já preparou; o dono ou o gerente decide. */}
      {order.cancelRequest && (
        <div className="cozinha-card__cancel-request" role="status">
          <p>
            <Icon name="alert" size={18} />
            <span><strong>Pediram o cancelamento.</strong> Motivo: {cancelRequestReason(order.cancelRequest)}. Segure o preparo até o dono ou o gerente decidir.</span>
          </p>
          <div className="cozinha-card__cancel-answers" role="group" aria-label="Já preparou?">
            {CANCEL_REQUEST_KITCHEN_ANSWERS.map((answer) => (
              <Button key={answer} aria-pressed={order.cancelRequest?.kitchenAnswer === answer} disabled={busy} onClick={() => onAnswerCancel(order, answer)}>
                {CANCEL_REQUEST_KITCHEN_LABELS[answer]}
              </Button>
            ))}
          </div>
        </div>
      )}
      {/* P10: o dono ou o gerente mandou refazer (faltou, mesa errada ou voltou): só estes pratos, sem cobrar de novo. */}
      {order.remake && (
        <p className="cozinha-card__notes" role="status">
          <Icon name="alert" size={18} />
          <span><strong>REFAZER:</strong> {order.remake}</span>
        </p>
      )}
      {order.notes && (
        <p className="cozinha-card__notes">
          <Icon name="alert" size={18} />
          <span><strong>Observação:</strong> {order.notes}</span>
        </p>
      )}
      <ul className="cozinha-card__items" aria-label="Itens do pedido">
        {order.items.map((item) =>
          // P6 (D6): item cancelado com o pedido em andamento fica no cartão, riscado e com "Não preparar", para quem já começou parar.
          item.canceled ? (
            <li key={item.id} className="cozinha-card__item--canceled">
              <s className="cozinha-card__item"><span className="cozinha-card__qty">{item.quantity}×</span> {item.name}</s>
              <p className="cozinha-card__item-stop">Cancelado. Não preparar.</p>
            </li>
          ) : (
            <li key={item.id}>
              <span className="cozinha-card__item"><span className="cozinha-card__qty">{item.quantity}×</span> {item.name}</span>
              {item.extras.length > 0 && (
                <ul className="cozinha-card__extras">
                  {item.extras.map((extra, index) => <li key={`${index}-${extra}`}>{extra}</li>)}
                </ul>
              )}
              {item.notes && <p className="cozinha-card__item-notes">Obs.: {item.notes}</p>}
            </li>
          ),
        )}
      </ul>
      {next && (
        <Button variant="primary" className="cozinha-card__advance" busy={busy} disabled={busy} onClick={() => onAdvance(order, next.to)}>
          {next.label}
        </Button>
      )}
    </article>
  );
}

// P4 (auditoria de exceções): o pedido cancelado não some calado. Fica no lugar onde estava, riscado, com o motivo, para ninguém
// continuar preparando. "Ok, vi" tira da tela deste aparelho; sem toque, sai sozinho em alguns minutos.
function CanceledCard({ order, nowMs, skewMs, onSeen }: { order: KitchenCanceledView; nowMs: number; skewMs: number; onSeen: (orderId: string) => void }) {
  const minutes = kitchenMinutes({ statusChangedAt: order.canceledAt }, nowMs, skewMs);
  const reason = canceledReasonText(order.reasonCode);
  return (
    <article className="cozinha-card cozinha-card--canceled" aria-label={`Pedido ${order.code} cancelado`}>
      <header className="cozinha-card__head">
        <strong className="cozinha-card__code">{orderHash(order.code)}</strong>
        <span className="cozinha-card__who">{kitchenWho(order)}</span>
        {minutes !== null && <span className="cozinha-card__age">{ageText(minutes)}</span>}
      </header>
      <p className="cozinha-card__canceled" role="status">
        <Icon name="alert" size={18} />
        <span><strong>Cancelado. Pare o preparo.</strong>{reason && <> Motivo: {reason}.</>}</span>
      </p>
      <ul className="cozinha-card__items" aria-label="Itens do pedido cancelado">
        {order.items.map((item) => (
          <li key={item.id}>
            <s className="cozinha-card__item"><span className="cozinha-card__qty">{item.quantity}×</span> {item.name}</s>
            {item.extras.length > 0 && (
              <ul className="cozinha-card__extras">
                {item.extras.map((extra, index) => <li key={`${index}-${extra}`}><s>{extra}</s></li>)}
              </ul>
            )}
          </li>
        ))}
      </ul>
      <Button className="cozinha-card__advance" onClick={() => onSeen(order.id)}>Ok, vi</Button>
    </article>
  );
}

export function CozinhaPage() {
  const printHealth = usePrintHealth();
  const k = useCozinha({ onEvent: printHealth.onRealtime });
  const nowMs = useNow(15_000);
  const root = useRef<HTMLElement>(null);
  const screenMode = useKitchenScreen(root);
  const orders = k.board?.orders ?? [];
  const chime = useArrivalChime(k.board ? kitchenChimeIds(k.board) : null, CHIME_PREF_KEY);

  return (
    <main ref={root} className="cozinha" data-fullscreen={screenMode.fullscreen || undefined}>
      <PageHeading
        title="Modo cozinha"
        actions={<>
          <Button onClick={chime.toggle} aria-pressed={chime.enabled} icon={chime.enabled ? "volume" : "volumeOff"}>
            {chime.enabled ? "Som ligado" : "Som desligado"}
          </Button>
          {screenMode.canFullscreen && (
            <Button onClick={screenMode.toggle} icon="monitor">
              {screenMode.fullscreen ? "Sair da tela cheia" : "Tela cheia"}
            </Button>
          )}
          {!screenMode.fullscreen && <Link className="ds-button ds-button--secondary" href="/dashboard/pedidos">Voltar para Pedidos</Link>}
        </>}
      />

      {k.notice && (
        <div role="alert" className="pedidos__notice">
          <span>{k.notice}</span>
          <button type="button" onClick={k.dismissNotice} aria-label="Fechar aviso">
            <Icon name="close" size={18} />
          </button>
        </div>
      )}

      <ConnectionNotice />
      <PrintHealthBanner health={printHealth.health} />
      {k.loadState === "loading" && (
        <div role="status" className="pedidos__loading">
          <span className="pedidos__spinner" aria-hidden="true" />
          Carregando pedidos…
        </div>
      )}
      {k.loadState === "error" && (
        <StateMessage tone="danger" title="Não foi possível carregar os pedidos. Verifique sua internet."
          action={<Button onClick={k.retryLoad}>Tentar de novo</Button>} />
      )}

      {k.loadState === "ready" && k.board && (
        <>
          {(k.board.waitingAccept > 0 || k.board.capped) && (
            <div className="cozinha__status" role="status">
              {k.board.waitingAccept > 0 && (
                <span className="cozinha__waiting">
                  <Icon name="bell" size={18} />
                  {waitingAcceptText(k.board.waitingAccept)}
                </span>
              )}
              {k.board.capped && <span>A tela mostra os {orders.length} pedidos mais antigos. Os outros aparecem conforme estes saírem.</span>}
            </div>
          )}
          <div className="cozinha__board">
            {KITCHEN_LANES.map((lane) => {
              const laneOrders = laneOf(orders, lane);
              const laneCanceled = canceledInLane(k.board!, lane, k.seenCanceled);
              return (
                <section key={lane.id} className="cozinha__lane" data-lane={lane.id} aria-label={lane.label}>
                  <h2>
                    {lane.label} <span className="pedidos__count">{laneOrders.length}</span>
                  </h2>
                  <div className="cozinha__list">
                    {laneCanceled.map((order) => (
                      <CanceledCard key={`cancelado-${order.id}`} order={order} nowMs={nowMs} skewMs={k.skewMs} onSeen={k.markCanceledSeen} />
                    ))}
                    {laneOrders.map((order) => (
                      <KitchenCard key={order.id} order={order} nowMs={nowMs} skewMs={k.skewMs} busy={k.busyId === order.id} onAdvance={k.advance} onAnswerCancel={k.answerCancelRequest} />
                    ))}
                    {laneOrders.length === 0 && laneCanceled.length === 0 && <p className="cozinha__empty">Nenhum pedido aqui.</p>}
                  </div>
                </section>
              );
            })}
          </div>
        </>
      )}

      {k.undoOffer && <UndoToast text={k.undoOffer.text} onUndo={() => k.undo(k.undoOffer!.orderId)} onDismiss={k.dismissUndo} />}
    </main>
  );
}
