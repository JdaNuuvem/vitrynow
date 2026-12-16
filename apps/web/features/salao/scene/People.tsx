import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { BoxGeometry, CapsuleGeometry, Color, CylinderGeometry, Matrix4, SphereGeometry, Vector3, type BufferGeometry, type InstancedMesh } from "three";
import type { FloorElement } from "../types";
import type { TableGroup } from "../groups";
import { buildWorld, desiredCrowd } from "../sim/crowd";
import { reconcile, step, type Agent } from "../sim/agents";
import type { RoomPlan } from "./roomPlan";
import { MATERIALS } from "./palette";

// SALÃO 3D — as FIGURAS (clientes e garçons), desenhadas em código e estilizadas (sem modelo baixado, nada parecido com
// pessoa real). Cada parte do corpo é UM InstancedMesh para todas as figuras (poucas chamadas de desenho, leve no celular).
// O que cada figura faz vem de sim/crowd.ts (só eventos reais da operação) e o movimento de sim/agents.ts (delta-time,
// caminho que desvia dos móveis). Animação de "vida" (comer, acenar) redesenha a ~8 quadros/s; parado, não redesenha.
// Movimento reduzido (prefers-reduced-motion): todos aparecem direto no lugar, sem caminhar nem gesticular.

const CAP = 110; // figuras (80 clientes + 6 garçons + quem está saindo)
const PLATE_CAP = CAP + 8; // pratos na mão + pratos prontos no balcão
const AMBIENT_MS = 125;

// medidas do corpo (metros)
const HIP_STAND = 0.91;
const HIP_SIT = 0.57;
const THIGH = 0.42;
const ARM = 0.5;

/** Cor da roupa/pele/cabelo de cada figura: gerada do "seed" (sem cor solta no código; variações em HSL). */
function looks(seed: number, waiter: boolean) {
  const f = (k: number) => (Math.sin(seed * 9973 * k) * 43758.5453) % 1;
  const r = (k: number) => Math.abs(f(k));
  const skin = new Color().setHSL(0.06 + r(1) * 0.04, 0.35 + r(2) * 0.2, 0.28 + r(3) * 0.45);
  const hair = new Color().setHSL(0.07 + r(4) * 0.05, 0.3 + r(5) * 0.3, r(6) < 0.15 ? 0.6 : 0.08 + r(7) * 0.22);
  const shirt = waiter ? new Color(MATERIALS.cloth) : new Color().setHSL(r(8), 0.3 + r(9) * 0.3, 0.38 + r(10) * 0.25);
  const pants = waiter ? new Color(MATERIALS.frame) : new Color().setHSL(0.58 + r(11) * 0.1, 0.12 + r(12) * 0.2, 0.16 + r(13) * 0.18);
  return { skin, hair, shirt, pants, height: 0.94 + r(14) * 0.1 };
}

type Parts = { torso: InstancedMesh; head: InstancedMesh; hair: InstancedMesh; thigh: InstancedMesh; shin: InstancedMesh; arm: InstancedMesh; apron: InstancedMesh; plate: InstancedMesh };

function makeGeometries() {
  const torso = new CapsuleGeometry(0.16, 0.3, 4, 12).scale(1, 1, 0.72);
  const head = new SphereGeometry(0.115, 16, 12);
  const hair = new SphereGeometry(0.122, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(1, 0.9, 1.05);
  // membros com o pivô no topo (quadril, joelho, ombro): giram a partir da junta
  const thigh = new CapsuleGeometry(0.068, 0.3, 3, 8).translate(0, -0.2, 0);
  const shin = new CapsuleGeometry(0.058, 0.38, 3, 8).translate(0, -0.23, 0);
  const arm = new CapsuleGeometry(0.048, 0.4, 3, 8).translate(0, -0.25, 0);
  const apron = new BoxGeometry(0.34, 0.46, 0.025);
  const plate = new CylinderGeometry(0.13, 0.1, 0.025, 20);
  return { torso, head, hair, thigh, shin, arm, apron, plate };
}

const ease = (t: number) => 1 - (1 - t) ** 3;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

type Props = { groups: readonly TableGroup[]; elements: readonly FloorElement[]; plan: RoomPlan; visible: boolean; reducedMotion: boolean };

export default function People({ groups, elements, plan, visible, reducedMotion }: Props) {
  const invalidate = useThree((s) => s.invalidate);
  const geo = useMemo(makeGeometries, []);
  useEffect(() => () => Object.values(geo).forEach((g: BufferGeometry) => g.dispose()), [geo]);
  const refs = useRef<Partial<Parts>>({});
  const agents = useRef<Agent[]>([]);
  const fresh = useRef(true);
  const colorsFor = useRef(new Map<string, ReturnType<typeof looks>>());
  const ambient = useRef<number | null>(null);

  const world = useMemo(() => buildWorld(plan, groups, elements), [plan, groups, elements]);
  const desired = useMemo(() => desiredCrowd(groups, world), [groups, world]);

  // operação mudou (GET /api/tables recarregou): cada figura ganha destino novo. Primeira carga e volta do modo edição: no lugar.
  useEffect(() => {
    if (!visible) {
      fresh.current = true;
      return;
    }
    agents.current = reconcile(agents.current, desired, world, { instant: fresh.current || reducedMotion });
    fresh.current = false;
    invalidate();
  }, [desired, world, visible, reducedMotion, invalidate]);

  useEffect(() => () => { if (ambient.current) window.clearTimeout(ambient.current); }, []);

  // cor inicial de todas as instâncias (o shader de cor por instância é montado uma vez)
  useLayoutEffect(() => {
    const white = new Color(1, 1, 1);
    for (const mesh of Object.values(refs.current)) {
      if (!mesh) continue;
      for (let i = 0; i < mesh.instanceMatrix.count; i++) mesh.setColorAt(i, white);
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }, []);

  const m = useMemo(() => ({ size: new Vector3(), base: new Matrix4(), local: new Matrix4(), rz: new Matrix4(), out: new Matrix4(), plateColor: new Color(MATERIALS.ceramic), apronColor: new Color(MATERIALS.plinth) }), []);

  useFrame(({ clock }, delta) => {
    const p = refs.current as Parts;
    if (!p.torso) return;
    const sim = step(agents.current, reducedMotion ? 1 : delta);
    agents.current = sim.agents;
    const t = clock.elapsedTime;
    let n = 0;
    let aprons = 0;
    let plates = 0;
    let lively = false;
    const put = (mesh: InstancedMesh, i: number, x: number, y: number, z: number, rx = 0, rz = 0) => {
      m.local.makeRotationX(rx);
      if (rz) m.local.premultiply(m.rz.makeRotationZ(rz));
      m.local.setPosition(x, y, z);
      mesh.setMatrixAt(i, m.out.multiplyMatrices(m.base, m.local));
    };
    for (const a of sim.agents) {
      if (n >= CAP || !visible) break;
      let look = colorsFor.current.get(a.id);
      if (!look) {
        look = looks(a.seed, a.kind === "waiter");
        colorsFor.current.set(a.id, look);
      }
      const grow = ease(Math.min(1, a.fade)) * look.height;
      if (grow < 0.02) continue;
      m.base.makeRotationY(a.ry).setPosition(a.x, 0, a.z);
      m.base.scale(m.size.set(grow, grow, grow));
      const s = a.sit;
      const walking = a.path.length > 0 && s === 0;
      const swing = walking && !reducedMotion ? Math.sin(a.phase) : 0;
      const hip = lerp(HIP_STAND, HIP_SIT, s);
      const back = -0.06 * s; // sentado, o quadril vai para o fundo da cadeira
      // tronco, cabeça, cabelo
      put(p.torso, n, 0, hip + 0.3, back);
      p.torso.setColorAt(n, look.shirt);
      put(p.head, n, 0, hip + 0.74, back);
      p.head.setColorAt(n, look.skin);
      put(p.hair, n, 0, hip + 0.755, back - 0.012);
      p.hair.setColorAt(n, look.hair);
      // pernas: coxa gira no quadril; canela no joelho (sentado: coxa para a frente, canela para baixo)
      for (const side of [-1, 1]) {
        const k = n * 2 + (side < 0 ? 0 : 1);
        const thighA = lerp(swing * side * 0.5, -Math.PI / 2, s);
        const shinA = lerp(thighA + Math.max(0, -swing * side) * 0.7, 0, s);
        put(p.thigh, k, side * 0.085, hip, back, thighA);
        p.thigh.setColorAt(k, look.pants);
        put(p.shin, k, side * 0.085, hip - THIGH * Math.cos(thighA), back - THIGH * Math.sin(thighA), shinA);
        p.shin.setColorAt(k, look.pants);
      }
      // braços: balançam ao andar; sentado, apoiados na mesa; gestos de evento real (pedir a conta, chamar, comer)
      for (const side of [-1, 1]) {
        const k = n * 2 + (side < 0 ? 0 : 1);
        const right = side > 0;
        let ax = lerp(-swing * side * 0.45, -0.7, s);
        let az = side * 0.08;
        if (a.carry && right) ax = -1.35;
        else if (!reducedMotion && right && a.pose === "wave") { ax = -2.75; az = 0.25 + Math.sin(t * 9 + a.seed * 6) * 0.3; lively = true; }
        else if (right && a.pose === "hand") { ax = -2.95; az = 0.12; }
        else if (!reducedMotion && a.pose === "eat" && s > 0.9) {
          ax = right ? -1.05 + Math.sin(t * 2.4 + a.seed * 7) * 0.35 : -0.8;
          lively = true;
        }
        put(p.arm, k, side * 0.215, hip + 0.56, back, ax, az);
        p.arm.setColorAt(k, look.shirt);
        if (a.carry && right && plates < PLATE_CAP) {
          put(p.plate, plates, side * 0.215, hip + 0.56 - ARM * Math.cos(ax) + 0.05, back - ARM * Math.sin(ax));
          p.plate.setColorAt(plates++, m.plateColor);
        }
      }
      if (a.kind === "waiter") {
        put(p.apron, aprons, 0, hip - 0.04, 0.125);
        p.apron.setColorAt(aprons++, m.apronColor);
      }
      n++;
    }
    // pratos prontos esperando no balcão (cozinha → salão): os que já estão na mão de um garçom saem do balcão
    const counter = world.counter;
    if (visible && counter) {
      const carried = sim.agents.filter((a) => a.carry).length;
      const waiting = Math.max(0, desired.readyPlates - carried);
      m.base.makeRotationY((counter.rotation * Math.PI) / 180).setPosition(counter.posX, 0, counter.posZ);
      for (let i = 0; i < waiting && plates < PLATE_CAP; i++) {
        put(p.plate, plates, (i - (waiting - 1) / 2) * Math.min(0.32, (counter.width - 0.3) / Math.max(1, waiting)), 1.025, 0);
        p.plate.setColorAt(plates++, m.plateColor);
      }
    }
    p.torso.count = p.head.count = p.hair.count = n;
    p.thigh.count = p.shin.count = p.arm.count = n * 2;
    p.apron.count = aprons;
    p.plate.count = plates;
    for (const mesh of Object.values(p)) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    if (sim.moving) invalidate();
    else if (lively && ambient.current === null) {
      // gesto contínuo (comer, acenar): poucos quadros por segundo bastam e poupam bateria
      ambient.current = window.setTimeout(() => {
        ambient.current = null;
        invalidate();
      }, AMBIENT_MS);
    }
  });

  const mat = <meshStandardMaterial roughness={0.75} />;
  const inst = (key: keyof Parts, g: BufferGeometry, cap: number, shadow = true) => (
    <instancedMesh
      key={key}
      ref={(el: InstancedMesh | null) => { refs.current[key] = el ?? undefined; }}
      args={[g, undefined, cap]}
      count={0}
      frustumCulled={false}
      castShadow={shadow}
    >
      {mat}
    </instancedMesh>
  );
  return (
    <group visible={visible}>
      {inst("torso", geo.torso, CAP)}
      {inst("head", geo.head, CAP)}
      {inst("hair", geo.hair, CAP)}
      {inst("thigh", geo.thigh, CAP * 2)}
      {inst("shin", geo.shin, CAP * 2)}
      {inst("arm", geo.arm, CAP * 2)}
      {inst("apron", geo.apron, CAP, false)}
      {inst("plate", geo.plate, PLATE_CAP, false)}
    </group>
  );
}
