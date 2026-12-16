"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { joinedSeats, RESERVATION_STATUS_LABEL, ROOM_SHAPE_LABEL, ROOM_SHAPES, TABLE_JOIN_MAX, TABLE_KITCHEN_LABEL, TABLE_PAID_AWAITING_LABEL, TABLE_STATUS_LABEL, TABLE_STATUSES, TABLE_UNDELIVERED_STATUSES, type TableKitchenStage, type TableStatus } from "@meucardapio/shared-types";
import { statusLabel } from "@/core/domain/orderLabels";
import { useCurrentRole } from "@/core/session/useCurrentRole";
import { Button, PageHeading, StateMessage, StatusBadge } from "@/shared/design/components";
import { ServeAlert } from "@/features/operacao/servir/ServeAlert";
import { ConnectionNotice } from "@/features/pedidos/components/ConnectionNotice";
import { formatCents } from "@/shared/format/money";
import { STATUS_TOKEN_VAR } from "./scene/palette";
import type { FloorElement, FloorElementKind, SalaoTable, Selection, TableAccount, TableShape } from "./types";
import { resolveDrop } from "./dropTable";
import { SalaoHud } from "./SalaoHud";
import { clearAlert, joinTables, loadAccount, saveFloor, separateTables, useSalao } from "./useSalao";
import { groupOf, groupTables, heldReservation, joinCandidates, type TableGroup } from "./groups";
import { AddOrderDialog, ReservationsDrawer, TableCrew, timeOf } from "./SalaoExtras";
import { operationRequest } from "@/features/operacao/storeOperations";
import type { TeamMember } from "./types";
import "./salao.css";

// SALÃO 3D (tela nova). A biblioteca 3D só carrega nesta tela e só no navegador.
const SalaoCanvas = dynamic(() => import("./scene/SalaoCanvas"), { ssr: false, loading: () => <div className="salao-canvas salao-canvas--loading">Montando o salão…</div> });

const STATUS_TONE: Record<TableStatus, "neutral" | "success" | "warning" | "danger" | "info"> = {
  FREE: "success", OCCUPIED: "danger", WAITING: "info", RESERVED: "neutral", CALL_WAITER: "warning", ASK_BILL: "warning", INACTIVE: "neutral",
};
// pedido da conta: etapa da cozinha com o mesmo nome da etiqueta do 3D; os outros status com o rótulo de sempre
const KITCHEN_TONE: Record<TableKitchenStage, "info" | "warning" | "success"> = { CONFIRMADO: "info", EM_PREPARO: "warning", PRONTO: "success" };
const isKitchenStage = (s: string): s is TableKitchenStage => (TABLE_UNDELIVERED_STATUSES as readonly string[]).includes(s);
function OrderStage({ status }: { status: string }) {
  return isKitchenStage(status)
    ? <StatusBadge tone={KITCHEN_TONE[status]}>{TABLE_KITCHEN_LABEL[status]}</StatusBadge>
    : <StatusBadge tone="neutral">{statusLabel(status)}</StatusBadge>;
}
const SHAPE_LABEL: Record<TableShape, string> = { SQUARE: "Quadrada", ROUND: "Redonda", RECT: "Retangular" };
const ELEMENT_LABEL: Record<FloorElementKind, string> = { WALL: "Parede", COUNTER: "Balcão", PLANT: "Planta", DOOR: "Porta" };
const NEW_ELEMENT: Record<FloorElementKind, Omit<FloorElement, "posX" | "posZ">> = {
  WALL: { kind: "WALL", width: 4, depth: 0.15, rotation: 0 },
  COUNTER: { kind: "COUNTER", width: 3, depth: 0.8, rotation: 0 },
  PLANT: { kind: "PLANT", width: 0.8, depth: 0.8, rotation: 0 },
  DOOR: { kind: "DOOR", width: 1, depth: 0.12, rotation: 0 },
};
const rotate = (r: number, step: number) => (((r + step) % 360) + 360) % 360;

function since(iso: string | null) {
  if (!iso) return null;
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

export function SalaoPage() {
  const owner = useCurrentRole() === "OWNER";
  const { tables, setTables, elements, setElements, roomShape, setRoomShape, error, locked, reloadTables, reloadFloor, setHoldLayout, reservationRequests } = useSalao();
  const [selection, setSelection] = useState<Selection>(null);
  const [editing, setEditing] = useState(false);
  useEffect(() => setHoldLayout(editing), [editing, setHoldLayout]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [area, setArea] = useState<string>("");
  const [showReservations, setShowReservations] = useState(false);
  const [me, setMe] = useState<string | null>(null);
  const [team, setTeam] = useState<TeamMember[]>([]);
  useEffect(() => {
    void operationRequest<{ user: { userId: string } }>("/auth/me").then((r) => r.ok && setMe(r.data.user.userId));
  }, []);
  useEffect(() => {
    if (owner) void operationRequest<{ users: TeamMember[] }>("/api/users").then((r) => r.ok && setTeam(r.data.users));
  }, [owner]);

  const areas = useMemo(() => [...new Set((tables ?? []).map((t) => t.layout.area).filter((a): a is string => !!a))].sort(), [tables]);
  const visibleTables = useMemo(() => (tables ?? []).filter((t) => !area || t.layout.area === area), [tables, area]);
  const visibleElements = useMemo(() => elements.map((e, i) => ({ e, i })).filter(({ e }) => !area || !e.area || e.area === area), [elements, area]);
  const counts = useMemo(() => {
    const c = Object.fromEntries(TABLE_STATUSES.map((s) => [s, 0])) as Record<TableStatus, number>;
    for (const t of visibleTables) c[t.status] += 1;
    return c;
  }, [visibleTables]);
  const openCents = visibleTables.reduce((sum, t) => sum + t.accountCents, 0);
  const selectedTable = selection?.kind === "table" ? tables?.find((t) => t.id === selection.id) ?? null : null;
  // JUNTAR MESAS: fora do modo edição, tocar em qualquer mesa do grupo abre a conta do GRUPO (pela principal)
  const groups = useMemo(() => groupTables(tables ?? []), [tables]);
  const selectedGroup = selectedTable && !editing ? groupOf(groups, selectedTable.id) : null;
  const selectedElement = selection?.kind === "element" ? elements[selection.index] ?? null : null;

  function updateTable(id: string, patch: Partial<SalaoTable["layout"]>) {
    setTables((all) => (all ?? []).map((t) => (t.id === id ? { ...t, layout: { ...t.layout, ...patch } } : t)));
    setDirty(true);
  }
  function updateElement(index: number, patch: Partial<FloorElement>) {
    setElements((all) => all.map((e, i) => (i === index ? { ...e, ...patch } : e)));
    setDirty(true);
  }

  /** Mesa solta perto de outra: gruda do lado e junta (na hora, sem esperar o Salvar); se não pode juntar, é afastada. */
  async function dropTable(id: string) {
    if (!tables) return;
    const drop = resolveDrop(tables, id);
    if (drop.kind === "none") return;
    updateTable(id, { posX: drop.posX, posZ: drop.posZ });
    if (drop.kind === "push") {
      if (drop.reason) setMessage(drop.reason);
      return;
    }
    const result = await joinTables(drop.leaderId, [id]);
    if (!result.ok) {
      setMessage(result.error);
      return;
    }
    // só marca a junção aqui: recarregar as mesas perderia as posições ainda não salvas
    const members = new Set(result.data.group.tableIds);
    setTables((all) => (all ?? []).map((t) => (members.has(t.id) && t.id !== result.data.group.leaderId ? { ...t, joinedToId: result.data.group.leaderId } : t)));
    setMessage(`Mesas juntadas: ${result.data.group.label}.`);
  }

  async function save() {
    if (!tables) return;
    setSaving(true);
    const result = await saveFloor(tables, elements, roomShape);
    setSaving(false);
    if (!result.ok) return setMessage(result.error);
    setDirty(false);
    setEditing(false);
    setHoldLayout(false); // já: a recarga abaixo precisa trazer as posições salvas
    setMessage("Salão salvo.");
    await Promise.all([reloadTables(), reloadFloor()]);
  }
  async function cancelEdit() {
    setEditing(false);
    setHoldLayout(false); // já: a recarga abaixo desfaz as posições não salvas
    setDirty(false);
    setSelection(null);
    await Promise.all([reloadTables(), reloadFloor()]);
  }

  if (locked) {
    return (
      <main className="salao">
        <PageHeading title="Salão 3D" />
        <StateMessage tone="info" title="O salão 3D faz parte do plano Premium" action={<Link className="ds-button ds-button--primary" href="/dashboard/planos">Ver planos</Link>}>
          Veja as mesas do seu salão em 3D, com o status de cada uma em tempo real.
        </StateMessage>
      </main>
    );
  }

  // Pedidos de reserva do cliente aguardando a equipe: o botão mostra quantos.
  const reservationsButton = (
    <Button onClick={() => { setSelection(null); setShowReservations(true); }}
      aria-label={reservationRequests ? `Reservas, ${reservationRequests} ${reservationRequests === 1 ? "pedido aguardando" : "pedidos aguardando"} confirmação` : undefined}>
      Reservas{reservationRequests ? <> <StatusBadge tone="warning">{reservationRequests}</StatusBadge></> : null}
    </Button>
  );

  return (
    <main className="salao">
      <PageHeading
        title="Salão 3D"
        description="Acompanhe as mesas em tempo real. Arraste para girar o salão, botão direito (ou dois dedos) para mover, roda do mouse para aproximar e toque numa mesa para ver a conta."
        actions={
          owner ? (
            editing ? (
              <div className="salao__toolbar">
                <Button onClick={() => void cancelEdit()} disabled={saving}>Cancelar</Button>
                <Button variant="primary" busy={saving} disabled={!dirty} onClick={() => void save()}>Salvar salão</Button>
              </div>
            ) : (
              <div className="salao__toolbar">{reservationsButton}<Button onClick={() => { setEditing(true); setMessage(null); }}>Organizar salão</Button></div>
            )
          ) : (
            reservationsButton
          )
        }
      />

      <ConnectionNotice />
      {error ? <StateMessage tone="danger" title="Não foi possível carregar o salão">{error}</StateMessage> : null}
      {message ? <StateMessage tone="success" title={message} /> : null}
      {/* Aviso ao garçom: prato pronto na cozinha, com bipe e "Entregue na mesa" (some quando não há prato pronto). */}
      {!editing ? <ServeAlert /> : null}

      <div className="salao__summary" aria-label="Resumo do salão">
        {(["FREE", "OCCUPIED", "RESERVED", "WAITING", "CALL_WAITER", "ASK_BILL"] as TableStatus[]).map((s) => (
          <span key={s} className="salao__chip" style={{ ["--chip" as string]: `var(${STATUS_TOKEN_VAR[s]})` }}>
            <span className="salao__chip-dot" />
            {TABLE_STATUS_LABEL[s]}: <strong>{counts[s]}</strong>
          </span>
        ))}
        <span className="salao__chip salao__chip--money">Em aberto: <strong>{formatCents(openCents)}</strong></span>
        {areas.length ? (
          <label className="salao__area">
            Setor
            <select value={area} onChange={(e) => setArea(e.target.value)}>
              <option value="">Todos</option>
              {areas.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
        ) : null}
      </div>

      {editing ? (
        <div className="salao__editbar" role="radiogroup" aria-label="Formato do salão">
          <span className="salao__muted">Formato do salão:</span>
          {ROOM_SHAPES.map((s) => (
            <button key={s} type="button" role="radio" aria-checked={roomShape === s} className="salao__shape" onClick={() => { setRoomShape(s); setDirty(true); }}>
              <span className={`salao__shape-icon salao__shape-icon--${s.toLowerCase()}`} aria-hidden="true" />
              {ROOM_SHAPE_LABEL[s]}
            </button>
          ))}
          {roomShape === "U" ? <span className="salao__muted">O vão do U fica na frente: deixe as mesas nos braços e no fundo.</span> : null}
        </div>
      ) : null}
      {editing ? (
        <div className="salao__editbar" role="toolbar" aria-label="Adicionar ao salão">
          <span className="salao__muted">Arraste mesas e elementos no piso. Adicionar:</span>
          {(Object.keys(NEW_ELEMENT) as FloorElementKind[]).map((k) => (
            <Button key={k} onClick={() => {
              // nasce numa área livre: atrás da última fileira de mesas (o dono arrasta para o lugar)
              const zs = (tables ?? []).map((t) => t.layout.posZ);
              const xs = (tables ?? []).map((t) => t.layout.posX);
              const spot = { posX: xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0, posZ: (zs.length ? Math.max(...zs) : 0) + 2.5 + elements.length * 0.5 };
              setElements((all) => [...all, { ...NEW_ELEMENT[k], ...spot, area: area || null }]);
              setSelection({ kind: "element", index: elements.length });
              setDirty(true);
            }}>{ELEMENT_LABEL[k]}</Button>
          ))}
          <Link className="ds-button ds-button--secondary" href="/dashboard/mesas">Criar ou remover mesas</Link>
        </div>
      ) : null}

      <div className="salao__stage">
        {tables === null ? (
          <div className="salao-canvas salao-canvas--loading">Carregando mesas…</div>
        ) : tables.length === 0 ? (
          <StateMessage title="Nenhuma mesa cadastrada" action={<Link className="ds-button ds-button--primary" href="/dashboard/mesas">Cadastrar mesas</Link>} />
        ) : (
          <SalaoCanvas
            tables={visibleTables}
            elements={visibleElements.map(({ e }) => e)}
            selection={selection?.kind === "element" ? { kind: "element", index: visibleElements.findIndex(({ i }) => i === selection.index) } : selection}
            editing={editing}
            roomShape={roomShape}
            onSelect={(s) => { if (s) setShowReservations(false); setSelection(s?.kind === "element" ? { kind: "element", index: visibleElements[s.index]?.i ?? -1 } : s); }}
            onMoveTable={(id, posX, posZ) => updateTable(id, { posX, posZ })}
            onDropTable={(id) => void dropTable(id)}
            onMoveElement={(index, posX, posZ) => {
              const real = visibleElements[index]?.i;
              if (real !== undefined) updateElement(real, { posX, posZ });
            }}
          />
        )}
        {tables && tables.length > 0 && !editing ? <SalaoHud tables={visibleTables} /> : null}

        {selectedTable ? (
          editing ? (
            <TableEditor table={selectedTable} onChange={(patch) => updateTable(selectedTable.id, patch)} onClose={() => setSelection(null)} />
          ) : (
            selectedGroup ? (
              <TablePanel group={selectedGroup} candidates={joinCandidates(groups, selectedGroup)} owner={owner} me={me} team={team} onClose={() => setSelection(null)} onChanged={() => void reloadTables()} />
            ) : null
          )
        ) : null}
        {showReservations && tables ? <ReservationsDrawer tables={tables} owner={owner} requests={reservationRequests} onClose={() => setShowReservations(false)} onChanged={() => void reloadTables()} /> : null}
        {selectedElement && editing && selection?.kind === "element" ? (
          <ElementEditor
            element={selectedElement}
            onChange={(patch) => updateElement(selection.index, patch)}
            onRemove={() => {
              setElements((all) => all.filter((_, i) => i !== selection.index));
              setSelection(null);
              setDirty(true);
            }}
            onClose={() => setSelection(null)}
          />
        ) : null}
      </div>
    </main>
  );
}

function TablePanel({ group, candidates, owner, me, team, onClose, onChanged }: { group: TableGroup; candidates: SalaoTable[]; owner: boolean; me: string | null; team: TeamMember[]; onClose: () => void; onChanged: () => void }) {
  const table = group.leader;
  const joined = group.tables.length > 1;
  const pendingOrders = group.tables.reduce((sum, t) => sum + t.pendingOrders, 0);
  const [adding, setAdding] = useState(false);
  const [account, setAccount] = useState<TableAccount | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setAccount(null);
    void loadAccount(table.id).then((r) => {
      if (!alive) return;
      if (r.ok) setAccount(r.data);
      else setError(r.error);
    });
    return () => {
      alive = false;
    };
  }, [table.id, group.accountCents, pendingOrders, group.tables.length]);

  // aviso de qualquer mesa do grupo vale para o grupo: "Atendido" limpa o aviso em todas
  async function attend(kind: "CALL_WAITER" | "ASK_BILL") {
    setBusy(true);
    const targets = group.tables.filter((t) => (kind === "ASK_BILL" ? t.askBillAt : t.callWaiterAt));
    const results = await Promise.all(targets.map((t) => clearAlert(t.id, kind)));
    setBusy(false);
    const failed = results.find((r) => !r.ok);
    if (failed && !failed.ok) return setError(failed.error);
    onChanged();
  }
  const firstAlert = (kind: "ASK_BILL" | "CALL_WAITER") => {
    const at = (t: SalaoTable) => (kind === "ASK_BILL" ? t.askBillAt : t.callWaiterAt);
    const hit = group.tables.filter(at).sort((x, y) => at(x)!.localeCompare(at(y)!))[0]; // o aviso mais antigo
    if (!hit) return null;
    return { who: joined ? `A mesa ${hit.label} ` : "", time: since(at(hit)) };
  };
  const askBill = firstAlert("ASK_BILL");
  const callWaiter = firstAlert("CALL_WAITER");

  const opened = group.tables.map((t) => t.openedAt).filter((v): v is string => !!v).sort()[0] ?? null;
  const time = since(opened);
  const title = joined ? `Mesas ${group.label}` : `Mesa ${table.label}`;
  return (
    <aside className="salao-panel" aria-label={title}>
      <header className="salao-panel__head">
        <span className="salao-panel__number">{table.label}{joined ? <small>+{group.tables.length - 1}</small> : null}</span>
        <div>
          <h2>{title}</h2>
          <StatusBadge tone={STATUS_TONE[table.status]}>{TABLE_STATUS_LABEL[table.status]}</StatusBadge>
          {/* P15 (auditoria de exceções): mesa recebida com prato a caminho. Só o selo; o status e o 3D não mudam. */}
          {table.paidAwaitingOrders ? <StatusBadge tone="warning">{TABLE_PAID_AWAITING_LABEL}</StatusBadge> : null}
          <p className="salao__muted">
            {[table.layout.area, joined ? "juntas" : SHAPE_LABEL[table.layout.shape], `${group.seats} lugares`, time ? `aberta há ${time}` : null].filter(Boolean).join(" · ")}
          </p>
        </div>
        <Button variant="quiet" onClick={onClose}>Fechar</Button>
      </header>

      {askBill ? (
        <div className="salao-panel__alert">
          {askBill.who ? `${askBill.who}pediu` : "Pediu"} a conta há {askBill.time}.
          <Button busy={busy} onClick={() => void attend("ASK_BILL")}>Atendido</Button>
        </div>
      ) : null}
      {callWaiter ? (
        <div className="salao-panel__alert">
          {callWaiter.who ? `${callWaiter.who}chamou` : "Chamou"} o garçom há {callWaiter.time}.
          <Button busy={busy} onClick={() => void attend("CALL_WAITER")}>Atendido</Button>
        </div>
      ) : null}
      {error ? <StateMessage tone="danger" title="Algo deu errado">{error}</StateMessage> : null}
      {table.active ? <JoinTables group={group} candidates={candidates} onChanged={onChanged} /> : null}
      <TableCrew table={table} owner={owner} me={me} team={team} onChanged={onChanged} />
      <TableReservation group={group} onChanged={onChanged} />

      <h3 className="salao-panel__section">Pedidos da conta</h3>
      {!account ? (
        <p className="salao__muted">Carregando…</p>
      ) : account.orders.length === 0 ? (
        <p className="salao__muted">{account.pendingOrders ? `${account.pendingOrders} pedido(s) aguardando aceite.` : "Nenhum pedido em aberto."}</p>
      ) : (
        <ul className="salao-panel__orders">
          {account.orders.map((o) => (
            <li key={o.id}>
              <div className="salao-panel__order-head">
                <strong>Pedido #{o.code}</strong>
                <OrderStage status={o.status} />
                <span className="salao__muted">{new Date(o.createdAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}{o.customerName ? ` · ${o.customerName}` : ""}</span>
              </div>
              {o.items.map((it, i) => (
                <div key={i} className="salao-panel__item">
                  <span>{it.quantity}× {it.productName}</span>
                  <span>{formatCents(it.unitPriceCents * it.quantity)}</span>
                </div>
              ))}
            </li>
          ))}
        </ul>
      )}
      {account && account.pendingOrders > 0 && account.orders.length > 0 ? <p className="salao__muted">+ {account.pendingOrders} pedido(s) aguardando aceite.</p> : null}

      <div className="salao-panel__total">
        <span>Total parcial</span>
        <strong>{formatCents(account?.totalCents ?? group.accountCents)}</strong>
      </div>
      <div className="salao-panel__actions">
        {account?.pendingOrders ? <Link className="ds-button ds-button--secondary" href="/dashboard/pedidos">Aceitar pedidos</Link> : null}
        {table.active ? <Button onClick={() => setAdding(true)}>Adicionar pedido</Button> : null}
        <Link className="ds-button ds-button--primary" href={`/dashboard/mesas?mesa=${encodeURIComponent(table.id)}`}>Fechar conta</Link>
      </div>
      {adding ? <AddOrderDialog table={table} onClose={() => setAdding(false)} onDone={() => { setAdding(false); onChanged(); }} /> : null}
    </aside>
  );
}

/**
 * Reserva da mesa no painel. Se ela PRENDE a mesa agora (mesa "Reservada"), o gerente marca direto "Chegou" ou "Não veio"
 * (mesmo PATCH /api/reservations/:id da gaveta; quem pode é o que a API já deixa). Senão, só avisa a próxima reserva.
 */
function TableReservation({ group, onChanged }: { group: TableGroup; onChanged: () => void }) {
  const held = heldReservation(group);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setError(null), [held?.id]);
  if (!held) {
    const next = group.leader.nextReservation;
    return next ? <p className="salao__muted">Próxima reserva: {timeOf(next.startsAt)} · {next.customerName} · {next.partySize}p</p> : null;
  }
  const late = Date.parse(held.startsAt) < Date.now() ? since(held.startsAt) : null;
  async function mark(status: "SEATED" | "NO_SHOW") {
    setBusy(true);
    setError(null);
    const r = await operationRequest(`/api/reservations/${encodeURIComponent(held!.id)}`, "PATCH", { status });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onChanged();
  }
  return (
    <section className="salao-panel__reservation" aria-label="Reserva da mesa">
      <span>
        <strong>{TABLE_STATUS_LABEL.RESERVED}</strong> para {timeOf(held.startsAt)} · {held.customerName} · {held.partySize}p
        {late ? <span className="salao__muted"> · atrasada há {late}</span> : null}
      </span>
      <div className="salao-panel__actions">
        <Button variant="primary" busy={busy} onClick={() => void mark("SEATED")}>{RESERVATION_STATUS_LABEL.SEATED}</Button>
        <Button busy={busy} onClick={() => void mark("NO_SHOW")}>{RESERVATION_STATUS_LABEL.NO_SHOW}</Button>
      </div>
      {error ? <StateMessage tone="danger" title="Não foi possível marcar a reserva">{error}</StateMessage> : null}
    </section>
  );
}

/** JUNTAR MESAS (dia a dia): escolher as mesas que ficam juntas com esta; a conta vira uma só até receber. */
function JoinTables({ group, candidates, onChanged }: { group: TableGroup; candidates: SalaoTable[]; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const joined = group.tables.length > 1;
  const room = TABLE_JOIN_MAX - group.tables.length;
  // grupo trocou (outra mesa, ou juntou/separou): recomeça a escolha
  const groupKey = group.tables.map((t) => t.id).join(",");
  useEffect(() => {
    setOpen(false);
    setPicked([]);
    setError(null);
  }, [groupKey]);

  const chosen = candidates.filter((t) => picked.includes(t.id));
  const preview = [...group.tables, ...chosen];
  const toggle = (id: string) => setPicked((all) => (all.includes(id) ? all.filter((x) => x !== id) : all.length < room ? [...all, id] : all));

  async function run(action: () => Promise<{ ok: true } | { ok: false; error: string }>) {
    setBusy(true);
    setError(null);
    const r = await action();
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setOpen(false);
    setPicked([]);
    onChanged();
  }

  return (
    <section className="salao-join" aria-label="Juntar mesas">
      {joined ? (
        <p className="salao-join__info">
          <strong>Mesas juntas: {group.label}</strong> · {group.seats} lugares. A conta é uma só; ao receber, elas se separam sozinhas.
        </p>
      ) : null}
      {open ? (
        <>
          <p className="salao-panel__section">Juntar com qual mesa?</p>
          {candidates.length === 0 ? (
            <p className="salao__muted">Nenhuma mesa livre para juntar agora.</p>
          ) : (
            <div className="salao-join__list">
              {candidates.map((t) => (
                <button key={t.id} type="button" className="salao-join__pick" aria-pressed={picked.includes(t.id)} disabled={!picked.includes(t.id) && picked.length >= room} onClick={() => toggle(t.id)}>
                  {t.label}
                  <small>{t.layout.seats} lug.</small>
                </button>
              ))}
            </div>
          )}
          {chosen.length ? (
            <p className="salao-join__preview">Ficam juntas: <strong>{preview.map((t) => t.label).join(" + ")}</strong> · {joinedSeats(preview.map((t) => t.layout.seats))} lugares</p>
          ) : null}
          <div className="salao-panel__actions">
            <Button variant="quiet" disabled={busy} onClick={() => { setOpen(false); setPicked([]); }}>Cancelar</Button>
            <Button variant="primary" busy={busy} disabled={!chosen.length} onClick={() => void run(() => joinTables(group.leader.id, chosen.map((t) => t.id)))}>Juntar mesas</Button>
          </div>
        </>
      ) : (
        <div className="salao-panel__actions salao-join__actions">
          {room > 0 ? <Button onClick={() => setOpen(true)}>{joined ? "Juntar mais uma mesa" : "Juntar mesas"}</Button> : null}
          {joined ? <Button busy={busy} onClick={() => void run(() => separateTables(group.leader.id))}>Separar mesas</Button> : null}
        </div>
      )}
      {error ? <StateMessage tone="danger" title="Não deu para juntar">{error}</StateMessage> : null}
    </section>
  );
}

function TableEditor({ table, onChange, onClose }: { table: SalaoTable; onChange: (patch: Partial<SalaoTable["layout"]>) => void; onClose: () => void }) {
  const l = table.layout;
  return (
    <aside className="salao-panel" aria-label={`Organizar mesa ${table.label}`}>
      <header className="salao-panel__head">
        <span className="salao-panel__number">{table.label}</span>
        <h2>Mesa {table.label}</h2>
        <Button variant="quiet" onClick={onClose}>Fechar</Button>
      </header>
      <div className="salao-panel__form">
        <label>Formato
          <select value={l.shape} onChange={(e) => onChange({ shape: e.target.value as TableShape })}>
            {(Object.keys(SHAPE_LABEL) as TableShape[]).map((s) => <option key={s} value={s}>{SHAPE_LABEL[s]}</option>)}
          </select>
        </label>
        <label>Lugares
          <input type="number" min={1} max={20} value={l.seats} onChange={(e) => onChange({ seats: Math.min(20, Math.max(1, Number(e.target.value) || 1)) })} />
        </label>
        <label>Setor (opcional)
          <input type="text" maxLength={40} value={l.area ?? ""} placeholder="Ex.: Salão, Varanda" onChange={(e) => onChange({ area: e.target.value.trim() ? e.target.value : null })} />
        </label>
        <div className="salao-panel__row">
          <span>Girar</span>
          <Button onClick={() => onChange({ rotation: rotate(l.rotation, -45) })}>↺ 45°</Button>
          <Button onClick={() => onChange({ rotation: rotate(l.rotation, 45) })}>↻ 45°</Button>
        </div>
        <p className="salao__muted">Para mudar de lugar, arraste a mesa no piso.</p>
      </div>
    </aside>
  );
}

function ElementEditor({ element, onChange, onRemove, onClose }: { element: FloorElement; onChange: (patch: Partial<FloorElement>) => void; onRemove: () => void; onClose: () => void }) {
  const size = (v: string) => Math.min(100, Math.max(0.1, Number(v.replace(",", ".")) || 0.1));
  return (
    <aside className="salao-panel" aria-label={ELEMENT_LABEL[element.kind]}>
      <header className="salao-panel__head">
        <h2>{ELEMENT_LABEL[element.kind]}</h2>
        <Button variant="quiet" onClick={onClose}>Fechar</Button>
      </header>
      <div className="salao-panel__form">
        <label>Comprimento (m)
          <input type="number" step={0.25} min={0.1} max={100} value={element.width} onChange={(e) => onChange({ width: size(e.target.value) })} />
        </label>
        {element.kind !== "PLANT" ? (
          <label>Profundidade (m)
            <input type="number" step={0.05} min={0.1} max={100} value={element.depth} onChange={(e) => onChange({ depth: size(e.target.value) })} />
          </label>
        ) : null}
        <div className="salao-panel__row">
          <span>Girar</span>
          <Button onClick={() => onChange({ rotation: rotate(element.rotation, -90) })}>↺ 90°</Button>
          <Button onClick={() => onChange({ rotation: rotate(element.rotation, 45) })}>↻ 45°</Button>
        </div>
        <Button variant="danger" onClick={onRemove}>Remover</Button>
      </div>
    </aside>
  );
}
