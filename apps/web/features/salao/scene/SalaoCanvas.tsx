"use client";

import { Environment, Html, Lightformer, Outlines } from "@react-three/drei";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { DoubleSide, Plane, Raycaster, Vector2, Vector3, type Mesh, type Texture } from "three";
import { FLOOR_LIMIT_METERS, TABLE_KITCHEN_LABEL, TABLE_STATUS_LABEL, emptyTableKitchen, tableKitchenStage, type RoomShape, type RoomSize, type TableKitchen } from "@meucardapio/shared-types";
import { Button } from "@/shared/design/components";
import type { FloorElement, SalaoTable, Selection } from "../types";
import { groupTables, heldReservation, type TableGroup } from "../groups";
import { timeOf } from "../SalaoExtras";
import { joinedFootprint, joinedTableGeometries, plantGeometries, tableGeometries, tableSize } from "./geometry";
import { MATERIALS, statusColor, themeColor } from "./palette";
import { softDiscTexture } from "./textures";
import Room from "./Room";
import { autoRoomBox, roomPlan, sizedRoomBox } from "./roomPlan";
import { CameraRig, type CameraApi } from "./CameraRig";
import { KitchenIcon, StatusIcon } from "./statusIcons";
import People from "./People";
import { resolveDrop } from "../dropTable";
import { collision, elementKey, elementRect, pieces, tableBlocker, tableRect, type Rect } from "../construcao/collision";
import { STATUS_LABELS } from "@/core/domain/orderLabels";

// SALÃO 3D — a cena. Organização:
//  - SalaoCanvas: câmera, luz, ambiente, controles e o piso (montados uma vez; `frameloop="demand"` só redesenha quando
//    algo muda).
//  - TableObject: uma mesa com toalha, cadeiras e a mesa posta (geometry.ts funde as peças por material e reaproveita
//    entre mesas iguais) + brilho/anel de status + etiqueta. Memo por mesa: mudar o status de uma mesa re-renderiza só ela.
//    Mesa RESERVADA: toalha e almofadas cinza + plaquinha "Reservada" em cima, até o gerente marcar Chegou/Não veio.
//    Mesas JUNTAS (fora do modo edição) viram UMA mesa comprida no lugar da principal, com uma toalha e a etiqueta "01 + 02".
//    Passar o mouse destaca a mesa (contorno); selecionada, o contorno fica na cor da marca e a câmera vai até ela.
//    A etiqueta tem ícone + texto do status (não só cor) e, com a mesa ocupada, a etapa da cozinha (na cozinha, em preparo);
//    prato pronto sem entregar ganha a plaquinha "Pronto para servir" em cima. Tudo vem de GET /api/tables (dados reais).
//  - ElementObject: parede, balcão, planta ou porta.
//  - CameraRig (CameraRig.tsx): visão isométrica, transições suaves e limites; os botões de câmera ficam no canto da cena.
//  - People (People.tsx): clientes e garçons, só de eventos reais (pessoas na mesa, chamou garçom, pediu a conta, prato
//    pronto). Somem no modo edição (a planta fica limpa para arrumar).
//  - Room (Room.tsx): o ambiente em volta (laje, piso, paredes "casa de bonecas", janelas, quadros, luzes, plantas).
//    Só enfeite: não recebe clique nem muda a posição de nada.
// Tudo é gerado no código (sem baixar modelos nem texturas): leve no celular.

const SNAP = 0.25;
const snap = (v: number) => Math.min(FLOOR_LIMIT_METERS, Math.max(-FLOOR_LIMIT_METERS, Math.round(v / SNAP) * SNAP));
const deg = (d: number) => (d * Math.PI) / 180;

type Props = {
  tables: SalaoTable[];
  elements: FloorElement[];
  selection: Selection;
  editing: boolean;
  onSelect: (selection: Selection) => void;
  onMoveTable: (id: string, posX: number, posZ: number) => void;
  /** Soltou a mesa arrastada: a página decide se ela junta com a vizinha ou é afastada. */
  onDropTable?: (id: string) => void;
  onMoveElement: (index: number, posX: number, posZ: number) => void;
  /** Formato das paredes em volta (retangular, quadrado ou em U). */
  roomShape?: RoomShape;
  /** Tamanho do salão em metros (paredes fixas na origem). Sem tamanho: as paredes seguem as mesas. */
  roomSize?: RoomSize | null;
  /**
   * O que define as paredes automáticas (mesas e elementos de TODOS os andares): os dois andares têm a mesma planta,
   * como num prédio. Sem isso, usa o que está na tela.
   */
  footprint?: { x: number; z: number }[];
  /** Muda quando troca o andar ou o setor mostrado (as paredes automáticas são recalculadas). */
  viewKey?: string;
  /** Começou a arrastar (o histórico de desfazer guarda a planta de antes). */
  onDragStart?: () => void;
  /** Soltou um elemento arrastado: a página tira de cima de outra coisa, se for o caso. */
  onDropElement?: (index: number) => void;
  /** Acesso à câmera de fora (as setas do modo organizar seguem a direção da tela). */
  cameraRef?: RefObject<CameraApi>;
};

function elapsed(iso: string | null): string | null {
  if (!iso) return null;
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

/** Anel + brilho no chão com a cor do status. Pulsa quando a mesa chamou o garçom ou pediu a conta. */
const StatusGlow = ({ color, pulse, selected, radius, stretch = 1, glow }: { color: string; pulse: boolean; selected: boolean; radius: number; stretch?: number; glow: Texture }) => {
  const ref = useRef<Mesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  useFrame(({ clock }) => {
    if (!pulse || !ref.current) return;
    const k = 1 + Math.sin(clock.elapsedTime * 4) * 0.06;
    ref.current.scale.set(k, k, k);
    invalidate(); // só as mesas com aviso pedem novos quadros
  });
  return (
    <group scale={[stretch, 1, 1]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]} renderOrder={1}>
        <planeGeometry args={[radius * 2.3, radius * 2.3]} />
        <meshBasicMaterial color={color} map={glow} transparent opacity={selected ? 0.45 : 0.28} depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh ref={ref} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.016, 0]} renderOrder={2}>
        <ringGeometry args={[radius, radius + (selected ? 0.14 : 0.07), 64]} />
        <meshBasicMaterial color={color} transparent opacity={selected ? 0.95 : 0.8} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  );
};

/** Plaquinha "Reservada" (ícone de agenda + texto do status, fonte única) flutuando em cima da mesa reservada. */
const ReservedSign = () => (
  <div className="salao-reserved">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M8 3v4M16 3v4M3 10h18M9 15.5l2 2 4-4" />
    </svg>
    {TABLE_STATUS_LABEL.RESERVED}
  </div>
);

/** Plaquinha "Pronto": prato pronto na cozinha e ainda não entregue nesta mesa (some quando o garçom entrega). */
const ReadySign = ({ count, expanded }: { count: number; expanded: boolean }) => (
  <div className="salao-ready" title={TABLE_KITCHEN_LABEL.PRONTO}>
    <KitchenIcon stage="PRONTO" />
    {expanded ? TABLE_KITCHEN_LABEL.PRONTO : STATUS_LABELS.PRONTO}{count > 1 ? ` (${count})` : ""}
  </div>
);

/** Pedidos da conta em cada etapa da cozinha, somados nas mesas do grupo (mesas juntas). */
function groupKitchen(group: TableGroup): TableKitchen {
  const sum = emptyTableKitchen();
  for (const t of group.tables) for (const k of Object.keys(sum) as (keyof TableKitchen)[]) sum[k] += t.kitchen?.[k] ?? 0;
  return sum;
}

type TableObjectProps = {
  group: TableGroup; selected: boolean; hovered: boolean; editing: boolean; glow: Texture; outline: string;
  onPick: (e: ThreeEvent<PointerEvent>, id: string) => void; onHover: (id: string | null) => void;
};

/** Mesma mesa (ou mesmas mesas do grupo, pela referência que o useSalao preserva): não redesenha. */
const sameGroup = (a: TableObjectProps, b: TableObjectProps) =>
  a.selected === b.selected && a.hovered === b.hovered && a.editing === b.editing && a.glow === b.glow && a.outline === b.outline &&
  a.onPick === b.onPick && a.onHover === b.onHover &&
  a.group.tables.length === b.group.tables.length && a.group.tables.every((t, i) => t === b.group.tables[i]);

/**
 * Contorno da mesa: fino ao passar o mouse, mais grosso na cor da marca quando selecionada. Espessura em PIXELS da tela.
 * ATENÇÃO (drei 9.114): o shader do Outlines tem os ramos trocados: `screenspace` DESLIGADO é que mede em pixels; ligado, mede
 * em metros (com 3 a casca estoura em pontas). Ao atualizar o drei, conferir se isso mudou.
 */
const Edge = ({ show, selected, color }: { show: boolean; selected: boolean; color: string }) =>
  show ? <Outlines thickness={selected ? 3 : 2} color={color} opacity={selected ? 1 : 0.85} transparent={!selected} angle={Math.PI / 4} /> : null;

const TableObject = memo(function TableObject({ group, selected, hovered, editing, glow, outline, onPick, onHover }: TableObjectProps) {
  const table = group.leader;
  const joined = group.tables.length > 1;
  const sizes = group.tables.map((t) => tableSize(t.layout));
  const shapeKey = group.tables.map((t) => `${t.layout.shape}:${t.layout.seats}`).join("+");
  // mesa comprida: as peças lado a lado ao longo do comprimento da principal, a principal na ponta (no lugar dela)
  const foot = joined ? joinedFootprint(sizes) : null;
  const geo = useMemo(
    () => (joined ? joinedTableGeometries(group.tables.map((t) => tableSize(t.layout)), group.seats) : tableGeometries(table.layout)),
    [shapeKey, group.seats], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const w = foot ? foot.length : sizes[0].w;
  const d = foot ? foot.depth : sizes[0].d;
  const offsetX = foot ? -sizes[0].w / 2 + foot.length / 2 : 0;
  const color = statusColor(table.status);
  const alert = table.status === "ASK_BILL" || table.status === "CALL_WAITER";
  // reservada: a mesa fica cinza e ganha a plaquinha em cima (some quando o gerente marca Chegou ou Não veio)
  const reserved = table.status === "RESERVED";
  const booking = reserved ? heldReservation(group) : null;
  const cloth = reserved ? MATERIALS.reserved : MATERIALS.cloth;
  const cushion = reserved ? MATERIALS.reserved : MATERIALS.cushion;
  const radius = (joined ? d : Math.max(w, d)) / 2 + 0.75;
  const stretch = joined ? (w / 2 + 0.75) / radius : 1;
  const opened = group.tables.map((t) => t.openedAt).filter((v): v is string => !!v).sort()[0] ?? null;
  const time = elapsed(opened);
  const guests = group.tables.reduce((sum, t) => sum + (t.guests ?? 0), 0);
  // ocupada: mostra a etapa da cozinha no lugar de "Ocupada"; prato pronto ganha plaquinha própria em cima
  const kitchen = groupKitchen(group);
  const ready = kitchen.PRONTO;
  const stage = table.status === "OCCUPIED" && !ready ? tableKitchenStage(kitchen) : null;
  const edge = hovered || selected;
  // o contorno entra por fora do React (useLayoutEffect do drei): pede um quadro novo, senão só aparece no próximo movimento
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => { invalidate(); }, [edge, selected, invalidate]);
  // etiqueta COMPACTA (ícone + número + tempo) para o salão cheio não virar uma parede de texto; completa ao passar o mouse ou selecionar
  const expanded = hovered || selected;
  const edgeColor = selected ? outline : MATERIALS.warmLight; // passar o mouse: contorno de luz quente (mesma paleta da maquete)
  return (
    <group position={[table.layout.posX, 0, table.layout.posZ]} rotation={[0, deg(table.layout.rotation), 0]}>
      <group position={[offsetX, 0, 0]}>
        <group
          onPointerDown={(e) => onPick(e, table.id)}
          onPointerOver={(e) => { e.stopPropagation(); onHover(table.id); }}
          onPointerOut={() => onHover(null)}
        >
          <mesh geometry={geo.cloth} castShadow receiveShadow>
            <meshPhysicalMaterial color={cloth} roughness={0.85} sheen={1} sheenRoughness={0.6} sheenColor={cloth} side={DoubleSide} />
            <Edge show={edge} selected={selected} color={edgeColor} />
          </mesh>
          <mesh geometry={geo.wood} castShadow receiveShadow>
            <meshStandardMaterial color={MATERIALS.wood} roughness={0.55} />
            <Edge show={edge} selected={selected} color={edgeColor} />
          </mesh>
          <mesh geometry={geo.cushion} castShadow>
            <meshPhysicalMaterial color={cushion} roughness={0.9} sheen={0.6} sheenColor={cushion} />
            <Edge show={edge} selected={selected} color={edgeColor} />
          </mesh>
          <mesh geometry={geo.ceramic} castShadow receiveShadow>
            <meshPhysicalMaterial color={MATERIALS.ceramic} roughness={0.25} clearcoat={0.6} />
          </mesh>
          <mesh geometry={geo.metal}>
            <meshStandardMaterial color={MATERIALS.metal} metalness={0.9} roughness={0.25} />
          </mesh>
          <mesh geometry={geo.glass}>
            <meshPhysicalMaterial color={MATERIALS.glass} roughness={0.05} transparent opacity={0.4} depthWrite={false} />
          </mesh>
          <mesh geometry={geo.flower}>
            <meshStandardMaterial color={MATERIALS.flower} roughness={0.6} />
          </mesh>
          <mesh geometry={geo.leaf}>
            <meshStandardMaterial color={MATERIALS.leaf} roughness={0.7} />
          </mesh>
          {/* área de clique generosa (invisível) */}
          {joined ? (
            <mesh position={[0, 0.5, 0]} visible={false}>
              <boxGeometry args={[w + 1.1, 1, d + 1.1]} />
            </mesh>
          ) : (
            <mesh position={[0, 0.5, 0]} visible={false}>
              <cylinderGeometry args={[radius - 0.2, radius - 0.2, 1, 16]} />
            </mesh>
          )}
        </group>
        <StatusGlow color={color} pulse={alert} selected={selected} radius={radius} stretch={stretch} glow={glow} />
        <Html position={[0, 1.6, 0]} center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
          <div className="salao-tagstack">
            {reserved && !editing ? <ReservedSign /> : null}
            {ready && !editing ? <ReadySign count={ready} expanded={expanded} /> : null}
            <div
              className={`salao-tag${selected ? " salao-tag--selected" : ""}${hovered ? " salao-tag--hover" : ""}`}
              data-status={table.status}
            >
              {stage ? <KitchenIcon stage={stage} className="salao-tag__icon" /> : <StatusIcon status={table.status} className="salao-tag__icon" />}
              <strong>{group.label}</strong>
              {/* reservada: a plaquinha já diz "Reservada"; a etiqueta mostra de quem e a hora */}
              {!editing && reserved && booking ? <span>{timeOf(booking.startsAt)}{expanded ? ` · ${booking.customerName} · ${booking.partySize}p` : ""}</span> : null}
              {!editing && table.status !== "FREE" && table.status !== "INACTIVE" && !(reserved && booking) ? (
                expanded
                  ? <span>{stage ? TABLE_KITCHEN_LABEL[stage] : TABLE_STATUS_LABEL[table.status]}{guests ? ` · ${guests}p` : ""}{time ? ` · ${time}` : ""}</span>
                  : time ? <span className="salao-tag__soft">{time}</span> : null
              ) : null}
              {!editing && joined && (table.status === "FREE" || table.status === "INACTIVE") ? <span>{group.seats} lugares</span> : null}
            </div>
          </div>
        </Html>
      </group>
    </group>
  );
}, sameGroup);

function Plant({ size }: { size: number }) {
  const geo = useMemo(() => plantGeometries(size), [size]);
  return (
    <>
      <mesh geometry={geo.pot} castShadow receiveShadow>
        <meshStandardMaterial color={MATERIALS.pot} roughness={0.8} />
      </mesh>
      <mesh geometry={geo.soil}>
        <meshStandardMaterial color={MATERIALS.soil} roughness={1} />
      </mesh>
      <mesh geometry={geo.leaves} castShadow>
        <meshStandardMaterial color={MATERIALS.leaf} roughness={0.75} flatShading />
      </mesh>
      <mesh geometry={geo.leavesDark} castShadow>
        <meshStandardMaterial color={MATERIALS.leafDark} roughness={0.75} flatShading />
      </mesh>
    </>
  );
}

function Counter({ width, depth }: { width: number; depth: number }) {
  return (
    <>
      <mesh position={[0, 0.05, 0]} receiveShadow>
        <boxGeometry args={[width - 0.08, 0.1, depth - 0.08]} />
        <meshStandardMaterial color={MATERIALS.floorGap} roughness={0.8} />
      </mesh>
      <mesh position={[0, 0.53, 0]} castShadow receiveShadow>
        <boxGeometry args={[width, 0.86, depth]} />
        <meshStandardMaterial color={MATERIALS.counterBody} roughness={0.6} />
      </mesh>
      {/* frisos verticais na frente do balcão */}
      {Array.from({ length: Math.max(1, Math.floor(width / 0.3)) - 1 }, (_, i) => (
        <mesh key={i} position={[-width / 2 + ((i + 1) * width) / Math.max(1, Math.floor(width / 0.3)), 0.53, depth / 2 + 0.002]}>
          <boxGeometry args={[0.012, 0.8, 0.004]} />
          <meshStandardMaterial color={MATERIALS.wood} roughness={0.6} />
        </mesh>
      ))}
      <mesh position={[0, 0.985, 0]} castShadow receiveShadow>
        <boxGeometry args={[width + 0.08, 0.05, depth + 0.08]} />
        <meshPhysicalMaterial color={MATERIALS.counterTop} roughness={0.3} clearcoat={0.5} />
      </mesh>
    </>
  );
}

function Door({ width, depth }: { width: number; depth: number }) {
  const t = Math.max(0.06, depth);
  return (
    <>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * (width / 2 - 0.04), 1.06, 0]} castShadow>
          <boxGeometry args={[0.08, 2.12, t + 0.04]} />
          <meshStandardMaterial color={MATERIALS.wall} roughness={0.7} />
        </mesh>
      ))}
      <mesh position={[0, 2.1, 0]} castShadow>
        <boxGeometry args={[width, 0.08, t + 0.04]} />
        <meshStandardMaterial color={MATERIALS.wall} roughness={0.7} />
      </mesh>
      <mesh position={[0, 1.03, 0]} castShadow receiveShadow>
        <boxGeometry args={[width - 0.08, 2.06, t * 0.6]} />
        <meshStandardMaterial color={MATERIALS.door} roughness={0.55} />
      </mesh>
      {[-1, 1].map((face) => (
        <mesh key={face} position={[width / 2 - 0.16, 1.0, face * (t * 0.3 + 0.025)]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.025, 0.025, 0.05, 12]} />
          <meshStandardMaterial color={MATERIALS.brass} metalness={0.9} roughness={0.3} />
        </mesh>
      ))}
    </>
  );
}

const STAIR_HEIGHT = 2.4; // sobe a altura da parede (é onde começa o andar de cima)
const STAIR_RUN = 0.28; // piso de cada degrau

/** Escada reta: começa na frente (+z) e sobe para o fundo (-z), com corrimão dos dois lados. */
function Stairs({ width, depth }: { width: number; depth: number }) {
  const steps = Math.max(4, Math.round(depth / STAIR_RUN));
  const run = depth / steps;
  const rise = STAIR_HEIGHT / steps;
  const tilt = Math.atan2(STAIR_HEIGHT, depth);
  const rail = Math.hypot(STAIR_HEIGHT, depth);
  return (
    <>
      {Array.from({ length: steps }, (_, i) => {
        const h = (i + 1) * rise;
        const z = depth / 2 - (i + 0.5) * run;
        return (
          <group key={i}>
            <mesh position={[0, (h - 0.03) / 2, z]} castShadow receiveShadow>
              <boxGeometry args={[width - 0.06, h - 0.03, run]} />
              <meshStandardMaterial color={MATERIALS.counterBody} roughness={0.6} />
            </mesh>
            <mesh position={[0, h - 0.015, z - 0.01]} castShadow receiveShadow>
              <boxGeometry args={[width, 0.03, run + 0.02]} />
              <meshStandardMaterial color={MATERIALS.wood} roughness={0.5} />
            </mesh>
          </group>
        );
      })}
      {[-1, 1].map((side) => (
        <group key={side} position={[(side * width) / 2, 0, 0]}>
          <mesh position={[0, 0.9 + STAIR_HEIGHT / 2, 0]} rotation={[tilt, 0, 0]} castShadow>
            <boxGeometry args={[0.04, 0.04, rail]} />
            <meshStandardMaterial color={MATERIALS.brass} metalness={0.8} roughness={0.35} />
          </mesh>
          <mesh position={[0, 0.45 + rise, depth / 2 - run / 2]}>
            <cylinderGeometry args={[0.02, 0.02, 0.9, 10]} />
            <meshStandardMaterial color={MATERIALS.brass} metalness={0.8} roughness={0.35} />
          </mesh>
        </group>
      ))}
    </>
  );
}

function Wall({ width, depth }: { width: number; depth: number }) {
  return (
    <>
      <mesh position={[0, 1.2, 0]} castShadow receiveShadow>
        <boxGeometry args={[width, 2.4, depth]} />
        <meshStandardMaterial color={MATERIALS.wall} roughness={0.9} transparent opacity={0.94} />
      </mesh>
      <mesh position={[0, 0.06, 0]}>
        <boxGeometry args={[width + 0.01, 0.12, depth + 0.02]} />
        <meshStandardMaterial color={MATERIALS.baseboard} roughness={0.7} />
      </mesh>
    </>
  );
}

const ElementObject = memo(function ElementObject({ el, index, selected, editing, onPick, onHover }: { el: FloorElement; index: number; selected: boolean; editing: boolean; onPick: (e: ThreeEvent<PointerEvent>, index: number) => void; onHover: (id: string | null) => void }) {
  return (
    <group
      position={[el.posX, 0, el.posZ]}
      rotation={[0, deg(el.rotation), 0]}
      onPointerDown={editing ? (e) => onPick(e, index) : undefined}
      onPointerOver={editing ? (e) => { e.stopPropagation(); onHover(`el:${index}`); } : undefined}
      onPointerOut={editing ? () => onHover(null) : undefined}
    >
      {el.kind === "PLANT" ? <Plant size={el.width} />
        : el.kind === "COUNTER" ? <Counter width={el.width} depth={el.depth} />
        : el.kind === "DOOR" ? <Door width={el.width} depth={el.depth} />
        : el.kind === "STAIRS" ? <Stairs width={el.width} depth={el.depth} />
        : <Wall width={el.width} depth={el.depth} />}
      {selected ? (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
          <planeGeometry args={[el.width + 0.3, el.depth + 0.3]} />
          <meshBasicMaterial color={statusColor("WAITING")} transparent opacity={0.35} depthWrite={false} />
        </mesh>
      ) : null}
    </group>
  );
});

/**
 * Arraste do modo edição: segue o ponteiro na JANELA (não só em cima do piso) até soltar. Assim a mesa não "escapa" quando o
 * dedo/mouse passa por cima do painel da mesa, sai do salão ou vai rápido. O ponto no chão sai do raio da câmera até o plano y=0.
 */
function DragFollower({ active, onMove, onEnd }: { active: boolean; onMove: (x: number, z: number) => void; onEnd: () => void }) {
  const camera = useThree((s) => s.camera);
  const canvas = useThree((s) => s.gl.domElement);
  const handlers = useRef({ onMove, onEnd });
  handlers.current = { onMove, onEnd };
  useEffect(() => {
    if (!active) return;
    const ground = new Plane(new Vector3(0, 1, 0), 0);
    const ray = new Raycaster();
    const ndc = new Vector2();
    const hit = new Vector3();
    const move = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      if (ray.ray.intersectPlane(ground, hit)) handlers.current.onMove(snap(hit.x), snap(hit.z)); // acima do horizonte: ignora
    };
    const end = () => handlers.current.onEnd();
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  }, [active, camera, canvas]);
  return null;
}

type GhostState = "ok" | "join" | "blocked";

/**
 * Marca no piso do que está sendo arrastado (modo organizar), como num jogo de construção: verde = lugar livre;
 * vermelho = em cima de parede/balcão/planta/porta ou de mesa que não junta (ao soltar, vai para o lugar livre mais perto);
 * cor da marca = encostou numa mesa e vai JUNTAR ao soltar. Mesma regra que a página aplica ao soltar.
 */
function DragGhost({ drag, tables, elements, accent }: { drag: { kind: "table"; id: string } | { kind: "element"; index: number }; tables: SalaoTable[]; elements: FloorElement[]; accent: string }) {
  let rect: Rect | null = null;
  let state: GhostState = "ok";
  const all = pieces(tables, elements);
  if (drag.kind === "table") {
    const me = tables.find((t) => t.id === drag.id);
    if (me) {
      rect = tableRect(me);
      const drop = resolveDrop(tables, me.id);
      state = drop.kind === "join" ? "join" : drop.kind === "push" && drop.reason ? "blocked" : tableBlocker(tables, elements, me.id) ? "blocked" : "ok";
    }
  } else {
    const el = elements[drag.index];
    if (el) {
      rect = elementRect(el);
      state = collision(el.kind, rect, all, elementKey(drag.index)) ? "blocked" : "ok";
    }
  }
  if (!rect) return null;
  const color = state === "join" ? accent : statusColor(state === "ok" ? "FREE" : "OCCUPIED");
  return (
    <group position={[rect.x, 0, rect.z]} rotation={[0, rect.rot, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} renderOrder={3}>
        <planeGeometry args={[rect.hw * 2, rect.hd * 2]} />
        <meshBasicMaterial color={color} transparent opacity={0.32} depthWrite={false} toneMapped={false} />
      </mesh>
      {state !== "ok" ? (
        <Html position={[0, 0.2, rect.hd + 0.3]} center zIndexRange={[30, 21]} style={{ pointerEvents: "none" }}>
          <div className="salao-ghost" data-state={state}>{state === "join" ? "Solte para juntar" : "Sem espaço aqui"}</div>
        </Html>
      ) : null}
    </group>
  );
}

/** Enquadramento e paredes: tamanho fixo (centrado na origem) ou automático (o que está ocupado + folga, em roomPlan.ts). */
function bounds(points: { x: number; z: number }[], size: RoomSize | null, shape: RoomShape) {
  if (size) {
    const room = sizedRoomBox(size, shape);
    return { cx: 0, cz: 0, size: Math.max(8, room.x1 - room.x0, room.z1 - room.z0), room };
  }
  const auto = autoRoomBox(points);
  return { cx: auto.cx, cz: auto.cz, size: auto.span, room: auto.box };
}

export default function SalaoCanvas({ tables, elements, selection, editing, onSelect, onMoveTable, onDropTable, onMoveElement, roomShape = "RECT", roomSize = null, footprint, viewKey = "", onDragStart, onDropElement, cameraRef }: Props) {
  const [drag, setDrag] = useState<{ kind: "table"; id: string } | { kind: "element"; index: number } | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const onHover = useCallback((id: string | null) => setHovered(id), []);
  const ownCamera = useRef<CameraApi>(null);
  const camera = cameraRef ?? ownCamera;
  // enquadramento calculado UMA vez por carga (mexer numa mesa não pula a câmera); muda com o tamanho do salão e o andar
  const points = footprint ?? [...tables.map((t) => ({ x: t.layout.posX, z: t.layout.posZ })), ...elements.map((e) => ({ x: e.posX, z: e.posZ }))];
  const frame = useMemo(() => bounds(points, roomSize, roomShape), [points.length, roomSize?.width, roomSize?.depth, roomSize ? roomShape : null, viewKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const plan = useMemo(() => roomPlan(frame.room, roomShape), [frame.room, roomShape]);
  const mobile = typeof window !== "undefined" && window.matchMedia("(max-width: 720px)").matches;
  const reducedMotion = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const floorSize = frame.size * 1.6;
  const glow = useMemo(() => softDiscTexture(), []);
  useEffect(() => () => glow.dispose(), [glow]);
  // diorama: fundo escuro e névoa da mesma cor (o chão de fora some); a borda da laje acende na cor da marca
  const accent = useMemo(() => themeColor("--color-primary", MATERIALS.brass), []);
  const outline = accent; // contorno da mesa selecionada: cor da marca

  // no modo edição cada mesa aparece sozinha (para arrastar); fora dele, as juntas viram uma mesa comprida
  const groups = useMemo(
    () => (editing ? tables.map((t) => ({ leader: t, tables: [t], label: t.label, seats: t.layout.seats, accountCents: t.accountCents })) : groupTables(tables)),
    [tables, editing],
  );
  const selectedId = selection?.kind === "table" ? selection.id : null;

  // tocou numa mesa (fora da edição): a câmera desliza até ela. Só quando a SELEÇÃO muda (recarga de dados não mexe na câmera).
  useEffect(() => {
    if (!selectedId || editing) return;
    const t = tables.find((x) => x.id === selectedId);
    if (t) camera.current?.focus(t.layout.posX, t.layout.posZ);
  }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  // A câmera começa a deslizar até a mesa no pointerdown; no "click" (pointerup) o raio pode já não acertar a mesa e o R3F
  // chamaria onPointerMissed (desselecionaria na hora). Um "clique no vazio" logo depois de tocar num objeto é ignorado.
  const lastPick = useRef(0);
  const missed = () => {
    if (performance.now() - lastPick.current < 700) return;
    onSelect(null);
  };
  // funções ESTÁVEIS (o memo de cada mesa compara a referência): passar o mouse numa mesa não redesenha as outras
  const latest = useRef({ onSelect, editing, onDragStart });
  latest.current = { onSelect, editing, onDragStart };
  const pickTable = useCallback((e: ThreeEvent<PointerEvent>, id: string) => {
    e.stopPropagation();
    lastPick.current = performance.now();
    latest.current.onSelect({ kind: "table", id });
    if (latest.current.editing) {
      latest.current.onDragStart?.();
      setDrag({ kind: "table", id });
    }
  }, []);
  const pickElement = useCallback((e: ThreeEvent<PointerEvent>, index: number) => {
    e.stopPropagation();
    lastPick.current = performance.now();
    latest.current.onSelect({ kind: "element", index });
    latest.current.onDragStart?.();
    setDrag({ kind: "element", index });
  }, []);

  // a sombra do sol cobre o salão inteiro (paredes incluídas), centrada nele
  const half = Math.max(plan.box.x1 - plan.box.x0, plan.box.z1 - plan.box.z0) * 0.85 + Math.abs(frame.cx) + Math.abs(frame.cz); // o alvo da luz fica na origem
  const cursor = drag ? "grabbing" : hovered ? (editing ? "grab" : "pointer") : undefined;
  return (
    <div className="salao-view" data-cursor={cursor}>
    <Canvas
      className="salao-canvas"
      frameloop="demand"
      shadows={mobile ? false : "soft"}
      dpr={mobile ? [1, 1.5] : [1, 2]}
      camera={{ position: [frame.cx + frame.size * 0.7, frame.size * 0.7, frame.cz + frame.size * 0.7], fov: 35, near: 0.1, far: 500 }}
      onPointerMissed={missed}
    >
      <color attach="background" args={[MATERIALS.void]} />
      <fog attach="fog" args={[MATERIALS.void, frame.size * 1.6, frame.size * 3.4]} />
      {/* luz quente de restaurante: céu claro + reflexo da madeira, uma luz principal com sombra macia */}
      <hemisphereLight args={[MATERIALS.wall, MATERIALS.floor, 0.8]} />
      <directionalLight
        position={[frame.cx + 6, 14, frame.cz + 8]}
        intensity={2.2}
        castShadow={!mobile}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
        shadow-camera-left={-half}
        shadow-camera-right={half}
        shadow-camera-top={half}
        shadow-camera-bottom={-half}
        shadow-camera-near={1}
        shadow-camera-far={60}
      />
      {/* reflexos suaves (louça, talheres, tampo do balcão) de um "estúdio" montado no código: nada é baixado */}
      <Environment resolution={128} frames={1}>
        <Lightformer intensity={1.2} position={[0, 5, 0]} rotation-x={Math.PI / 2} scale={[10, 10, 1]} />
        <Lightformer intensity={0.6} position={[-5, 2, -3]} rotation-y={Math.PI / 4} scale={[6, 2, 1]} color={MATERIALS.flower} />
        <Lightformer intensity={0.5} position={[5, 2, 3]} rotation-y={-Math.PI / 4} scale={[6, 2, 1]} />
      </Environment>
      <CameraRig ref={camera} box={plan.box} enabled={!drag} reducedMotion={reducedMotion} />
      <DragFollower
        active={!!drag}
        onMove={(x, z) => {
          if (drag?.kind === "table") onMoveTable(drag.id, x, z);
          else if (drag) onMoveElement(drag.index, x, z);
        }}
        onEnd={() => {
          if (drag?.kind === "table") onDropTable?.(drag.id);
          else if (drag) onDropElement?.(drag.index);
          setDrag(null);
        }}
      />
      <Room plan={plan} accent={accent} mobile={mobile} />
      {/* grade só para organizar o salão (ajuda a alinhar ao arrastar) */}
      {editing ? <gridHelper args={[Math.round(floorSize), Math.round(floorSize), MATERIALS.floorGap, MATERIALS.floorGap]} position={[frame.cx, 0.006, frame.cz]} /> : null}
      {elements.map((el, i) => (
        <ElementObject key={el.id ?? `new-${i}`} el={el} index={i} editing={editing} selected={selection?.kind === "element" && selection.index === i} onPick={pickElement} onHover={onHover} />
      ))}
      {groups.map((g) => (
        <TableObject
          key={g.leader.id}
          group={g}
          editing={editing}
          glow={glow}
          outline={outline}
          selected={!!selectedId && g.tables.some((t) => t.id === selectedId)}
          hovered={hovered === g.leader.id}
          onPick={pickTable}
          onHover={onHover}
        />
      ))}
      {drag && editing ? <DragGhost drag={drag} tables={tables} elements={elements} accent={accent} /> : null}
      <People groups={groups} elements={elements} plan={plan} visible={!editing} reducedMotion={reducedMotion} />
    </Canvas>
    <CameraBar camera={camera} />
    </div>
  );
}

const svg = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true, width: 18, height: 18 };

/** Botões de câmera no canto da cena (também funcionam sem mouse: teclado e leitor de tela). */
function CameraBar({ camera }: { camera: RefObject<CameraApi> }) {
  return (
    <div className="salao-camera" role="toolbar" aria-label="Câmera do salão">
      <Button variant="quiet" aria-label="Girar para a esquerda" title="Girar para a esquerda" onClick={() => camera.current?.rotate(-45)}>
        <svg {...svg}><path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5" /></svg>
      </Button>
      <Button variant="quiet" aria-label="Visão geral do salão" title="Visão geral do salão" onClick={() => camera.current?.overview()}>
        <svg {...svg}><path d="m12 2 9 5-9 5-9-5zM3 12l9 5 9-5M3 17l9 5 9-5" /></svg>
      </Button>
      <Button variant="quiet" aria-label="Girar para a direita" title="Girar para a direita" onClick={() => camera.current?.rotate(45)}>
        <svg {...svg}><path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5" /></svg>
      </Button>
      <span className="salao-camera__sep" aria-hidden="true" />
      <Button variant="quiet" aria-label="Aproximar" title="Aproximar" onClick={() => camera.current?.zoom(1.35)}>
        <svg {...svg}><path d="M12 5v14M5 12h14" /></svg>
      </Button>
      <Button variant="quiet" aria-label="Afastar" title="Afastar" onClick={() => camera.current?.zoom(1 / 1.35)}>
        <svg {...svg}><path d="M5 12h14" /></svg>
      </Button>
    </div>
  );
}
