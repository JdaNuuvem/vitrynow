"use client";

import Link from "next/link";
import type { ServeOrderView, WaiterCallView } from "@meucardapio/shared-types";
import { Button, PageHeading, StateMessage } from "@/shared/design/components";
import { Icon } from "@/shared/icons/Icon";
import { orderHash } from "@/shared/format/orderCode";
import { ageText, minutesInState } from "@/features/pedidos/orderAge";
import { useNow } from "@/features/pedidos/hooks/useNow";
import { useArrivalChime } from "@/features/pedidos/cozinha/useArrivalChime";
import { useWakeLock } from "@/features/pedidos/cozinha/useWakeLock";
import { SERVE_CHIME_PREF_KEY } from "../servir/ServeAlert";
import { showWaiterNotifications, vibrate } from "./notify";
import { GarcomTables } from "./GarcomTables";
import { useGarcom } from "./useGarcom";
import { arrivalKeys, arrivalMessages, CALL_TEXT, callKey } from "./waiter";
import "../servir/servir.css";
import "./garcom.css";

function whoText(row: { mine: boolean; waiterName: string | null }) {
  return row.mine ? "Sua mesa" : row.waiterName ? `Garçom: ${row.waiterName}` : "Sem garçom definido";
}

function CallItem({ call, minutes, busy, onAttend }: { call: WaiterCallView; minutes: number | null; busy: boolean; onAttend: () => void }) {
  return (
    <li className="servir__item garcom__call" data-kind={call.kind} data-mine={call.mine || undefined} aria-label={`${call.tableLabel} ${CALL_TEXT[call.kind]}`}>
      <div className="servir__info">
        <p className="servir__title">
          <strong>{call.tableLabel}</strong>
          <span className="garcom__what">{CALL_TEXT[call.kind]}</span>
          {minutes !== null && <span className="garcom__age">{ageText(minutes)}</span>}
        </p>
        <p className="servir__who">{whoText(call)}</p>
      </div>
      <Button variant="primary" busy={busy} onClick={onAttend}>Atendido</Button>
    </li>
  );
}

function ReadyItem({ order, minutes, busy, onServe }: { order: ServeOrderView; minutes: number | null; busy: boolean; onServe: () => void }) {
  return (
    <li className="servir__item" data-mine={order.mine || undefined} aria-label={`${order.tableLabel}, pedido ${order.code}`}>
      <div className="servir__info">
        <p className="servir__title">
          <strong>{order.tableLabel}</strong>
          <span className="servir__code">{orderHash(order.code)}</span>
          {minutes !== null && <span className="servir__age">pronto {ageText(minutes)}</span>}
        </p>
        <p className="servir__who">
          {whoText(order)}
          {order.customerName ? ` · ${order.customerName}` : ""}
        </p>
        <p className="servir__items">{order.items.map((item) => `${item.quantity}× ${item.name}`).join(", ")}</p>
      </div>
      {order.serve && <Button variant="primary" busy={busy} onClick={onServe}>{order.serve.label}</Button>}
    </li>
  );
}

function NotifyHint({ permission }: { permission: string }) {
  if (permission === "unsupported") return <p className="garcom__hint">Este navegador não mostra notificação fora da tela. Deixe o Modo garçom aberto: ele apita, vibra e fica aceso.</p>;
  if (permission === "denied") return <p className="garcom__hint">As notificações estão bloqueadas neste navegador. Para receber, libere nas configurações do site.</p>;
  return null;
}

// MODO GARÇOM (tela nova): o celular do garçom aberto aqui apita, vibra e mostra notificação quando a cozinha marca um prato
// de mesa como Pronto ou quando uma mesa chama pelo QR. Tela sempre acesa enquanto aberta.
export function GarcomPage() {
  const g = useGarcom();
  const nowMs = useNow(15_000);
  useWakeLock();
  const view = g.view;
  const chime = useArrivalChime(arrivalKeys(view), SERVE_CHIME_PREF_KEY, (arrived) => {
    vibrate();
    // Com a tela à vista o bipe e a lista bastam; a notificação é para quando o garçom saiu desta tela.
    if (view && g.notify.enabled && document.visibilityState !== "visible") void showWaiterNotifications(arrivalMessages(view, arrived));
  });
  const age = (since: string) => minutesInState(since, nowMs, g.skewMs);
  const hidden = g.board && view ? g.board.calls.length + g.board.orders.length - (view.calls.length + view.orders.length) : 0;

  return (
    <main className="garcom">
      <PageHeading
        title="Modo garçom"
        description="Pratos prontos e mesas chamando. Deixe esta tela aberta no celular: ela apita, vibra e fica acesa."
        actions={<>
          <Button onClick={chime.toggle} aria-pressed={chime.enabled} icon={chime.enabled ? "volume" : "volumeOff"}>
            {chime.enabled ? "Som ligado" : "Som desligado"}
          </Button>
          {(g.notify.permission === "default" || g.notify.permission === "granted") && (
            <Button onClick={() => void g.notify.toggle()} aria-pressed={g.notify.enabled} icon="bell">
              {g.notify.permission === "default" ? "Ativar notificações" : g.notify.enabled ? "Notificações ligadas" : "Notificações desligadas"}
            </Button>
          )}
          <Link className="ds-button ds-button--secondary" href="/dashboard/mesas">Voltar para Mesas</Link>
        </>}
      />
      <NotifyHint permission={g.notify.permission} />

      <div className="garcom__filter" role="group" aria-label="Quais mesas mostrar">
        <Button variant={g.filter === "all" ? "primary" : "secondary"} aria-pressed={g.filter === "all"} onClick={() => g.setFilter("all")}>Todas as mesas</Button>
        <Button variant={g.filter === "mine" ? "primary" : "secondary"} aria-pressed={g.filter === "mine"} onClick={() => g.setFilter("mine")}>Só as minhas</Button>
      </div>

      {g.notice && (
        <p className="servir__notice" role="alert">
          {g.notice}
          <button type="button" onClick={g.dismissNotice} aria-label="Fechar aviso"><Icon name="close" size={16} /></button>
        </p>
      )}

      {!view && !g.loadFailed && <StateMessage busy title="Carregando os avisos…" />}
      {!view && g.loadFailed && (
        <StateMessage tone="danger" title="Não foi possível carregar os avisos." action={<Button onClick={() => void g.reload()}>Tentar de novo</Button>}>
          A tela tenta de novo sozinha a cada 20 segundos.
        </StateMessage>
      )}
      {view && g.loadFailed && <p className="garcom__hint" role="status">Sem conexão com o servidor agora. A lista pode estar desatualizada; a tela tenta de novo sozinha.</p>}

      {view && view.calls.length === 0 && view.orders.length === 0 && (
        <StateMessage
          tone="success"
          title={hidden > 0 ? "Nenhum aviso das suas mesas." : "Tudo em dia."}
          action={hidden > 0 ? <Button onClick={() => g.setFilter("all")}>Ver todas as mesas</Button> : undefined}
        >
          {hidden > 0
            ? `${hidden === 1 ? "Há 1 aviso" : `Há ${hidden} avisos`} de outras mesas.`
            : "Quando a cozinha marcar um prato como pronto ou uma mesa chamar pelo QR, aparece aqui com um bipe."}
        </StateMessage>
      )}

      {view && view.calls.length > 0 && (
        <section className="garcom__section" aria-label="Mesas chamando">
          <h2>Mesas chamando <span className="garcom__count">{view.calls.length}</span></h2>
          <ul className="servir__list">
            {view.calls.map((call) => (
              <CallItem key={callKey(call)} call={call} minutes={age(call.since)} busy={g.busyId === callKey(call)} onAttend={() => void g.attend(call)} />
            ))}
          </ul>
        </section>
      )}

      {view && view.orders.length > 0 && (
        <section className="garcom__section" aria-label="Pratos prontos para servir">
          <h2>Pratos prontos <span className="garcom__count">{view.orders.length}</span></h2>
          <ul className="servir__list">
            {view.orders.map((order) => (
              <ReadyItem key={order.id} order={order} minutes={age(order.readySince)} busy={g.busyId === order.id} onServe={() => void g.serve(order)} />
            ))}
          </ul>
        </section>
      )}

      <GarcomTables onlyMine={g.filter === "mine"} />
    </main>
  );
}
