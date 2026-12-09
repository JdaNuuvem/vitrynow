"use client";

import { Instance, Instances } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { AdditiveBlending, type Material, type PointLight, type Texture } from "three";
import { plantGeometries } from "./geometry";
import { MATERIALS } from "./palette";
import type { RoomPlan } from "./roomPlan";
import {
  FLOOR_TILE_METERS, WAINSCOT_TILE_METERS, artTexture, fadeTexture, nightWindowTexture, softDiscTexture, wainscotTexture, woodFloorTexture,
} from "./textures";

// SALÃO 3D — o AMBIENTE em volta das mesas: um diorama (maquete sobre uma laje, num fundo escuro).
//  - Paredes "casa de bonecas": cada parede é feita só de planos virados para DENTRO do salão. Vistas de fora (do lado da
//    câmera) elas somem sozinhas (face de trás não é desenhada): a câmera gira à vontade e nunca tem parede na frente.
//  - Lambri de madeira embaixo, parede clara em cima, rodapé, friso, sanca de luz quente no alto.
//  - Janelas noturnas (vidro com céu e luzes da cidade), quadros com arandelas, plantas nos cantos.
//  - Peças repetidas (janelas, molduras, arandelas) vão em INSTANCING: uma chamada de desenho para todas.
//  - Nada recebe clique (sem handlers, o R3F nem testa o raio): seleção, arraste e "clicar no vazio" continuam iguais.
//  - Animação: as luzes acendem em ~1,5 s ao abrir e param (o salão continua só redesenhando quando algo muda).
// Tudo gerado no código, sem baixar modelo nem textura.

export type { RoomBox } from "./roomPlan";

const WALL_H = 2.8;
const RAIL_H = 1.0;
const WIN = { w: 1.0, h: 1.3, y: 1.15 }; // janela: largura, altura, altura do peitoril
const ART = { w: 0.7, h: 0.9, y: 1.75 };

type Lit = { material: Material & { opacity: number }; full: number };

/** Acende as luzes do ambiente aos poucos ao montar; depois não pede mais quadros. */
function useLightsOn(duration = 1.5) {
  const lit = useRef<Lit[]>([]);
  const lights = useRef<{ light: PointLight; full: number }[]>([]);
  const start = useRef<number | null>(null);
  const done = useRef(false);
  const invalidate = useThree((s) => s.invalidate);
  const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  useFrame(({ clock }) => {
    if (done.current) return;
    if (start.current === null) start.current = clock.elapsedTime;
    const t = reduced ? 1 : Math.min(1, (clock.elapsedTime - start.current) / duration);
    const k = 1 - (1 - t) ** 3; // desacelera no fim
    for (const { material, full } of lit.current) material.opacity = full * k;
    for (const { light, full } of lights.current) light.intensity = full * k;
    if (t >= 1) done.current = true;
    else invalidate();
  });
  const register = (full: number) => (material: (Material & { opacity: number }) | null) => {
    if (material && !lit.current.some((l) => l.material === material)) {
      material.opacity = done.current ? full : 0;
      lit.current.push({ material, full });
    }
  };
  const registerLight = (full: number) => (light: PointLight | null) => {
    if (light && !lights.current.some((l) => l.light === light)) {
      light.intensity = done.current ? full : 0;
      lights.current.push({ light, full });
    }
  };
  return { register, registerLight };
}

/** Distribui `n` itens ao longo de uma parede de comprimento `len`, deixando `margin` nas pontas. */
function spread(len: number, n: number, margin = 1.2) {
  const usable = len - margin * 2;
  if (n <= 0 || usable <= 0) return [];
  return Array.from({ length: n }, (_, i) => -usable / 2 + ((i + 0.5) * usable) / n);
}

type Lights = ReturnType<typeof useLightsOn>;
type WallTextures = { wainscot: Texture; fade: Texture; glass: Texture; disc: Texture; arts: Texture[] };

/**
 * Uma parede, no referencial dela: o comprimento vai em x, a face virada para o salão é +z, a base é y=0.
 * `feature` diz o que vai nela: janelas ou quadros com arandelas.
 */
function WallSide({ length, feature, tex, lights, seed }: { length: number; feature: "windows" | "art"; tex: WallTextures; lights: Lights; seed: number }) {
  const wainscot = useMemo(() => {
    const t = tex.wainscot.clone();
    t.repeat.set(length / WAINSCOT_TILE_METERS, 1);
    t.needsUpdate = true;
    return t;
  }, [tex.wainscot, length]);
  useEffect(() => () => wainscot.dispose(), [wainscot]);

  const windows = feature === "windows" ? spread(length, Math.max(1, Math.floor((length - 1.6) / 2.2))) : [];
  const arts = feature === "art" ? spread(length, Math.max(1, Math.min(3, Math.floor((length - 2) / 3)))) : [];
  // arandelas: entre os quadros e nas pontas deles
  const sconces = arts.length ? [...arts.map((x, i) => x - (i === 0 ? 0.75 : (x - arts[i - 1]) / 2)), arts[arts.length - 1] + 0.75] : [];

  return (
    <group>
      {/* parede clara (metade de cima) */}
      <mesh position={[0, (WALL_H + RAIL_H) / 2, 0]} receiveShadow>
        <planeGeometry args={[length, WALL_H - RAIL_H]} />
        <meshStandardMaterial color={MATERIALS.wall} roughness={0.95} />
      </mesh>
      {/* lambri de madeira, friso e rodapé */}
      <mesh position={[0, RAIL_H / 2, 0]} receiveShadow>
        <planeGeometry args={[length, RAIL_H]} />
        <meshStandardMaterial map={wainscot} roughness={0.6} />
      </mesh>
      <mesh position={[0, RAIL_H, 0.01]}>
        <planeGeometry args={[length, 0.05]} />
        <meshStandardMaterial color={MATERIALS.brass} metalness={0.6} roughness={0.35} />
      </mesh>
      <mesh position={[0, 0.06, 0.012]}>
        <planeGeometry args={[length, 0.12]} />
        <meshStandardMaterial color={MATERIALS.frame} roughness={0.6} />
      </mesh>
      {/* sanca: filete de luz no alto e a luz lavando a parede para baixo */}
      <mesh position={[0, WALL_H - 0.03, 0.01]}>
        <planeGeometry args={[length, 0.05]} />
        <meshBasicMaterial ref={lights.register(1)} color={MATERIALS.warmLight} transparent toneMapped={false} />
      </mesh>
      <mesh position={[0, WALL_H - 0.55, 0.006]}>
        <planeGeometry args={[length, 1.1]} />
        <meshBasicMaterial ref={lights.register(0.35)} color={MATERIALS.warmLight} map={tex.fade} transparent depthWrite={false} blending={AdditiveBlending} toneMapped={false} />
      </mesh>

      {windows.length ? (
        <>
          {/* moldura (atrás), vidro noturno, travessas e peitoril: uma chamada de desenho por material */}
          <Instances limit={windows.length * 2}>
            <planeGeometry />
            <meshStandardMaterial color={MATERIALS.frame} roughness={0.5} />
            {windows.map((x) => <Instance key={`f${x}`} position={[x, WIN.y + WIN.h / 2, 0.014]} scale={[WIN.w + 0.12, WIN.h + 0.12, 1]} />)}
            {windows.map((x) => <Instance key={`s${x}`} position={[x, WIN.y - 0.07, 0.03]} scale={[WIN.w + 0.3, 0.05, 1]} />)}
          </Instances>
          <Instances limit={windows.length}>
            <planeGeometry />
            <meshBasicMaterial map={tex.glass} toneMapped={false} />
            {windows.map((x) => <Instance key={x} position={[x, WIN.y + WIN.h / 2, 0.018]} scale={[WIN.w, WIN.h, 1]} />)}
          </Instances>
          <Instances limit={windows.length * 2}>
            <planeGeometry />
            <meshStandardMaterial color={MATERIALS.frame} roughness={0.5} />
            {windows.map((x) => <Instance key={`v${x}`} position={[x, WIN.y + WIN.h / 2, 0.022]} scale={[0.04, WIN.h, 1]} />)}
            {windows.map((x) => <Instance key={`h${x}`} position={[x, WIN.y + WIN.h * 0.62, 0.022]} scale={[WIN.w, 0.04, 1]} />)}
          </Instances>
        </>
      ) : null}

      {arts.map((x, i) => (
        <group key={x} position={[x, ART.y, 0]}>
          <mesh position={[0, 0, 0.016]}>
            <planeGeometry args={[ART.w + 0.1, ART.h + 0.1]} />
            <meshStandardMaterial color={MATERIALS.frame} roughness={0.4} />
          </mesh>
          <mesh position={[0, 0, 0.02]}>
            <planeGeometry args={[ART.w, ART.h]} />
            <meshStandardMaterial map={tex.arts[(i + seed) % tex.arts.length]} roughness={0.8} />
          </mesh>
        </group>
      ))}
      {sconces.length ? (
        <>
          <Instances limit={sconces.length}>
            <cylinderGeometry args={[0.07, 0.05, 0.16, 16, 1, true]} />
            <meshStandardMaterial color={MATERIALS.brass} metalness={0.8} roughness={0.3} />
            {sconces.map((x) => <Instance key={x} position={[x, 1.95, 0.09]} />)}
          </Instances>
          <Instances limit={sconces.length}>
            <planeGeometry />
            <meshBasicMaterial ref={lights.register(0.3)} color={MATERIALS.warmLight} map={tex.disc} transparent depthWrite={false} blending={AdditiveBlending} toneMapped={false} />
            {sconces.map((x) => <Instance key={x} position={[x, 1.95, 0.01]} scale={[0.7, 1.1, 1]} />)}
          </Instances>
        </>
      ) : null}
    </group>
  );
}

function CornerPlant({ x, z, size }: { x: number; z: number; size: number }) {
  const geo = useMemo(() => plantGeometries(size), [size]);
  return (
    <group position={[x, 0, z]}>
      <mesh geometry={geo.pot} castShadow receiveShadow><meshStandardMaterial color={MATERIALS.pot} roughness={0.8} /></mesh>
      <mesh geometry={geo.soil}><meshStandardMaterial color={MATERIALS.soil} roughness={1} /></mesh>
      <mesh geometry={geo.leaves} castShadow><meshStandardMaterial color={MATERIALS.leaf} roughness={0.75} flatShading /></mesh>
      <mesh geometry={geo.leavesDark} castShadow><meshStandardMaterial color={MATERIALS.leafDark} roughness={0.75} flatShading /></mesh>
    </group>
  );
}

/** O salão em volta das mesas: laje, piso, paredes, janelas, quadros, luzes e plantas. `accent` = cor da marca (borda acesa). */
export default function Room({ plan, accent, mobile }: { plan: RoomPlan; accent: string; mobile: boolean }) {
  const { box } = plan;
  const w = box.x1 - box.x0;
  const d = box.z1 - box.z0;
  const cx = (box.x0 + box.x1) / 2;
  const cz = (box.z0 + box.z1) / 2;
  const lights = useLightsOn();

  const tex = useMemo(() => {
    const base = woodFloorTexture();
    // uma textura por retângulo de piso (no U são três), com a repetição do tamanho dele
    const floors = plan.floors.map((r) => {
      const t = base.clone();
      t.repeat.set((r.x1 - r.x0) / FLOOR_TILE_METERS, (r.z1 - r.z0) / FLOOR_TILE_METERS);
      t.needsUpdate = true;
      return t;
    });
    return {
      base,
      floors,
      wainscot: wainscotTexture(),
      fade: fadeTexture(),
      glass: nightWindowTexture(),
      disc: softDiscTexture(),
      arts: [artTexture(5), artTexture(19), artTexture(42)],
    };
  }, [plan]);
  useEffect(() => () => {
    for (const t of [tex.base, ...tex.floors, tex.wainscot, tex.fade, tex.glass, tex.disc, ...tex.arts]) t.dispose();
  }, [tex]);

  // parede no referencial dela: face +z para o salão. Girar em y por atan2(nx, nz) leva o +z local à normal de dentro.
  const walls = plan.walls.map((wl, i) => ({
    pos: [(wl.ax + wl.bx) / 2, (wl.az + wl.bz) / 2] as [number, number],
    ry: Math.atan2(wl.nx, wl.nz),
    len: Math.hypot(wl.bx - wl.ax, wl.bz - wl.az),
    feature: (i % 2 === 0 ? "art" : "windows") as "windows" | "art",
  }));
  const inset = 0.55;
  const plants: [number, number][] = [
    [box.x0 + inset, box.z0 + inset], [box.x1 - inset, box.z0 + inset], [box.x0 + inset, box.z1 - inset], [box.x1 - inset, box.z1 - inset],
  ];
  const rim = 0.03;

  return (
    <group>
      {/* chão escuro em volta (a névoa apaga a borda) e a laje do diorama */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[cx, -0.32, cz]}>
        <planeGeometry args={[Math.max(w, d) * 8, Math.max(w, d) * 8]} />
        <meshStandardMaterial color={MATERIALS.void} roughness={1} />
      </mesh>
      {plan.floors.map((r, i) => (
        <mesh key={`laje${i}`} position={[(r.x0 + r.x1) / 2, -0.17, (r.z0 + r.z1) / 2]} receiveShadow>
          <boxGeometry args={[r.x1 - r.x0 + 0.24, 0.3, r.z1 - r.z0 + 0.24]} />{/* topo 2 cm abaixo do piso: sem briga de profundidade */}
          <meshStandardMaterial color={MATERIALS.plinth} roughness={0.7} />
        </mesh>
      ))}
      {/* borda acesa na cor da marca contornando a laje (por fora de cada parede) */}
      {plan.walls.map((wl, i) => {
        const [sx, sz] = wl.ax === wl.bx ? [rim, Math.abs(wl.bz - wl.az) + 0.24] : [Math.abs(wl.bx - wl.ax) + 0.24 + rim, rim];
        return (
          <mesh key={`borda${i}`} position={[(wl.ax + wl.bx) / 2 - wl.nx * 0.12, 0.004, (wl.az + wl.bz) / 2 - wl.nz * 0.12]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[sx, sz]} />
            <meshBasicMaterial ref={lights.register(0.9)} color={accent} transparent toneMapped={false} />
          </mesh>
        );
      })}
      {/* piso de tábuas */}
      {plan.floors.map((r, i) => (
        <mesh key={`piso${i}`} rotation={[-Math.PI / 2, 0, 0]} position={[(r.x0 + r.x1) / 2, 0, (r.z0 + r.z1) / 2]} receiveShadow>
          <planeGeometry args={[r.x1 - r.x0, r.z1 - r.z0]} />
          <meshStandardMaterial map={tex.floors[i]} roughness={0.5} envMapIntensity={0.9} />
        </mesh>
      ))}

      {walls.map((wall, i) => (
        <group key={i} position={[wall.pos[0], 0, wall.pos[1]]} rotation={[0, wall.ry, 0]}>
          <WallSide length={wall.len} feature={wall.feature} tex={tex} lights={lights} seed={i} />
        </group>
      ))}

      {plants.map(([x, z]) => <CornerPlant key={`${x}:${z}`} x={x} z={z} size={0.85} />)}

      {/* luz quente de ambiente (sem sombra: barata) perto das paredes de janela e de quadros */}
      {!mobile ? (
        <>
          <pointLight ref={lights.registerLight(6)} position={[box.x0 + 1.2, 2.3, box.z0 + 1.2]} color={MATERIALS.warmLight} distance={Math.max(w, d) * 0.9} decay={1.6} />
          <pointLight ref={lights.registerLight(4)} position={[box.x1 - 1.2, 2.3, box.z0 + 1.2]} color={MATERIALS.warmLight} distance={Math.max(w, d) * 0.8} decay={1.6} />
        </>
      ) : null}
    </group>
  );
}
