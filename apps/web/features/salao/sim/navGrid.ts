// SALÃO 3D — por onde as figuras andam. Grade do piso (células de 25 cm) com mesas, cadeiras, balcões, paredes e plantas
// BLOQUEADOS (com folga para o corpo), e caminho mais curto por A* em 8 direções, depois "puxado" em linha reta onde dá
// (string pulling): ninguém atravessa móvel. Lógica pura (sem three.js), testada em navGrid.test.ts.

export type Point = { x: number; z: number };
/** Retângulo girado no piso: centro, meia-largura (x local), meia-profundidade (z local), giro em radianos (como o three: eixo y). */
export type Obstacle = { x: number; z: number; hw: number; hd: number; rot: number };
export type Bounds = { x0: number; x1: number; z0: number; z1: number };

export type NavGrid = { x0: number; z0: number; cell: number; cols: number; rows: number; blocked: Uint8Array };

const BODY = 0.22; // folga do corpo em volta de qualquer obstáculo

/** Ponto do piso no espaço local do obstáculo (desfaz o giro do three em y). */
function local(o: Obstacle, p: Point): Point {
  const dx = p.x - o.x;
  const dz = p.z - o.z;
  const c = Math.cos(o.rot);
  const s = Math.sin(o.rot);
  return { x: dx * c - dz * s, z: dx * s + dz * c };
}

export function insideObstacle(o: Obstacle, p: Point, pad = 0): boolean {
  const l = local(o, p);
  return Math.abs(l.x) <= o.hw + pad && Math.abs(l.z) <= o.hd + pad;
}

export function buildNavGrid(bounds: Bounds, obstacles: readonly Obstacle[], blockedAreas: readonly Bounds[] = [], cell = 0.25): NavGrid {
  const cols = Math.max(1, Math.ceil((bounds.x1 - bounds.x0) / cell));
  const rows = Math.max(1, Math.ceil((bounds.z1 - bounds.z0) / cell));
  const blocked = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const p = { x: bounds.x0 + (c + 0.5) * cell, z: bounds.z0 + (r + 0.5) * cell };
      // borda do salão (paredes) e áreas fora do piso (o vão do U)
      const nearWall = p.x - bounds.x0 < BODY || bounds.x1 - p.x < BODY || p.z - bounds.z0 < BODY || bounds.z1 - p.z < BODY;
      const outside = blockedAreas.some((a) => p.x >= a.x0 - BODY && p.x <= a.x1 + BODY && p.z >= a.z0 - BODY && p.z <= a.z1 + BODY);
      if (nearWall || outside || obstacles.some((o) => insideObstacle(o, p, BODY))) blocked[r * cols + c] = 1;
    }
  }
  return { x0: bounds.x0, z0: bounds.z0, cell, cols, rows, blocked };
}

const cellOf = (g: NavGrid, p: Point) => ({
  c: Math.min(g.cols - 1, Math.max(0, Math.floor((p.x - g.x0) / g.cell))),
  r: Math.min(g.rows - 1, Math.max(0, Math.floor((p.z - g.z0) / g.cell))),
});
const centerOf = (g: NavGrid, i: number): Point => ({ x: g.x0 + ((i % g.cols) + 0.5) * g.cell, z: g.z0 + (Math.floor(i / g.cols) + 0.5) * g.cell });

export function isFree(g: NavGrid, p: Point): boolean {
  if (p.x < g.x0 || p.z < g.z0 || p.x >= g.x0 + g.cols * g.cell || p.z >= g.z0 + g.rows * g.cell) return false;
  const { c, r } = cellOf(g, p);
  return g.blocked[r * g.cols + c] === 0;
}

/** Célula livre mais perto do ponto (busca em anéis). -1 se a grade inteira estiver bloqueada. */
function nearestFree(g: NavGrid, p: Point): number {
  const { c, r } = cellOf(g, p);
  const max = Math.max(g.cols, g.rows);
  for (let ring = 0; ring <= max; ring++) {
    let best = -1;
    let bestD = Infinity;
    for (let dr = -ring; dr <= ring; dr++) {
      for (let dc = -ring; dc <= ring; dc++) {
        if (Math.max(Math.abs(dr), Math.abs(dc)) !== ring) continue;
        const rr = r + dr;
        const cc = c + dc;
        if (rr < 0 || cc < 0 || rr >= g.rows || cc >= g.cols) continue;
        const i = rr * g.cols + cc;
        if (g.blocked[i]) continue;
        const q = centerOf(g, i);
        const d = (q.x - p.x) ** 2 + (q.z - p.z) ** 2;
        if (d < bestD) { bestD = d; best = i; }
      }
    }
    if (best >= 0) return best;
  }
  return -1;
}

/** O ponto do piso livre mais perto (centro da célula), ou null se não houver. */
export function nearestFreePoint(g: NavGrid, p: Point): Point | null {
  if (isFree(g, p)) return p;
  const i = nearestFree(g, p);
  return i < 0 ? null : centerOf(g, i);
}

/** Linha reta livre entre dois pontos (amostra a cada meia célula). */
export function lineOfSight(g: NavGrid, a: Point, b: Point): boolean {
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const steps = Math.max(1, Math.ceil(len / (g.cell / 2)));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (!isFree(g, { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t })) return false;
  }
  return true;
}

/** Fila de prioridade mínima (heap binário) para o A*. */
class Heap {
  private items: { i: number; f: number }[] = [];
  get size() { return this.items.length; }
  push(i: number, f: number) {
    const a = this.items;
    a.push({ i, f });
    let k = a.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (a[p].f <= a[k].f) break;
      [a[p], a[k]] = [a[k], a[p]];
      k = p;
    }
  }
  pop(): number {
    const a = this.items;
    const top = a[0].i;
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1;
        const r = l + 1;
        let m = k;
        if (l < a.length && a[l].f < a[m].f) m = l;
        if (r < a.length && a[r].f < a[m].f) m = r;
        if (m === k) break;
        [a[m], a[k]] = [a[k], a[m]];
        k = m;
      }
    }
    return top;
  }
}

/**
 * Caminho de `from` até `to` desviando dos obstáculos. Se o destino estiver bloqueado (ex.: a cadeira, dentro da área da
 * mesa), anda até a célula livre mais perto e o último passo vai direto ao destino (sentar na cadeira).
 * Devolve os pontos a percorrer (sem o ponto de partida), ou null se não houver caminho.
 */
export function findPath(g: NavGrid, from: Point, to: Point): Point[] | null {
  const start = nearestFree(g, from);
  const goal = nearestFree(g, to);
  if (start < 0 || goal < 0) return null;
  const n = g.cols * g.rows;
  const cost = new Float64Array(n).fill(Infinity);
  const came = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const gc = goal % g.cols;
  const gr = Math.floor(goal / g.cols);
  const h = (i: number) => {
    const dc = Math.abs((i % g.cols) - gc);
    const dr = Math.abs(Math.floor(i / g.cols) - gr);
    return Math.max(dc, dr) + (Math.SQRT2 - 1) * Math.min(dc, dr); // distância em 8 direções
  };
  const open = new Heap();
  cost[start] = 0;
  open.push(start, h(start));
  while (open.size) {
    const cur = open.pop();
    if (cur === goal) break;
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cc = cur % g.cols;
    const cr = Math.floor(cur / g.cols);
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const nc = cc + dc;
        const nr = cr + dr;
        if (nc < 0 || nr < 0 || nc >= g.cols || nr >= g.rows) continue;
        const ni = nr * g.cols + nc;
        if (g.blocked[ni] || closed[ni]) continue;
        // diagonal só com os dois lados livres (não "corta quina" de móvel)
        if (dr && dc && (g.blocked[cr * g.cols + nc] || g.blocked[nr * g.cols + cc])) continue;
        const next = cost[cur] + (dr && dc ? Math.SQRT2 : 1);
        if (next < cost[ni]) {
          cost[ni] = next;
          came[ni] = cur;
          open.push(ni, next + h(ni));
        }
      }
    }
  }
  if (start !== goal && came[goal] < 0) return null;
  const cells: number[] = [];
  for (let i = goal; i !== -1; i = i === start ? -1 : came[i]) cells.push(i);
  cells.reverse();
  // puxa o fio: pula pontos intermediários quando há linha reta livre
  const pts = cells.map((i) => centerOf(g, i));
  const out: Point[] = [];
  let anchor = isFree(g, from) ? from : pts[0];
  let k = 0;
  while (k < pts.length - 1) {
    let far = k + 1;
    for (let j = pts.length - 1; j > k + 1; j--) {
      if (lineOfSight(g, anchor, pts[j])) { far = j; break; }
    }
    out.push(pts[far]);
    anchor = pts[far];
    k = far;
  }
  if (!out.length) out.push(pts[pts.length - 1]);
  out.push(to);
  return out;
}
