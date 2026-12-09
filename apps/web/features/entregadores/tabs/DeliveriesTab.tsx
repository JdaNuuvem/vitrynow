"use client";

import { useCallback, useEffect, useState } from "react";
import { STATE_LABEL, type AutoAssignResult, type DelivererProfile, type Delivery, type DeliveryState } from "@/core/domain/deliveries";
import { usePanelServices } from "@/core/services/PanelServices";
import { Button, StateMessage, StatusBadge } from "@/shared/design/components";
import { formatCents } from "@/shared/format/money";
import { activeStoreTimezone, formatInStoreTimezone } from "@/shared/format/storeTime";

export type DeliveryFilter = DeliveryState | "COM_PROBLEMA" | "ABERTAS";
const FILTERS: { id: DeliveryFilter; label: string }[] = [
  { id: "ABERTAS", label: "Em andamento" }, { id: "AGUARDANDO_ENTREGADOR", label: "Sem entregador" }, { id: "AGUARDANDO_RETIRADA", label: "Aguardando retirada" },
  { id: "EM_ROTA", label: "Em rota" }, { id: "COM_PROBLEMA", label: "Com problema" }, { id: "ENTREGUE", label: "Entregues" }, { id: "CANCELADA", label: "Canceladas" },
];
const OPEN: DeliveryState[] = ["AGUARDANDO_ENTREGADOR", "AGUARDANDO_RETIRADA", "EM_ROTA"];
const TONE: Record<DeliveryState, "warning" | "neutral" | "success" | "danger"> = { AGUARDANDO_ENTREGADOR: "warning", AGUARDANDO_RETIRADA: "neutral", EM_ROTA: "neutral", ENTREGUE: "success", CANCELADA: "danger" };
const hour = (iso: string | null) => (iso ? formatInStoreTimezone(iso, activeStoreTimezone(), { timeStyle: "short" }) : "—");

// Quadro das entregas de hoje e das que ainda estão abertas (de qualquer dia). A equipe opera tudo aqui; mudar o status usa o
// mesmo fluxo dos Pedidos (sair para entrega / concluir), então pedido e entrega nunca divergem.
export function DeliveriesTab({ deliverers, filter, onFilter, version, onChanged }: {
  deliverers: DelivererProfile[];
  filter: DeliveryFilter;
  onFilter: (f: DeliveryFilter) => void;
  version: number;
  onChanged: () => unknown;
}) {
  const { deliverers: gateway, orders } = usePanelServices();
  const [rows, setRows] = useState<Delivery[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [auto, setAuto] = useState<AutoAssignResult | null>(null);
  const [issueFor, setIssueFor] = useState<string | null>(null);
  const [issueText, setIssueText] = useState("");

  const load = useCallback(async () => {
    const result = await gateway.board();
    if (!result.ok) return setError(result.error);
    setError(null);
    setRows(result.data.deliveries);
  }, [gateway]);
  useEffect(() => { void load(); }, [load, version]);

  async function act(key: string, action: () => Promise<{ ok: boolean; error?: string }>) {
    if (busy) return;
    setBusy(key);
    setActionError(null);
    const result = await action();
    setBusy(null);
    if (!result.ok) return setActionError((result as { error: string }).error);
    await load();
    await onChanged();
  }

  const available = deliverers.filter((d) => d.active && d.available);
  const term = query.trim().toLocaleLowerCase("pt-BR");
  const matches = (r: Delivery) => (filter === "ABERTAS" ? OPEN.includes(r.state) : filter === "COM_PROBLEMA" ? !!r.deliveryIssue : r.state === filter);
  const visible = (rows ?? []).filter((r) => matches(r) && (!term || [r.code, r.customerName, r.address, r.deliverer?.name].some((v) => v?.toLocaleLowerCase("pt-BR").includes(term))));
  const count = (f: DeliveryFilter) => (rows ?? []).filter((r) => (f === "ABERTAS" ? OPEN.includes(r.state) : f === "COM_PROBLEMA" ? !!r.deliveryIssue : r.state === f)).length;
  const waiting = (rows ?? []).filter((r) => r.state === "AGUARDANDO_ENTREGADOR").length;

  return <>
    <div className="entregadores__toolbar">
      <label className="entregadores__search">Buscar pedido, cliente, endereço ou entregador<input type="search" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
      <Button variant="primary" busy={busy === "auto"} disabled={!waiting} title={waiting ? undefined : "Nenhum pedido esperando entregador"}
        onClick={() => void act("auto", async () => { const r = await gateway.autoAssign(); if (r.ok) setAuto(r.data); return r; })}>
        Distribuir automaticamente{waiting ? ` (${waiting})` : ""}
      </Button>
    </div>
    <div className="entregadores__chips" role="group" aria-label="Filtrar entregas">
      {FILTERS.map((f) => <button key={f.id} type="button" className="entregadores__chip" aria-pressed={filter === f.id} onClick={() => onFilter(f.id)}>{f.label} <span>{count(f.id)}</span></button>)}
    </div>
    {auto && <StateMessage tone={auto.skipped.length ? "warning" : "success"} title={`${auto.assigned.length} pedido(s) distribuído(s)`} action={<Button variant="quiet" onClick={() => setAuto(null)}>Fechar</Button>}>
      {auto.assigned.map((a) => `#${a.code} → ${a.delivererName}`).join(" · ")}
      {auto.skipped.length > 0 && <> {auto.skipped.length} ficaram esperando: {auto.skipped[0].reason}</>}
    </StateMessage>}
    {available.length === 0 && waiting > 0 && <StateMessage tone="warning" title="Nenhum entregador disponível">Na aba Entregadores, ligue “Disponível” para quem está trabalhando agora.</StateMessage>}
    {actionError && <StateMessage tone="danger" title="Não foi possível concluir">{actionError}</StateMessage>}
    {error && <StateMessage tone="danger" title="Entregas indisponíveis" action={<Button onClick={() => void load()}>Tentar novamente</Button>}>{error}</StateMessage>}
    {!rows && !error && <StateMessage title="Carregando entregas" busy />}
    {rows && visible.length === 0 && <StateMessage title="Nenhuma entrega aqui">{filter === "ABERTAS" ? "Pedidos de entrega aceitos aparecem aqui sozinhos." : "Troque o filtro para ver outras entregas."}</StateMessage>}
    <ul className="entregadores__deliveries">
      {visible.map((r) => {
        const open = OPEN.includes(r.state);
        return <li key={r.id} className={`entregadores__delivery${r.late || r.waitingTooLong ? " entregadores__delivery--alert" : ""}${r.deliveryIssue ? " entregadores__delivery--issue" : ""}`}>
          <header>
            <strong>#{r.code}</strong>
            <StatusBadge tone={TONE[r.state]}>{STATE_LABEL[r.state]}</StatusBadge>
            {r.late && <StatusBadge tone="danger">Atrasada · {r.minutesOnRoute} min em rota</StatusBadge>}
            {r.waitingTooLong && <StatusBadge tone="warning">Esperando há {r.waitingMinutes} min</StatusBadge>}
            {r.noDeliverer && <StatusBadge tone="warning">Saiu sem entregador</StatusBadge>}
            <span className="entregadores__muted">{formatCents(r.totalCents)}{r.paymentMethod === "DINHEIRO" && r.changeForCents ? ` · troco p/ ${formatCents(r.changeForCents)}` : ""}</span>
          </header>
          <p className="entregadores__addr"><strong>{r.customerName ?? "Cliente"}</strong> · {r.address ?? "sem endereço"}{r.deliveryZoneName ? ` · ${r.deliveryZoneName}` : ""}</p>
          <p className="entregadores__times entregadores__muted">
            Pedido {hour(r.createdAt)} · Pronto {hour(r.readyAt)} · Saiu {hour(r.outAt)} · Entregue {hour(r.doneAt)}{r.totalMinutes !== null ? ` · ${r.totalMinutes} min na rua` : ""}
          </p>
          {r.deliveryIssue && <p className="entregadores__issue">Ocorrência: {r.deliveryIssue}</p>}
          {open && <div className="entregadores__delivery-actions">
            <label className="entregadores__assign">Entregador
              <select value={r.delivererId ?? ""} disabled={!!busy} onChange={(e) => void act(r.id, () => orders.assignDeliverer(r.id, e.target.value || null))}>
                <option value="">— Sem entregador —</option>
                {r.deliverer && !available.some((d) => d.id === r.delivererId) && <option value={r.deliverer.id}>{r.deliverer.name}</option>}
                {available.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.ongoing} em andamento)</option>)}
              </select>
            </label>
            {r.state !== "EM_ROTA" && <Button busy={busy === `${r.id}-out`} disabled={!r.delivererId || r.status !== "PRONTO"} title={r.status !== "PRONTO" ? "O pedido ainda não está pronto (veja em Pedidos)" : !r.delivererId ? "Escolha o entregador" : undefined}
              onClick={() => void act(`${r.id}-out`, () => orders.transition(r.id, "SAIU_PARA_ENTREGA"))}>Saiu para entrega</Button>}
            {r.state === "EM_ROTA" && <Button variant="primary" busy={busy === `${r.id}-done`} onClick={() => void act(`${r.id}-done`, () => orders.transition(r.id, "CONCLUIDO"))}>Entregue</Button>}
            {r.deliveryIssue
              ? <Button variant="quiet" busy={busy === `${r.id}-res`} onClick={() => void act(`${r.id}-res`, () => gateway.resolveIssue(r.id))}>Resolver ocorrência</Button>
              : <Button variant="quiet" onClick={() => { setIssueFor(r.id); setIssueText(""); }}>Ocorrência</Button>}
          </div>}
          {!open && r.deliverer && <p className="entregadores__muted">Entregador: {r.deliverer.name}</p>}
          {issueFor === r.id && <form className="entregadores__issue-form" onSubmit={(e) => { e.preventDefault(); if (issueText.trim().length >= 3) void act(`${r.id}-issue`, () => gateway.reportIssue(r.id, issueText.trim())).then(() => setIssueFor(null)); }}>
            <label>O que aconteceu?<input autoFocus maxLength={200} value={issueText} placeholder="Ex.: cliente não atende, endereço errado" onChange={(e) => setIssueText(e.target.value)} /></label>
            <Button type="submit" variant="primary" busy={busy === `${r.id}-issue`} disabled={issueText.trim().length < 3}>Registrar</Button>
            <Button variant="quiet" onClick={() => setIssueFor(null)}>Cancelar</Button>
          </form>}
        </li>;
      })}
    </ul>
  </>;
}
