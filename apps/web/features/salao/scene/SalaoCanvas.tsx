"use client";

import { Environment, Html, Lightformer, OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { DoubleSide, Plane, Raycaster, Vector2, Vector3, type Mesh, type Texture } from "three";
import { FLOOR_LIMIT_METERS, TABLE_STATUS_LABEL, type RoomShape } from "@meucardapio/shared-types";
import type { FloorElement, SalaoTable, Selection } from "../types";
import { groupTables, heldReservation, type TableGroup } from "../groups";
import { timeOf } from "../SalaoExtras";
import { joinedFootprint, joinedTableGeometries, plantGeometries, tableGeometries, tableSize } from "./geometry";
import { MATERIALS, statusColor, themeColor } from "./palette";
import { softDiscTexture } from "./textures";
import Room, { type RoomBox } from "./Room";
import { roomPlan } from "./roomPlan";

// SALÃO 3D — a cena. Organização:
//  - SalaoCanvas: câmera, luz, ambiente, controles e o piso (montados uma vez; `frameloop="demand"` só redesenha quando
//    algo muda).
//  - TableObject: uma mesa com toalha, cadeiras e a mesa posta (geometry.ts funde as peças por material e reaproveita
//    entre mesas iguais) + brilho/anel de status + etiqueta. Memo por mesa: mudar o status de uma mesa re-renderiza só ela.
//    Mesa RESERVADA: toalha e almofadas cinza + plaquinha "Reservada" em cima, até o gerente marcar Chegou/Não veio.
//    Mesas JUNTAS (fora do modo edição) viram UMA mesa comprida no lugar da principal, com uma toalha e a etiqueta "01 + 02".
//  - ElementObject: parede, balcão, planta ou porta.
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

type TableObjectProps = { group: TableGroup; selected: boolean; editing: boolean; glow: Texture; onPick: (e: ThreeEvent<PointerEvent>, id: string) => void };

/** Mesma mesa (ou mesmas mesas do grupo, pela referência que o useSalao preserva): não redesenha. */
const sameGroup = (a: TableObjectProps, b: TableObjectProps) =>
  a.selected === b.selected && a.editing === b.editing && a.glow === b.glow && a.onPick === b.onPick &&
  a.group.tables.length === b.group.tables.length && a.group.tables.every((t, i) => t === b.group.tables[i]);

const TableObject = memo(function TableObject({ group, selected, editing, glow, onPick }: TableObjectProps) {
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
  return (
    <group position={[table.layout.posX, 0, table.layout.posZ]} rotation={[0, deg(table.layout.rotation), 0]}>
      <group position={[offsetX, 0, 0]}>
        <group onPointerDown={(e) => onPick(e, table.id)}>
          <mesh geometry={geo.cloth} castShadow receiveShadow>
            <meshPhysicalMaterial color={cloth} roughness={0.85} sheen={1} sheenRoughness={0.6} sheenColor={cloth} side={DoubleSide} />
          </mesh>
          <mesh geometry={geo.wood} castShadow receiveShadow>
            <meshStandardMaterial color={MATERIALS.wood} roughness={0.55} />
          </mesh>
          <mesh geometry={geo.cushion} castShadow>
            <meshPhysicalMaterial color={cushion} roughness={0.9} sheen={0.6} sheenColor={cushion} />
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
            <div className={`salao-tag${selected ? " salao-tag--selected" : ""}`} data-status={table.status}>
              <span className="salao-tag__dot" />
              <strong>{group.label}</strong>
              {/* reservada: a plaquinha já diz "Reservada"; a etiqueta mostra de quem e a hora */}
              {!editing && reserved && booking ? <span>{timeOf(booking.startsAt)} · {booking.customerName} · {booking.partySize}p</span> : null}
              {!editing && table.status !== "FREE" && table.status !== "INACTIVE" && !(reserved && booking) ? <span>{TABLE_STATUS_LABEL[table.status]}{guests ? ` · ${guests}p` : ""}{time ? ` · ${time}` : ""}</span> : null}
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

const ElementObject = memo(function ElementObject({ el, index, selected, editing, onPick }: { el: FloorElement; index: number; selected: boolean; editing: boolean; onPick: (e: ThreeEvent<PointerEvent>, index: number) => void }) {
  return (
    <group position={[el.posX, 0, el.posZ]} rotation={[0, deg(el.rotation), 0]} onPointerDown={editing ? (e) => onPick(e, index) : undefined}>
      {el.kind === "PLANT" ? <Plant size={el.width} />
        : el.kind === "COUNTER" ? <Counter width={el.width} depth={el.depth} />
        : el.kind === "DOOR" ? <Door width={el.width} depth={el.depth} />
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

function bounds(tables: SalaoTable[], elements: FloorElement[]) {
  const xs = [...tables.map((t) => t.layout.posX), ...elements.map((e) => e.posX)];
  const zs = [...tables.map((t) => t.layout.posZ), ...elements.map((e) => e.posZ)];
  if (!xs.length) return { cx: 0, cz: 0, size: 8, room: { x0: -4, x1: 4, z0: -4, z1: 4 } };
  const [minX, maxX, minZ, maxZ] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  // paredes do ambiente: o que está ocupado + 2,2 m de cada lado (mínimo 8 m), arredondado ao meio metro
  const half = (span: number) => Math.ceil(Math.max(8, span + 4.4) / 2 / 0.5) * 0.5;
  const room: RoomBox = { x0: cx - half(maxX - minX), x1: cx + half(maxX - minX), z0: cz - half(maxZ - minZ), z1: cz + half(maxZ - minZ) };
  // tamanho do salão = o que está ocupado + 2 m de cada lado (mínimo 8 m)
  return { cx, cz, size: Math.max(8, maxX - minX + 4, maxZ - minZ + 4), room };
}

export default function SalaoCanvas({ tables, elements, selection, editing, onSelect, onMoveTable, onDropTable, onMoveElement, roomShape = "RECT" }: Props) {
  const [drag, setDrag] = useState<{ kind: "table"; id: string } | { kind: "element"; index: number } | null>(null);
  // enquadramento calculado UMA vez por carga (mexer numa mesa não pula a câmera)
  const frame = useMemo(() => bounds(tables, elements), [tables.length, elements.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const plan = useMemo(() => roomPlan(frame.room, roomShape), [frame.room, roomShape]);
  const mobile = typeof window !== "undefined" && window.matchMedia("(max-width: 720px)").matches;
  const floorSize = frame.size * 1.6;
  const glow = useMemo(() => softDiscTexture(), []);
  useEffect(() => () => glow.dispose(), [glow]);
  // diorama: fundo escuro e névoa da mesma cor (o chão de fora some); a borda da laje acende na cor da marca
  const accent = useMemo(() => themeColor("--color-primary", MATERIALS.brass), []);

  // no modo edição cada mesa aparece sozinha (para arrastar); fora dele, as juntas viram uma mesa comprida
  const groups = useMemo(
    () => (editing ? tables.map((t) => ({ leader: t, tables: [t], label: t.label, seats: t.layout.seats, accountCents: t.accountCents })) : groupTables(tables)),
    [tables, editing],
  );
  const selectedId = selection?.kind === "table" ? selection.id : null;

  const pickTable = (e: ThreeEvent<PointerEvent>, id: string) => {
    e.stopPropagation();
    onSelect({ kind: "table", id });
    if (editing) setDrag({ kind: "table", id });
  };
  const pickElement = (e: ThreeEvent<PointerEvent>, index: number) => {
    e.stopPropagation();
    onSelect({ kind: "element", index });
    setDrag({ kind: "element", index });
  };

  // a sombra do sol cobre o salão inteiro (paredes incluídas), centrada nele
  const half = Math.max(plan.box.x1 - plan.box.x0, plan.box.z1 - plan.box.z0) * 0.85 + Math.abs(frame.cx) + Math.abs(frame.cz); // o alvo da luz fica na origem
  return (
    <Canvas
      className="salao-canvas"
      frameloop="demand"
      shadows={mobile ? false : "soft"}
      dpr={mobile ? [1, 1.5] : [1, 2]}
      camera={{ position: [frame.cx + frame.size * 0.35, frame.size * 0.6, frame.cz + frame.size * 0.75], fov: 45, near: 0.1, far: 500 }}
      onPointerMissed={() => onSelect(null)}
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
      <OrbitControls
        makeDefault
        enabled={!drag}
        target={[frame.cx, 0, frame.cz]}
        maxPolarAngle={Math.PI / 2.25}
        minDistance={3}
        maxDistance={frame.size * 3}
        enableDamping={false}
      />
      <DragFollower
        active={!!drag}
        onMove={(x, z) => {
          if (drag?.kind === "table") onMoveTable(drag.id, x, z);
          else if (drag) onMoveElement(drag.index, x, z);
        }}
        onEnd={() => {
          if (drag?.kind === "table") onDropTable?.(drag.id);
          setDrag(null);
        }}
      />
      <Room plan={plan} accent={accent} mobile={mobile} />
      {/* grade só para organizar o salão (ajuda a alinhar ao arrastar) */}
      {editing ? <gridHelper args={[Math.round(floorSize), Math.round(floorSize), MATERIALS.floorGap, MATERIALS.floorGap]} position={[frame.cx, 0.006, frame.cz]} /> : null}
      {elements.map((el, i) => (
        <ElementObject key={el.id ?? `new-${i}`} el={el} index={i} editing={editing} selected={selection?.kind === "element" && selection.index === i} onPick={pickElement} />
      ))}
      {groups.map((g) => (
        <TableObject key={g.leader.id} group={g} editing={editing} glow={glow} selected={!!selectedId && g.tables.some((t) => t.id === selectedId)} onPick={pickTable} />
      ))}
    </Canvas>
  );
}
