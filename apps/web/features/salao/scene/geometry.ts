import { BufferGeometry, CylinderGeometry, Float32BufferAttribute, IcosahedronGeometry, LatheGeometry, Matrix4, SphereGeometry, Vector2 } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { TableShape } from "../types";

// SALÃO 3D — formas da maquete, geradas no código (nada é baixado: leve no celular e sem licença de modelo).
// Cada mesa vira poucas malhas: as peças do mesmo material são FUNDIDAS numa geometria só (uma chamada de desenho por
// material) e guardadas por formato+lugares: mesas iguais reaproveitam a mesma geometria.

export const TABLE_HEIGHT = 0.76;
export const CLOTH_DROP = 0.36; // quanto a toalha cai pela borda (o pé da mesa aparece embaixo)
const CHAIR_GAP = 0.35; // distância da borda da mesa até o centro da cadeira

export type TableLayoutKey = { shape: TableShape; seats: number };
export type Spot = { x: number; z: number; ry: number };

export function tableSize({ shape, seats }: TableLayoutKey) {
  if (shape === "ROUND") return { w: seats > 4 ? 1.3 : 0.9, d: seats > 4 ? 1.3 : 0.9 };
  if (shape === "RECT") return { w: Math.max(1.4, Math.ceil(seats / 2) * 0.65), d: 0.85 };
  // quadrada: cadeiras divididas pelos 4 lados; o lado cresce para caber uma cadeira (44 cm) por vaga com folga
  const perSide = Math.ceil(seats / 4);
  const side = perSide <= 1 ? 0.85 : (perSide + 1) * 0.5;
  return { w: side, d: side };
}

/** Posições das cadeiras em volta do tampo (coordenadas locais da mesa). `ry` vira a frente da cadeira para a mesa. */
export function chairSpots(layout: TableLayoutKey): Spot[] {
  const { shape, seats } = layout;
  const { w, d } = tableSize(layout);
  if (shape === "ROUND") {
    const r = w / 2 + CHAIR_GAP;
    return Array.from({ length: seats }, (_, i) => {
      const a = (i / seats) * Math.PI * 2;
      return { x: Math.cos(a) * r, z: Math.sin(a) * r, ry: -a - Math.PI / 2 };
    });
  }
  // retangular/quadrada: metade de cada lado comprido; sobra vai na cabeceira
  const spots: Spot[] = [];
  const perSide = shape === "RECT" ? Math.floor(seats / 2) : Math.ceil(seats / 4);
  const sides = shape === "RECT" ? 2 : 4;
  let left = seats;
  for (let s = 0; s < sides && left > 0; s++) {
    const n = s === sides - 1 ? left : Math.min(perSide, left);
    // retangular: os DOIS lados usados são os compridos (largura w); quadrada: lados alternam w/d
    const len = shape === "RECT" || s % 2 === 0 ? w : d;
    for (let i = 0; i < n; i++) {
      const off = ((i + 1) / (n + 1)) * len - len / 2;
      if (s === 0) spots.push({ x: off, z: d / 2 + CHAIR_GAP, ry: Math.PI });
      if (s === 1) spots.push({ x: shape === "RECT" ? off : w / 2 + CHAIR_GAP, z: shape === "RECT" ? -d / 2 - CHAIR_GAP : off, ry: shape === "RECT" ? 0 : -Math.PI / 2 });
      if (s === 2) spots.push({ x: off, z: -d / 2 - CHAIR_GAP, ry: 0 });
      if (s === 3) spots.push({ x: -w / 2 - CHAIR_GAP, z: off, ry: Math.PI / 2 });
    }
    left -= n;
  }
  return spots;
}

// ---------- contorno do tampo (retângulo de cantos redondos; a mesa redonda é o caso "canto = raio") ----------

type OutlinePoint = { x: number; z: number; nx: number; nz: number; u: number };

/** Contorno fechado (sem repetir o 1º ponto) com a normal para fora e o comprimento acumulado `u`. */
export function roundedOutline(w: number, d: number, radius: number, step = 0.06): OutlinePoint[] {
  const r = Math.min(radius, w / 2, d / 2);
  const hx = w / 2 - r;
  const hz = d / 2 - r;
  const corners = [
    { cx: hx, cz: hz, a0: 0 },
    { cx: -hx, cz: hz, a0: Math.PI / 2 },
    { cx: -hx, cz: -hz, a0: Math.PI },
    { cx: hx, cz: -hz, a0: (3 * Math.PI) / 2 },
  ];
  const raw: { x: number; z: number; nx: number; nz: number }[] = [];
  const arcSteps = Math.max(3, Math.ceil(((Math.PI / 2) * r) / step));
  corners.forEach((c, k) => {
    for (let j = 0; j <= arcSteps; j++) {
      const a = c.a0 + (j / arcSteps) * (Math.PI / 2);
      raw.push({ x: c.cx + Math.cos(a) * r, z: c.cz + Math.sin(a) * r, nx: Math.cos(a), nz: Math.sin(a) });
    }
    // lado reto até o próximo canto
    const next = corners[(k + 1) % 4];
    const end = { x: c.cx + Math.cos(c.a0 + Math.PI / 2) * r, z: c.cz + Math.sin(c.a0 + Math.PI / 2) * r };
    const start = { x: next.cx + Math.cos(next.a0) * r, z: next.cz + Math.sin(next.a0) * r };
    const len = Math.hypot(start.x - end.x, start.z - end.z);
    const n = Math.floor(len / step);
    for (let j = 1; j < n; j++) {
      const t = j / n;
      raw.push({ x: end.x + (start.x - end.x) * t, z: end.z + (start.z - end.z) * t, nx: Math.cos(c.a0 + Math.PI / 2), nz: Math.sin(c.a0 + Math.PI / 2) });
    }
  });
  // tira pontos repetidos (mesa redonda: o fim de um canto é o começo do outro)
  const pts = raw.filter((p, i) => {
    const prev = raw[(i - 1 + raw.length) % raw.length];
    return i === 0 ? Math.hypot(p.x - raw[raw.length - 1].x, p.z - raw[raw.length - 1].z) > 1e-6 : Math.hypot(p.x - prev.x, p.z - prev.z) > 1e-6;
  });
  let u = 0;
  return pts.map((p, i) => {
    if (i > 0) u += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
    return { ...p, u };
  });
}

/**
 * Toalha: tampo + caimento. Cada ponto do contorno desce por um perfil (dobra arredondada na quina, depois cai quase
 * reto, abrindo um pouco) e a barra ondula em dobras suaves (mais forte perto da barra, nenhuma no tampo).
 */
export function clothGeometry(w: number, d: number, radius: number, top: number, drop = CLOTH_DROP): BufferGeometry {
  const overhang = 0.015;
  const outline = roundedOutline(w + overhang * 2, d + overhang * 2, radius + overhang);
  const perimeter = outline[outline.length - 1].u + Math.hypot(outline[0].x - outline[outline.length - 1].x, outline[0].z - outline[outline.length - 1].z);
  const folds = Math.max(6, Math.round(perimeter / 0.22)); // número inteiro de dobras: a costura fecha sem degrau
  const edge = 0.03; // raio da dobra na quina do tampo
  const edgeArc = (Math.PI / 2) * edge;
  const rows = 14;
  const n = outline.length;
  const positions: number[] = [0, top, 0]; // centro do tampo
  for (const p of outline) positions.push(p.x, top, p.z); // anel do tampo
  for (let j = 0; j <= rows; j++) {
    const s = (j / rows) * (edgeArc + drop);
    for (const p of outline) {
      let out: number;
      let y: number;
      if (s <= edgeArc) {
        const a = s / edge;
        out = edge * Math.sin(a);
        y = top - edge * (1 - Math.cos(a));
      } else {
        const t = s - edgeArc;
        const f = t / drop;
        const wave = Math.sin((p.u / perimeter) * folds * Math.PI * 2);
        out = edge + t * 0.08 + 0.028 * f ** 1.6 * wave;
        y = top - edge - t + 0.012 * f * Math.cos((p.u / perimeter) * folds * Math.PI * 2);
      }
      positions.push(p.x + p.nx * out, y, p.z + p.nz * out);
    }
  }
  const index: number[] = [];
  for (let i = 0; i < n; i++) index.push(0, 1 + ((i + 1) % n), 1 + i); // tampo (leque a partir do centro)
  const base = 1 + n;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < n; i++) {
      const a = base + j * n + i;
      const b = base + j * n + ((i + 1) % n);
      const c = base + (j + 1) * n + i;
      const e = base + (j + 1) * n + ((i + 1) % n);
      index.push(a, b, c, b, e, c);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

// ---------- helpers ----------

const at = (geo: BufferGeometry, x: number, y: number, z: number, ry = 0, rx = 0) =>
  geo.applyMatrix4(new Matrix4().makeRotationX(rx).premultiply(new Matrix4().makeRotationY(ry)).setPosition(x, y, z));

function merge(parts: BufferGeometry[]): BufferGeometry {
  // mergeGeometries exige os mesmos atributos: deixa todas sem índice e só com posição/normal/uv
  const clean = parts.map((g) => {
    const flat = g.index ? g.toNonIndexed() : g;
    for (const name of Object.keys(flat.attributes)) if (!["position", "normal", "uv"].includes(name)) flat.deleteAttribute(name);
    if (!flat.attributes.uv) flat.setAttribute("uv", new Float32BufferAttribute(new Float32Array((flat.attributes.position.count) * 2), 2));
    return flat;
  });
  const merged = mergeGeometries(clean, false);
  if (!merged) throw new Error("salão 3D: falha ao juntar as peças");
  return merged;
}

// ---------- cadeira (frente = +z, para a mesa) ----------

function chairParts(): { wood: BufferGeometry[]; cushion: BufferGeometry[] } {
  const wood: BufferGeometry[] = [];
  const seatY = 0.45;
  wood.push(at(new RoundedBoxGeometry(0.44, 0.04, 0.42, 2, 0.012), 0, seatY, 0));
  for (const [x, z] of [[0.19, 0.17], [-0.19, 0.17]]) wood.push(at(new CylinderGeometry(0.016, 0.012, seatY, 8), x, seatY / 2, z));
  // pernas de trás sobem e viram o encosto
  for (const x of [0.19, -0.19]) wood.push(at(new CylinderGeometry(0.017, 0.013, 0.94, 8), x, 0.47, -0.185, 0, -0.06));
  wood.push(at(new RoundedBoxGeometry(0.42, 0.09, 0.03, 2, 0.012), 0, 0.88, -0.21, 0, -0.06)); // travessa de cima
  for (const x of [-0.1, 0, 0.1]) wood.push(at(new RoundedBoxGeometry(0.045, 0.3, 0.018, 1, 0.006), x, 0.68, -0.198, 0, -0.06)); // ripas
  wood.push(at(new CylinderGeometry(0.008, 0.008, 0.38, 6), 0, 0.14, 0.17, Math.PI / 2, Math.PI / 2)); // travessa entre as pernas da frente
  const cushion = [at(new RoundedBoxGeometry(0.4, 0.05, 0.38, 3, 0.02), 0, seatY + 0.04, 0.01)];
  return { wood, cushion };
}

// ---------- mesa ----------

export type TableGeometries = {
  cloth: BufferGeometry;
  wood: BufferGeometry; // pé da mesa + cadeiras
  cushion: BufferGeometry; // almofadas + guardanapos
  ceramic: BufferGeometry; // pratos + vasinho
  metal: BufferGeometry; // talheres
  glass: BufferGeometry; // taças
  flower: BufferGeometry; // flores do centro
  leaf: BufferGeometry; // folhas/caule do arranjo
};

const plateProfile = [new Vector2(0, 0), new Vector2(0.075, 0), new Vector2(0.09, 0.008), new Vector2(0.115, 0.016), new Vector2(0.12, 0.018), new Vector2(0.118, 0.02), new Vector2(0.09, 0.011), new Vector2(0, 0.009)];
const glassProfile = [new Vector2(0, 0), new Vector2(0.032, 0), new Vector2(0.033, 0.004), new Vector2(0.006, 0.01), new Vector2(0.005, 0.07), new Vector2(0.03, 0.095), new Vector2(0.038, 0.15), new Vector2(0.036, 0.15), new Vector2(0.028, 0.1), new Vector2(0, 0.085)];
const vaseProfile = [new Vector2(0, 0), new Vector2(0.04, 0), new Vector2(0.05, 0.04), new Vector2(0.035, 0.11), new Vector2(0.02, 0.15), new Vector2(0.026, 0.165), new Vector2(0.018, 0.165), new Vector2(0, 0.1)];

const cache = new Map<string, TableGeometries>();

/** Geometrias de UMA mesa com as cadeiras e a mesa posta. Iguais por formato+lugares: reaproveitadas entre mesas. */
export function tableGeometries(layout: TableLayoutKey): TableGeometries {
  const { w, d } = tableSize(layout);
  const round = layout.shape === "ROUND";
  return buildTable(`${layout.shape}:${layout.seats}`, { w, d, round, legs: round ? [] : cornerLegs(0, w, d), spots: chairSpots(layout), vases: [0] });
}

// ---------- mesas juntas: uma mesa comprida ----------

/** Peças de mesas juntas lado a lado (na ordem do grupo, a principal primeiro) ao longo do comprimento. */
export function joinedFootprint(parts: readonly { w: number; d: number }[]) {
  const length = parts.reduce((sum, p) => sum + p.w, 0);
  const depth = Math.max(...parts.map((p) => p.d));
  let start = -length / 2;
  const centers = parts.map((p) => {
    const c = start + p.w / 2;
    start += p.w;
    return c;
  });
  return { length, depth, centers };
}

/** Cadeiras da mesa comprida: uma em cada ponta (a partir de 4 lugares) e o resto dividido pelos dois lados compridos. */
export function longTableSpots(length: number, depth: number, seats: number): Spot[] {
  const ends = seats >= 4 ? 2 : 0;
  const rest = seats - ends;
  const sideA = Math.ceil(rest / 2);
  const sideB = rest - sideA;
  const spots: Spot[] = [];
  const along = (n: number, z: number, ry: number) => {
    for (let i = 0; i < n; i++) spots.push({ x: ((i + 1) / (n + 1)) * length - length / 2, z, ry });
  };
  along(sideA, depth / 2 + CHAIR_GAP, Math.PI);
  along(sideB, -depth / 2 - CHAIR_GAP, 0);
  if (ends) spots.push({ x: length / 2 + CHAIR_GAP, z: 0, ry: -Math.PI / 2 }, { x: -length / 2 - CHAIR_GAP, z: 0, ry: Math.PI / 2 });
  return spots;
}

/** Mesas juntas: UMA toalha comprida, os pés de cada mesa, cadeiras pela regra de lugares do grupo, um vasinho por mesa. */
export function joinedTableGeometries(parts: readonly { w: number; d: number }[], seats: number): TableGeometries {
  const { length, depth, centers } = joinedFootprint(parts);
  const legs = parts.flatMap((p, i) => cornerLegs(centers[i], p.w, depth));
  const key = `junta:${parts.map((p) => `${p.w.toFixed(2)}x${p.d.toFixed(2)}`).join("+")}:${seats}`;
  return buildTable(key, { w: length, d: depth, round: false, legs, spots: longTableSpots(length, depth, seats), vases: centers });
}

function cornerLegs(cx: number, w: number, d: number): [number, number][] {
  const lx = w / 2 - 0.07;
  const lz = d / 2 - 0.07;
  return [[cx + lx, lz], [cx - lx, lz], [cx + lx, -lz], [cx - lx, -lz]];
}

type TableSpec = { w: number; d: number; round: boolean; legs: [number, number][]; spots: Spot[]; vases: number[] };

function buildTable(key: string, { w, d, round, legs, spots, vases }: TableSpec): TableGeometries {
  const hit = cache.get(key);
  if (hit) return hit;
  const top = TABLE_HEIGHT;
  const cloth = clothGeometry(w, d, round ? w / 2 : 0.06, top + 0.004);

  const wood: BufferGeometry[] = [];
  if (round) {
    wood.push(at(new CylinderGeometry(0.05, 0.06, top - 0.04, 12), 0, (top - 0.04) / 2, 0));
    wood.push(at(new CylinderGeometry(0.06, 0.24, 0.05, 24), 0, 0.025, 0)); // base
  }
  for (const [x, z] of legs) wood.push(at(new CylinderGeometry(0.03, 0.022, top - 0.03, 10), x, (top - 0.03) / 2, z));
  wood.push(at(round ? new CylinderGeometry(w / 2 - 0.01, w / 2 - 0.01, 0.03, 32) : new RoundedBoxGeometry(w - 0.02, 0.03, d - 0.02, 2, 0.01), 0, top - 0.015, 0)); // tampo (sob a toalha)

  const cushion: BufferGeometry[] = [];
  const ceramic: BufferGeometry[] = [];
  const metal: BufferGeometry[] = [];
  const glass: BufferGeometry[] = [];
  const chair = chairParts();
  const y = top + 0.006;
  for (const spot of spots) {
    const place = new Matrix4().makeRotationY(spot.ry).setPosition(spot.x, 0, spot.z);
    for (const g of chair.wood) wood.push(g.clone().applyMatrix4(place));
    for (const g of chair.cushion) cushion.push(g.clone().applyMatrix4(place));
    // mesa posta: prato na frente da cadeira, garfo/guardanapo à esquerda, faca à direita, taça acima da faca
    const toTable = { x: Math.sin(spot.ry), z: Math.cos(spot.ry) };
    const inset = CHAIR_GAP + (round ? 0.17 : 0.165);
    const setting = new Matrix4().makeRotationY(spot.ry).setPosition(spot.x + toTable.x * inset, y, spot.z + toTable.z * inset);
    const local = (g: BufferGeometry, x: number, yy: number, z: number, ry = 0) => at(g, x, yy, z, ry).applyMatrix4(setting);
    ceramic.push(local(new LatheGeometry(plateProfile, 24), 0, 0, 0));
    cushion.push(local(new RoundedBoxGeometry(0.07, 0.008, 0.14, 1, 0.003), 0.16, 0.004, 0)); // guardanapo (lado esquerdo de quem senta)
    metal.push(local(new RoundedBoxGeometry(0.012, 0.004, 0.15, 1, 0.002), 0.16, 0.011, 0)); // garfo
    metal.push(local(new RoundedBoxGeometry(0.012, 0.004, 0.16, 1, 0.002), -0.145, 0.003, 0)); // faca
    glass.push(local(new LatheGeometry(glassProfile, 16), -0.15, 0, 0.13));
  }

  // arranjo do centro: vasinho de cerâmica com três flores (mesas juntas: um por mesa)
  const flower: BufferGeometry[] = [];
  const leaf: BufferGeometry[] = [];
  for (const vx of vases) {
    ceramic.push(at(new LatheGeometry(vaseProfile, 20), vx, y, 0));
    for (const [x, z, h] of [[0.03, 0, 0.27], [-0.025, 0.02, 0.24], [0, -0.03, 0.3]]) {
      leaf.push(at(new CylinderGeometry(0.003, 0.003, h - 0.1, 5), vx + x / 2, y + 0.1 + (h - 0.1) / 2, z / 2));
      flower.push(at(new SphereGeometry(0.028, 10, 8), vx + x, y + h, z));
    }
    leaf.push(at(new IcosahedronGeometry(0.03, 0).scale(1, 0.4, 1.8), vx + 0.02, y + 0.2, 0.01, 0.6));
    leaf.push(at(new IcosahedronGeometry(0.03, 0).scale(1, 0.4, 1.8), vx - 0.02, y + 0.19, -0.01, -0.9));
  }

  const result: TableGeometries = {
    cloth,
    wood: merge(wood),
    cushion: merge(cushion),
    ceramic: merge(ceramic),
    metal: merge(metal),
    glass: merge(glass),
    flower: merge(flower),
    leaf: merge(leaf),
  };
  cache.set(key, result);
  return result;
}

// ---------- elementos do salão ----------

const potProfile = [new Vector2(0, 0), new Vector2(0.16, 0), new Vector2(0.2, 0.34), new Vector2(0.23, 0.36), new Vector2(0.23, 0.4), new Vector2(0.19, 0.4), new Vector2(0.18, 0.36), new Vector2(0, 0.36)];

export function plantGeometries(size: number): { pot: BufferGeometry; soil: BufferGeometry; leaves: BufferGeometry; leavesDark: BufferGeometry } {
  const k = Math.max(0.8, size / 0.6);
  const leaves: BufferGeometry[] = [];
  const leavesDark: BufferGeometry[] = [];
  const blobs: [number, number, number, number][] = [[0, 0.78, 0, 0.26], [0.14, 0.66, 0.06, 0.2], [-0.13, 0.7, -0.05, 0.21], [0.04, 0.62, -0.15, 0.18], [-0.05, 0.98, 0.04, 0.17], [0.08, 0.9, 0.1, 0.15]];
  blobs.forEach(([x, y, z, r], i) => (i % 2 ? leavesDark : leaves).push(at(new IcosahedronGeometry(r, 1), x, y, z)));
  const scale = (g: BufferGeometry) => g.scale(k, k, k);
  return {
    pot: scale(new LatheGeometry(potProfile, 24)),
    soil: scale(at(new CylinderGeometry(0.185, 0.185, 0.01, 20), 0, 0.37, 0)),
    leaves: scale(merge(leaves)),
    leavesDark: scale(merge(leavesDark)),
  };
}
