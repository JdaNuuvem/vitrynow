"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { FLOOR_LEVEL_LABEL, FLOOR_MAX_ELEMENTS, FLOOR_UPSTAIRS_IN_USE_MESSAGE, joinedSeats, RESERVATION_STATUS_LABEL, ROOM_SHAPE_LABEL, ROOM_SHAPES, TABLE_JOIN_MAX, TABLE_KITCHEN_LABEL, TABLE_PAID_AWAITING_LABEL, TABLE_STATUS_LABEL, TABLE_STATUSES, TABLE_UNDELIVERED_STATUSES, type FloorLevel, type RoomSize, type TableKitchenStage, type TableStatus } from "@meucardapio/shared-types";
import { statusLabel } from "@/core/domain/orderLabels";
import { useCurrentRole } from "@/core/session/useCurrentRole";
import { Button, PageHeading, StateMessage, StatusBadge } from "@/shared/design/components";
import { ServeAlert } from "@/features/operacao/servir/ServeAlert";
import { ConnectionNotice } from "@/features/pedidos/components/ConnectionNotice";
import { formatCents } from "@/shared/format/money";
import { STATUS_TOKEN_VAR } from "./scene/palette";
import { levelOf, type FloorElement, type FloorElementKind, type SalaoTable, type Selection, type TableAccount, type TableShape } from "./types";
import { autoRoomBox, fitRoomSize, insideRoom, roomPlan, sizedRoomBox } from "./scene/roomPlan";
import { FloorSwitch, RoomSettingsBar } from "./RoomSettings";
import { resolveDrop } from "./dropTable";
import { tableDisplayName } from "@/features/loja/publicPaths";
import { collision, elementKey, elementRect, freeSpot, pieces, tableBlocker, tableKey, tableRect, type Piece } from "./construcao/collision";
import { applyLayouts, emptyHistory, record, redo, snapshotOf, undo, type History } from "./construcao/history";
import { buildCommand, SHORTCUTS_HINT, typingTarget, type BuildCommand } from "./construcao/shortcuts";
import type { CameraApi } from "./scene/CameraRig";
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
const ELEMENT_LABEL: Record<FloorElementKind, string> = { WALL: "Parede", COUNTER: "Balcão", PLANT: "Planta", DOOR: "Porta", STAIRS: "Escada" };
/** "em cima da parede", "do balcão"... (mensagem de quando algo é afastado ao soltar) */
const ON_TOP: Record<FloorElementKind, string> = { WALL: "da parede", COUNTER: "do balcão", PLANT: "da planta", DOOR: "da porta", STAIRS: "da escada" };
const NEW_ELEMENT: Record<FloorElementKind, Omit<FloorElement, "posX" | "posZ">> = {
  WALL: { kind: "WALL", width: 4, depth: 0.15, rotation: 0 },
  COUNTER: { kind: "COUNTER", width: 3, depth: 0.8, rotation: 0 },
  PLANT: { kind: "PLANT", width: 0.8, depth: 0.8, rotation: 0 },
  DOOR: { kind: "DOOR", width: 1, depth: 0.12, rotation: 0 },
  // escada reta: 1,2 m de largura, 3,6 m de comprimento (sobe para o fundo, no sentido de -z antes de girar)
  STAIRS: { kind: "STAIRS", width: 1.2, depth: 3.6, rotation: 0 },
};
const rotate = (r: number, step: number) => (((r + step) % 360) + 360) % 360;

function since(iso: string | null) {
  if (!iso) return null;
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

export function SalaoPage() {
  const owner = useCurrentRole() === "OWNER";
  const { tables, setTables, elements, setElements, roomShape, setRoomShape, roomSize, setRoomSize, floorCount, setFloorCount, error, locked, reloadTables, reloadFloor, setHoldLayout, reservationRequests } = useSalao();
  const [selection, setSelection] = useState<Selection>(null);
  const [editing, setEditing] = useState(false);
  useEffect(() => setHoldLayout(editing), [editing, setHoldLayout]);
  const [dirty, setDirty] = useState(false);
  // ORGANIZAR SALÃO (modo construção): desfazer/refazer, atalhos de teclado e colisão (pasta construcao/)
  const history = useRef<History>(emptyHistory());
  const [, setHistoryVersion] = useState(0);
  const camera = useRef<CameraApi>(null);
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

  // ANDARES: com dois, a tela mostra um andar por vez (o seletor fica acima do salão)
  const [level, setLevel] = useState<FloorLevel>(1);
  const shownLevel: FloorLevel = floorCount === 2 ? level : 1;
  const onLevel = (x: { floor?: FloorLevel } | { layout: { floor?: FloorLevel } }) => floorCount === 1 || levelOf(x) === shownLevel;
  const shownElement = (e: FloorElement) => (!area || !e.area || e.area === area) && onLevel(e);
  const areas = useMemo(() => [...new Set((tables ?? []).map((t) => t.layout.area).filter((a): a is string => !!a))].sort(), [tables]);
  const visibleTables = useMemo(() => (tables ?? []).filter((t) => (!area || t.layout.area === area) && onLevel(t)), [tables, area, floorCount, shownLevel]); // eslint-disable-line react-hooks/exhaustive-deps
  const visibleElements = useMemo(() => elements.map((e, i) => ({ e, i })).filter(({ e }) => shownElement(e)), [elements, area, floorCount, shownLevel]); // eslint-disable-line react-hooks/exhaustive-deps
  // paredes automáticas: as mesmas nos dois andares (todas as mesas e elementos do setor, de qualquer andar)
  const footprint = useMemo(() => [
    ...(tables ?? []).filter((t) => !area || t.layout.area === area).map((t) => ({ x: t.layout.posX, z: t.layout.posZ })),
    ...elements.filter((e) => !area || !e.area || e.area === area).map((e) => ({ x: e.posX, z: e.posZ })),
  ], [tables, elements, area]);
  // avisos (chamou o garçom / pediu a conta) de cada andar: o seletor mostra os do andar que não está na tela
  const floorAlerts = useMemo(() => {
    const n: Record<FloorLevel, number> = { 1: 0, 2: 0 };
    for (const t of tables ?? []) if (t.status === "CALL_WAITER" || t.status === "ASK_BILL") n[levelOf(t)] += 1;
    return n;
  }, [tables]);
  const upstairs = (tables ?? []).filter((t) => levelOf(t) === 2).length + elements.filter((e) => levelOf(e) === 2).length;
  // tamanho fixo: o que ficou fora das paredes (todas as mesas e elementos, dos dois andares)
  const outside = useMemo(() => {
    if (!roomSize) return 0;
    const plan = roomPlan(sizedRoomBox(roomSize, roomShape), roomShape);
    return (tables ?? []).filter((t) => !insideRoom(plan, t.layout.posX, t.layout.posZ)).length + elements.filter((e) => !insideRoom(plan, e.posX, e.posZ)).length;
  }, [tables, elements, roomSize, roomShape]);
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

  // ---------- modo construção: histórico ----------
  const snapshot = () => snapshotOf(tables ?? [], elements, roomShape, roomSize, floorCount);
  /** Guarda a planta de ANTES de uma mudança (mesma `key` logo em seguida = um passo só). */
  function checkpoint(key: string) {
    history.current = record(history.current, snapshot(), key, Date.now());
    setHistoryVersion((v) => v + 1);
  }
  function resetHistory() {
    history.current = emptyHistory();
    setHistoryVersion((v) => v + 1);
  }
  function restore(step: "undo" | "redo") {
    const result = (step === "undo" ? undo : redo)(history.current, snapshot());
    if (!result) return;
    history.current = result.history;
    setHistoryVersion((v) => v + 1);
    setTables((all) => applyLayouts(all ?? [], result.snapshot));
    setElements(result.snapshot.elements);
    setRoomShape(result.snapshot.roomShape);
    setRoomSize(result.snapshot.roomSize);
    setFloorCount(result.snapshot.floorCount);
    // a mesa continua selecionada (dá para seguir girando/movendo); elemento que deixou de existir solta a seleção
    setSelection((s) => (s?.kind === "element" && s.index >= result.snapshot.elements.length ? null : s));
    setDirty(true);
  }

  // ---------- modo construção: colisão (só com o que está na tela: o setor escolhido) ----------
  const placed = (list: FloorElement[] = elements) => pieces(visibleTables, list.filter(shownElement));
  const visibleKey = (real: number) => elementKey(visibleElements.findIndex(({ i }) => i === real));
  const onTop = (hit: Piece) => (hit.kind === "TABLE" ? `da mesa ${visibleTables.find((t) => tableKey(t.id) === hit.key)?.label ?? ""}`.trim() : ON_TOP[hit.kind]);

  /** Elemento solto em cima de outra coisa vai para o lugar livre mais perto. */
  function settleElement(real: number, list: FloorElement[] = elements) {
    const e = list[real];
    if (!e) return;
    const all = placed(list);
    const key = visibleKey(real);
    const hit = collision(e.kind, elementRect(e), all, key);
    if (!hit) return;
    const spot = freeSpot(e.kind, elementRect(e), all, key);
    if (!spot) return setMessage(`Em cima ${onTop(hit)} não dá e não há lugar livre perto: arraste para outro lugar.`);
    updateElement(real, { posX: spot.x, posZ: spot.z });
    setMessage(`Em cima ${onTop(hit)} não dá: foi para o lugar livre mais perto.`);
  }

  /** Mesa numa posição: não pode ficar em cima de parede, balcão, planta ou porta (mesa com mesa: juntar/afastar). */
  function tableSpot(id: string, posX: number, posZ: number) {
    const me = visibleTables.find((t) => t.id === id);
    if (!me) return { posX, posZ, hit: null as Piece | null };
    const moved = { ...me, layout: { ...me.layout, posX, posZ } };
    const all = pieces(visibleTables.map((t) => (t.id === id ? moved : t)), visibleElements.map(({ e }) => e));
    const hit = tableBlocker(visibleTables, visibleElements.map(({ e }) => e), id, { posX, posZ });
    if (!hit) return { posX, posZ, hit };
    const spot = freeSpot("TABLE", tableRect(moved), all, tableKey(id));
    return spot ? { posX: spot.x, posZ: spot.z, hit } : { posX, posZ, hit };
  }

  // ---------- modo construção: comandos (teclado e botões) ----------
  function runCommand(cmd: BuildCommand) {
    if (cmd.kind === "undo" || cmd.kind === "redo") return restore(cmd.kind);
    if (cmd.kind === "deselect") return setSelection(null);
    if (!selection) return;
    if (selection.kind === "table") {
      const t = tables?.find((x) => x.id === selection.id);
      if (!t) return;
      if (cmd.kind === "remove" || cmd.kind === "duplicate") return setMessage("Mesas são criadas e removidas na tela Mesas.");
      if (cmd.kind === "rotate") {
        checkpoint(`rotate:${t.id}`);
        return updateTable(t.id, { rotation: rotate(t.layout.rotation, cmd.degrees) });
      }
      // setas: anda no grid; não entra em cima de outra coisa nem de outra mesa
      const posX = Math.round((t.layout.posX + cmd.dx) * 100) / 100;
      const posZ = Math.round((t.layout.posZ + cmd.dz) * 100) / 100;
      const bump = tableBlocker(visibleTables, visibleElements.map(({ e }) => e), t.id, { posX, posZ });
      if (bump) return setMessage(`A mesa não passa: ficaria perto demais ${onTop(bump)}.`);
      checkpoint(`nudge:${t.id}`);
      return updateTable(t.id, { posX, posZ });
    }
    const real = selection.index;
    const e = elements[real];
    if (!e) return;
    if (cmd.kind === "remove") {
      checkpoint(`remove:${Date.now()}`);
      setElements((all) => all.filter((_, i) => i !== real));
      setSelection(null);
      return setDirty(true);
    }
    if (cmd.kind === "duplicate") return duplicateElement(real);
    if (cmd.kind === "rotate") {
      checkpoint(`rotate:e${real}`);
      const next = elements.map((x, i) => (i === real ? { ...x, rotation: rotate(x.rotation, cmd.degrees) } : x));
      setElements(next);
      setDirty(true);
      return settleElement(real, next);
    }
    const next = { ...e, posX: Math.round((e.posX + cmd.dx) * 100) / 100, posZ: Math.round((e.posZ + cmd.dz) * 100) / 100 };
    const list = elements.map((x, i) => (i === real ? next : x));
    const bump = collision(e.kind, elementRect(next), placed(list), visibleKey(real));
    if (bump) return setMessage(`Não passa: ficaria em cima ${onTop(bump)}.`);
    checkpoint(`nudge:e${real}`);
    updateElement(real, { posX: next.posX, posZ: next.posZ });
  }

  function duplicateElement(real: number) {
    const e = elements[real];
    if (!e) return;
    if (elements.length >= FLOOR_MAX_ELEMENTS) return setMessage(`O salão tem no máximo ${FLOOR_MAX_ELEMENTS} elementos.`);
    const copy: FloorElement = { ...e, id: undefined, posX: e.posX + 0.5, posZ: e.posZ + 0.5 };
    const all = placed([...elements, copy]);
    const spot = freeSpot(copy.kind, elementRect(copy), all, elementKey(all.length - visibleTables.length - 1));
    if (spot) Object.assign(copy, { posX: spot.x, posZ: spot.z });
    checkpoint(`duplicate:${Date.now()}`);
    setElements((list) => [...list, copy]);
    setSelection({ kind: "element", index: elements.length });
    setDirty(true);
  }

  // atalhos de teclado do modo organizar (a função mais nova fica no ref: o ouvinte é registrado uma vez por entrada no modo)
  const commandRef = useRef({ run: runCommand, selected: !!selection });
  commandRef.current = { run: runCommand, selected: !!selection };
  useEffect(() => {
    if (!editing) return;
    const onKey = (ev: KeyboardEvent) => {
      // diálogo modal aberto por cima (adicionar pedido, menu do celular): o atalho é dele
      if (ev.defaultPrevented || typingTarget(ev.target) || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const cmd = buildCommand(ev, camera.current?.azimuth() ?? Math.PI / 4);
      // sem nada selecionado, setas e Delete continuam rolando a página/apagando como sempre
      if (!cmd || (!commandRef.current.selected && cmd.kind !== "undo" && cmd.kind !== "redo")) return;
      ev.preventDefault();
      commandRef.current.run(cmd);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editing]);

  // ---------- modo construção: tamanho e andares do salão ----------
  /** Automático → em metros: começa do tamanho das paredes de agora e a planta vai para o centro (onde as paredes fixas ficam). */
  function fitRoom() {
    const fit = fitRoomSize([...(tables ?? []).map((t) => ({ x: t.layout.posX, z: t.layout.posZ })), ...elements.map((e) => ({ x: e.posX, z: e.posZ }))]);
    const move = (v: number, d: number) => Math.round((v + d) * 100) / 100;
    checkpoint(`size:fit:${Date.now()}`);
    if (fit.dx || fit.dz) {
      setTables((all) => (all ?? []).map((t) => ({ ...t, layout: { ...t.layout, posX: move(t.layout.posX, fit.dx), posZ: move(t.layout.posZ, fit.dz) } })));
      setElements((all) => all.map((e) => ({ ...e, posX: move(e.posX, fit.dx), posZ: move(e.posZ, fit.dz) })));
    }
    setRoomSize(fit.size);
    setDirty(true);
  }
  function resizeRoom(size: RoomSize | null, key: string) {
    checkpoint(key);
    setRoomSize(size);
    setDirty(true);
  }
  function changeFloors(n: FloorLevel) {
    if (n === 1 && upstairs) return setMessage(FLOOR_UPSTAIRS_IN_USE_MESSAGE);
    checkpoint(`floors:${Date.now()}`);
    setFloorCount(n);
    setLevel(n); // 2 andares: já mostra o andar de cima (vazio) para montar
    setSelection(null);
    setDirty(true);
    setMessage(n === 2 ? "Andar de cima criado. Adicione elementos aqui ou leve mesas para cá no painel da mesa (Andar)." : null);
  }
  /** Mesa ou elemento trocou de andar: sai da tela (o seletor de andar leva até ele). */
  function sentToLevel(what: string, to: FloorLevel) {
    setSelection(null);
    setMessage(`${what} foi para o ${FLOOR_LEVEL_LABEL[to].toLowerCase()}.`);
  }

  /** Mesa solta perto de outra: gruda do lado e junta (na hora, sem esperar o Salvar); se não pode juntar, é afastada. */
  async function dropTable(id: string) {
    if (!tables) return;
    const drop = resolveDrop(tables, id);
    if (drop.kind !== "join") {
      // sem juntar: a posição final também não pode ficar em cima de parede, balcão, planta ou porta
      const me = tables.find((t) => t.id === id);
      if (!me) return;
      const want = drop.kind === "push" ? { posX: drop.posX, posZ: drop.posZ } : { posX: me.layout.posX, posZ: me.layout.posZ };
      const spot = tableSpot(id, want.posX, want.posZ);
      if (spot.posX !== me.layout.posX || spot.posZ !== me.layout.posZ) updateTable(id, { posX: spot.posX, posZ: spot.posZ });
      if (spot.hit) setMessage(spot.hit.kind === "TABLE" ? `Perto demais ${onTop(spot.hit)}: a mesa foi para o lugar livre mais perto.` : `Em cima ${onTop(spot.hit)} não dá: a mesa foi para o lugar livre mais perto.`);
      else if (drop.kind === "push" && drop.reason) setMessage(drop.reason);
      return;
    }
    updateTable(id, { posX: drop.posX, posZ: drop.posZ });
    const result = await joinTables(drop.leaderId, [id]);
    if (!result.ok) {
      setMessage(result.error);
      return;
    }
    // só marca a junção aqui: recarregar as mesas perderia as posições ainda não salvas
    const members = new Set(result.data.group.tableIds);
    setTables((all) => (all ?? []).map((t) => (members.has(t.id) && t.id !== result.data.group.leaderId ? { ...t, joinedToId: result.data.group.leaderId } : t)));
    setMessage(`Mesas juntadas: ${result.data.group.label}.`);
    resetHistory(); // juntar é feito na hora no servidor: o desfazer recomeça daqui (separar é no painel da mesa)
  }

  async function save() {
    if (!tables) return;
    setSaving(true);
    const result = await saveFloor(tables, elements, roomShape, { size: roomSize, floorCount });
    setSaving(false);
    if (!result.ok) return setMessage(result.error);
    setDirty(false);
    setEditing(false);
    resetHistory();
    setHoldLayout(false); // já: a recarga abaixo precisa trazer as posições salvas
    setMessage("Salão salvo.");
    await Promise.all([reloadTables(), reloadFloor()]);
  }
  async function cancelEdit() {
    setEditing(false);
    resetHistory();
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
                <Button variant="quiet" aria-keyshortcuts="Control+Z" title="Desfazer (Ctrl+Z)" disabled={!history.current.past.length} onClick={() => restore("undo")}>Desfazer</Button>
                <Button variant="quiet" aria-keyshortcuts="Control+Shift+Z" title="Refazer (Ctrl+Shift+Z)" disabled={!history.current.future.length} onClick={() => restore("redo")}>Refazer</Button>
                <Button onClick={() => void cancelEdit()} disabled={saving}>Cancelar</Button>
                <Button variant="primary" busy={saving} disabled={!dirty} onClick={() => void save()}>Salvar salão</Button>
              </div>
            ) : (
              <div className="salao__toolbar">{reservationsButton}<Button onClick={() => { setEditing(true); resetHistory(); setMessage(null); }}>Organizar salão</Button></div>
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
      <ServeAlert />

      <div className="salao__summary" aria-label="Resumo do salão">
        {(["FREE", "OCCUPIED", "RESERVED", "WAITING", "CALL_WAITER", "ASK_BILL"] as TableStatus[]).map((s) => (
          <span key={s} className="salao__chip" style={{ ["--chip" as string]: `var(${STATUS_TOKEN_VAR[s]})` }}>
            <span className="salao__chip-dot" />
            {TABLE_STATUS_LABEL[s]}: <strong>{counts[s]}</strong>
          </span>
        ))}
        {floorCount === 2 ? <FloorSwitch level={shownLevel} alerts={floorAlerts} onChange={(n) => { setLevel(n); setSelection(null); }} /> : null}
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
            <button key={s} type="button" role="radio" aria-checked={roomShape === s} className="salao__shape" onClick={() => { checkpoint("shape"); setRoomShape(s); setDirty(true); }}>
              <span className={`salao__shape-icon salao__shape-icon--${s.toLowerCase()}`} aria-hidden="true" />
              {ROOM_SHAPE_LABEL[s]}
            </button>
          ))}
          {roomShape === "U" ? <span className="salao__muted">O vão do U fica na frente: deixe as mesas nos braços e no fundo.</span> : null}
        </div>
      ) : null}
      {editing ? (
        <RoomSettingsBar
          roomShape={roomShape}
          roomSize={roomSize}
          floorCount={floorCount}
          upstairs={upstairs}
          outside={outside}
          onAuto={() => resizeRoom(null, `size:auto:${Date.now()}`)}
          onFit={fitRoom}
          onSize={(size, key) => resizeRoom(size, key)}
          onFloors={changeFloors}
        />
      ) : null}
      {editing ? (
        <div className="salao__editbar" role="toolbar" aria-label="Adicionar ao salão">
          <span className="salao__muted">Arraste mesas e elementos no piso. Adicionar:</span>
          {(Object.keys(NEW_ELEMENT) as FloorElementKind[]).map((k) => (
            <Button key={k} onClick={() => {
              // nasce numa área livre: atrás da última fileira de mesas (o dono arrasta para o lugar)
              const zs = visibleTables.map((t) => t.layout.posZ);
              const xs = visibleTables.map((t) => t.layout.posX);
              // andar ainda vazio: no meio do salão
              const middle = roomSize ? { cx: 0, cz: 0 } : autoRoomBox(footprint);
              const want = { ...NEW_ELEMENT[k], posX: xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : middle.cx, posZ: zs.length ? Math.max(...zs) + 2.5 : middle.cz, area: area || null, floor: shownLevel };
              if (elements.length >= FLOOR_MAX_ELEMENTS) return setMessage(`O salão tem no máximo ${FLOOR_MAX_ELEMENTS} elementos.`);
              const free = freeSpot(want.kind, elementRect(want), placed(), "novo");
              const spot = free ? { posX: free.x, posZ: free.z } : { posX: want.posX, posZ: want.posZ + elements.length * 0.5 };
              checkpoint(`add:${Date.now()}`);
              setElements((all) => [...all, { ...want, ...spot }]);
              setSelection({ kind: "element", index: elements.length });
              setDirty(true);
            }}>{ELEMENT_LABEL[k]}</Button>
          ))}
          <Link className="ds-button ds-button--secondary" href="/dashboard/mesas">Criar ou remover mesas</Link>
          <span className="salao__muted salao__hint">{SHORTCUTS_HINT}</span>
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
            roomSize={roomSize}
            footprint={footprint}
            viewKey={`${shownLevel}:${area}`}
            onSelect={(s) => { if (s) setShowReservations(false); setSelection(s?.kind === "element" ? { kind: "element", index: visibleElements[s.index]?.i ?? -1 } : s); }}
            onMoveTable={(id, posX, posZ) => updateTable(id, { posX, posZ })}
            onDropTable={(id) => void dropTable(id)}
            onDragStart={() => checkpoint(`drag:${Date.now()}`)}
            onDropElement={(index) => {
              const real = visibleElements[index]?.i;
              if (real !== undefined) settleElement(real);
            }}
            cameraRef={camera}
            onMoveElement={(index, posX, posZ) => {
              const real = visibleElements[index]?.i;
              if (real !== undefined) updateElement(real, { posX, posZ });
            }}
          />
        )}
        {tables && tables.length > 0 ? <SalaoHud tables={visibleTables} /> : null}

        {selectedTable ? (
          editing ? (
            <TableEditor table={selectedTable} floorCount={floorCount} onChange={(patch) => {
              checkpoint(`table:${selectedTable.id}:${Object.keys(patch).join()}`);
              updateTable(selectedTable.id, patch);
              if (patch.floor && patch.floor !== shownLevel) sentToLevel(`A mesa ${selectedTable.label}`, patch.floor);
            }} onClose={() => setSelection(null)} />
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
            floorCount={floorCount}
            onChange={(patch) => {
              if (patch.floor && patch.floor !== shownLevel) {
                checkpoint(`element:${selection.index}:floor`);
                updateElement(selection.index, patch);
                return sentToLevel(ELEMENT_LABEL[selectedElement.kind], patch.floor);
              }
              checkpoint(`element:${selection.index}:${Object.keys(patch).join()}`);
              updateElement(selection.index, patch);
              // girou ou cresceu em cima de outra coisa: sai para o lugar livre mais perto
              if (patch.rotation !== undefined) settleElement(selection.index, elements.map((x, i) => (i === selection.index ? { ...x, ...patch } : x)));
            }}
            onDuplicate={() => duplicateElement(selection.index)}
            onRemove={() => runCommand({ kind: "remove" })}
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
  const title = joined ? `Mesas ${group.label}` : tableDisplayName(table.label);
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

/** Andar da mesa ou do elemento (só com dois andares). */
function LevelField({ value, onChange }: { value: FloorLevel; onChange: (level: FloorLevel) => void }) {
  return (
    <label>Andar
      <select value={value} onChange={(e) => onChange(Number(e.target.value) === 2 ? 2 : 1)}>
        {([1, 2] as const).map((n) => <option key={n} value={n}>{FLOOR_LEVEL_LABEL[n]}</option>)}
      </select>
    </label>
  );
}

function TableEditor({ table, floorCount, onChange, onClose }: { table: SalaoTable; floorCount: FloorLevel; onChange: (patch: Partial<SalaoTable["layout"]>) => void; onClose: () => void }) {
  const l = table.layout;
  return (
    <aside className="salao-panel" aria-label={`Organizar mesa ${table.label}`}>
      <header className="salao-panel__head">
        <span className="salao-panel__number">{table.label}</span>
        <h2>{tableDisplayName(table.label)}</h2>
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
        {floorCount === 2 ? <LevelField value={l.floor ?? 1} onChange={(floor) => onChange({ floor })} /> : null}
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

function ElementEditor({ element, floorCount, onChange, onDuplicate, onRemove, onClose }: { element: FloorElement; floorCount: FloorLevel; onChange: (patch: Partial<FloorElement>) => void; onDuplicate: () => void; onRemove: () => void; onClose: () => void }) {
  const size = (v: string) => Math.min(100, Math.max(0.1, Number(v.replace(",", ".")) || 0.1));
  const stairs = element.kind === "STAIRS"; // escada: largura (de lado a lado) e comprimento (do pé ao topo)
  return (
    <aside className="salao-panel" aria-label={ELEMENT_LABEL[element.kind]}>
      <header className="salao-panel__head">
        <h2>{ELEMENT_LABEL[element.kind]}</h2>
        <Button variant="quiet" onClick={onClose}>Fechar</Button>
      </header>
      <div className="salao-panel__form">
        <label>{stairs ? "Largura (m)" : "Comprimento (m)"}
          <input type="number" step={0.25} min={0.1} max={100} value={element.width} onChange={(e) => onChange({ width: size(e.target.value) })} />
        </label>
        {element.kind !== "PLANT" ? (
          <label>{stairs ? "Comprimento (m)" : "Profundidade (m)"}
            <input type="number" step={stairs ? 0.25 : 0.05} min={0.1} max={100} value={element.depth} onChange={(e) => onChange({ depth: size(e.target.value) })} />
          </label>
        ) : null}
        {floorCount === 2 ? <LevelField value={element.floor ?? 1} onChange={(floor) => onChange({ floor })} /> : null}
        <div className="salao-panel__row">
          <span>Girar</span>
          <Button onClick={() => onChange({ rotation: rotate(element.rotation, -90) })}>↺ 90°</Button>
          <Button onClick={() => onChange({ rotation: rotate(element.rotation, 45) })}>↻ 45°</Button>
        </div>
        <div className="salao-panel__row">
          <Button aria-keyshortcuts="Control+D" title="Duplicar (Ctrl+D)" onClick={onDuplicate}>Duplicar</Button>
          <Button variant="danger" aria-keyshortcuts="Delete" title="Remover (Delete)" onClick={onRemove}>Remover</Button>
        </div>
      </div>
    </aside>
  );
}
