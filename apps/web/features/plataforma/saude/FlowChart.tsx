"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/shared/icons/Icon";
import { LEVEL_LABEL, type ChartLevel, type ChartModel, type ChartNode } from "./flowModel";

// Fluxograma em grade: caixas posicionadas por (coluna, linha) e setas ORTOGONAIS que andam pelos corredores entre as caixas
// (nunca por cima de outra caixa). Zoom por botões e "Ajustar" (cabe na largura). Cada caixa é um botão: abre o detalhe.
export const NODE_W = 200;
export const NODE_H = 92;
export const COL_GAP = 68;
export const ROW_GAP = 48;
const PAD = 16;
const HEAD = 40;
const RADIUS = 9;

type Box = { x: number; y: number };
type Point = [number, number];

export function layout(model: ChartModel) {
  const head = model.columns ? HEAD : 0;
  const cols = Math.max(1, ...model.nodes.map((n) => n.col + 1));
  const rows = Math.max(1, ...model.nodes.map((n) => n.row + 1));
  const width = PAD * 2 + cols * NODE_W + (cols - 1) * COL_GAP;
  const height = PAD + head + rows * NODE_H + (rows - 1) * ROW_GAP + ROW_GAP / 2 + PAD;
  const boxes = new Map<string, Box>(model.nodes.map((n) => [n.id, { x: PAD + n.col * (NODE_W + COL_GAP), y: PAD + head + n.row * (NODE_H + ROW_GAP) }]));
  return { width, height, boxes, head };
}

/** Pontos do caminho ortogonal de `a` até `b` (cantos arredondados depois, em `pathOf`). */
export function route(a: Box, b: Box): Point[] {
  const dc = Math.round((b.x - a.x) / (NODE_W + COL_GAP));
  const ay = a.y + NODE_H / 2;
  const by = b.y + NODE_H / 2;
  if (dc === 0) {
    const down = b.y > a.y;
    const adjacent = Math.abs(b.y - a.y) <= NODE_H + ROW_GAP + 1;
    if (adjacent) return [[a.x + NODE_W / 2, down ? a.y + NODE_H : a.y], [b.x + NODE_W / 2, down ? b.y : b.y + NODE_H]];
    const lane = a.x + NODE_W + COL_GAP / 2; // pula as caixas do meio pelo corredor à direita
    return [[a.x + NODE_W, ay], [lane, ay], [lane, by], [b.x + NODE_W, by]];
  }
  const forward = dc > 0;
  const sx = forward ? a.x + NODE_W : a.x;
  const tx = forward ? b.x : b.x + NODE_W;
  const out = forward ? sx + COL_GAP / 2 : sx - COL_GAP / 2;
  const into = forward ? tx - COL_GAP / 2 : tx + COL_GAP / 2;
  if (Math.abs(dc) === 1) {
    if (ay === by) return [[sx, ay], [tx, by]];
    return [[sx, ay], [out, ay], [out, by], [tx, by]];
  }
  // várias colunas: desce (ou sobe) para o corredor entre linhas e anda por ele
  const lane = by < ay ? a.y - ROW_GAP / 2 : a.y + NODE_H + ROW_GAP / 2;
  return [[sx, ay], [out, ay], [out, lane], [into, lane], [into, by], [tx, by]];
}

export function pathOf(points: Point[]): string {
  if (points.length < 2) return "";
  let d = `M ${points[0][0]} ${points[0][1]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i - 1];
    const [cx, cy] = points[i];
    const [nx, ny] = points[i + 1];
    const r1 = Math.min(RADIUS, Math.hypot(cx - px, cy - py) / 2);
    const r2 = Math.min(RADIUS, Math.hypot(nx - cx, ny - cy) / 2);
    const inX = cx - Math.sign(cx - px) * r1;
    const inY = cy - Math.sign(cy - py) * r1;
    const outX = cx + Math.sign(nx - cx) * r2;
    const outY = cy + Math.sign(ny - cy) * r2;
    d += ` L ${inX} ${inY} Q ${cx} ${cy} ${outX} ${outY}`;
  }
  const last = points[points.length - 1];
  return `${d} L ${last[0]} ${last[1]}`;
}

/** Onde vai o rótulo da seta: meio do segmento mais longo (fica no corredor, fora das caixas). */
export function labelPoint(points: Point[]): Point {
  let best = 0;
  let bestLen = -1;
  for (let i = 0; i < points.length - 1; i++) {
    const len = Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]);
    if (len > bestLen) { bestLen = len; best = i; }
  }
  return [(points[best][0] + points[best + 1][0]) / 2, (points[best][1] + points[best + 1][1]) / 2];
}

const LEVEL_ICON: Record<ChartLevel, "check" | "alert" | "close" | "info"> = { ok: "check", warn: "alert", fail: "close", idle: "info", note: "info" };

export function LevelChip({ level, children }: { level: ChartLevel; children?: React.ReactNode }) {
  return <span className={`hc-chip hc-chip--${level}`}><Icon name={LEVEL_ICON[level]} size={13} />{children ?? LEVEL_LABEL[level]}</span>;
}

const ZOOM_MIN = 0.4;
const ZOOM_MAX = 1.5;

export function FlowChart({ model, label, selected, onSelect }: {
  model: ChartModel;
  label: string;
  selected?: string | null;
  onSelect?: (id: string) => void;
}) {
  const { width, height, boxes, head } = useMemo(() => layout(model), [model]);
  const viewport = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [fitted, setFitted] = useState(false);
  const levelOf = useMemo(() => new Map(model.nodes.map((n) => [n.id, n.level])), [model.nodes]);

  const fit = useCallback(() => {
    const available = viewport.current?.clientWidth ?? 0;
    if (available > 0) setScale(Math.max(ZOOM_MIN, Math.min(1, (available - 2) / width)));
  }, [width]);
  useEffect(() => {
    if (!fitted) {
      fit();
      setFitted(true);
    }
  }, [fit, fitted]);

  const zoom = (delta: number) => setScale((s) => Math.round(Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, s + delta)) * 100) / 100);

  return <div className="hc-chart">
    <div className="hc-chart__tools" role="group" aria-label={`Zoom do ${label}`}>
      <button type="button" className="hc-tool" onClick={() => zoom(-0.1)} aria-label="Diminuir">−</button>
      <span className="hc-tool__value" aria-live="polite">{Math.round(scale * 100)}%</span>
      <button type="button" className="hc-tool" onClick={() => zoom(0.1)} aria-label="Aumentar">+</button>
      <button type="button" className="hc-tool" onClick={fit}>Ajustar</button>
      <button type="button" className="hc-tool" onClick={() => setScale(1)}>100%</button>
    </div>
    <div className="hc-chart__viewport" ref={viewport} role="region" aria-label={label} tabIndex={0}>
      <div style={{ width: width * scale, height: height * scale }}>
        <div className="hc-chart__canvas" style={{ width, height, transform: `scale(${scale})` }}>
          {model.columns?.map((column) => <div key={column.col} className="hc-column" style={{ left: PAD + column.col * (NODE_W + COL_GAP), width: NODE_W, top: PAD, height: head - 10 }}>
            <strong>{column.title}</strong><LevelChip level={column.level} />
          </div>)}
          <svg className="hc-edges" width={width} height={height} aria-hidden="true">
            <defs>
              {(["ok", "warn", "fail", "idle", "note"] as const).map((level) => <marker key={level} id={`hc-arrow-${level}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" className={`hc-arrow hc-arrow--${level}`} />
              </marker>)}
            </defs>
            {model.edges.map((edge) => {
              const a = boxes.get(edge.from);
              const b = boxes.get(edge.to);
              if (!a || !b) return null;
              const points = route(a, b);
              const d = pathOf(points);
              const level = levelOf.get(edge.to) ?? "idle";
              const active = level !== "idle";
              const [lx, ly] = labelPoint(points);
              return <g key={`${edge.from}-${edge.to}`} className={`hc-edge hc-edge--${level} hc-edge--${edge.kind}`}>
                <path d={d} markerEnd={`url(#hc-arrow-${level})`} />
                {active && edge.kind === "main" && <path d={d} className="hc-edge__flow" />}
                {edge.label && <g className="hc-edge__label" transform={`translate(${lx} ${ly})`}>
                  <rect x={-(edge.label.length * 3.6 + 8)} y={-10} width={edge.label.length * 7.2 + 16} height={20} rx={10} />
                  <text textAnchor="middle" dy="4">{edge.label}</text>
                </g>}
              </g>;
            })}
          </svg>
          {model.nodes.map((node) => <FlowBox key={node.id} node={node} box={boxes.get(node.id)!} selected={selected === node.id} onSelect={onSelect} />)}
        </div>
      </div>
    </div>
  </div>;
}

function FlowBox({ node, box, selected, onSelect }: { node: ChartNode; box: Box; selected: boolean; onSelect?: (id: string) => void }) {
  return <button
    type="button"
    className={`hc-node hc-node--${node.level}`}
    style={{ left: box.x, top: box.y, width: NODE_W, height: NODE_H }}
    aria-pressed={onSelect ? selected : undefined}
    aria-label={`${node.title}: ${LEVEL_LABEL[node.level]}. ${node.metric}. ${node.subtitle}`}
    onClick={onSelect ? () => onSelect(node.id) : undefined}
    tabIndex={onSelect ? 0 : -1}
  >
    <span className="hc-node__head"><span className="hc-node__icon"><Icon name={node.icon} size={16} /></span><strong>{node.title}</strong></span>
    <span className="hc-node__sub">{node.subtitle}</span>
    <span className="hc-node__foot"><LevelChip level={node.level} /><span className="hc-node__metric">{node.metric}</span></span>
  </button>;
}
