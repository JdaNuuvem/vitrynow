// ORGANIZAR SALÃO — atalhos de teclado (só no modo organizar, fora de campos de texto). Lógica pura, testada em build.test.ts.
//  R / Shift+R gira · Delete remove o elemento · Ctrl+D duplica · setas movem 25 cm (Shift: 1 m) na direção da TELA ·
//  Ctrl+Z desfaz · Ctrl+Shift+Z ou Ctrl+Y refaz · Esc solta a seleção.

export type BuildCommand =
  | { kind: "rotate"; degrees: number }
  | { kind: "remove" }
  | { kind: "duplicate" }
  | { kind: "nudge"; dx: number; dz: number }
  | { kind: "undo" }
  | { kind: "redo" }
  | { kind: "deselect" };

export type KeyLike = { key: string; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; altKey?: boolean };

export const NUDGE = 0.25;
export const NUDGE_BIG = 1;
export const SHORTCUTS_HINT = "Atalhos: R gira · Delete remove · Ctrl+D duplica · setas movem · Ctrl+Z desfaz · Esc solta";

/**
 * Seta → passo no piso. "Para cima" = para longe da câmera; o passo vai pelo eixo do salão mais próximo dessa direção
 * (a mesa continua no grid). `azimuth` = ângulo da câmera (0 = olhando de +z para -z).
 */
export function nudgeVector(key: string, azimuth: number, step: number): { dx: number; dz: number } | null {
  const fwd = { x: -Math.sin(azimuth), z: -Math.cos(azimuth) };
  const right = { x: Math.cos(azimuth), z: -Math.sin(azimuth) };
  const dir = key === "ArrowUp" ? fwd : key === "ArrowDown" ? { x: -fwd.x, z: -fwd.z } : key === "ArrowRight" ? right : key === "ArrowLeft" ? { x: -right.x, z: -right.z } : null;
  if (!dir) return null;
  // eixo dominante; empate (câmera a 45° exatos, o isométrico): cima/baixo vão em z e lados em x, para não caírem no mesmo eixo
  const vertical = key === "ArrowUp" || key === "ArrowDown";
  const diff = Math.abs(dir.x) - Math.abs(dir.z);
  const alongX = Math.abs(diff) < 1e-6 ? !vertical : diff > 0;
  return alongX ? { dx: Math.sign(dir.x) * step, dz: 0 } : { dx: 0, dz: Math.sign(dir.z) * step };
}

export function buildCommand(e: KeyLike, azimuth: number): BuildCommand | null {
  const mod = !!(e.ctrlKey || e.metaKey);
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (e.altKey) return null;
  if (mod && key === "z") return e.shiftKey ? { kind: "redo" } : { kind: "undo" };
  if (mod && key === "y") return { kind: "redo" };
  if (mod && key === "d") return { kind: "duplicate" };
  if (mod) return null;
  if (key === "r") return { kind: "rotate", degrees: e.shiftKey ? -45 : 45 };
  if (key === "Delete" || key === "Backspace") return { kind: "remove" };
  if (key === "Escape") return { kind: "deselect" };
  const v = nudgeVector(key, azimuth, e.shiftKey ? NUDGE_BIG : NUDGE);
  return v ? { kind: "nudge", ...v } : null;
}

/** Tecla vinda de campo de texto/seleção (digitando): o atalho não age. */
export function typingTarget(target: EventTarget | null): boolean {
  const el = target as { tagName?: string; isContentEditable?: boolean } | null;
  if (!el?.tagName) return false;
  return el.isContentEditable === true || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}
