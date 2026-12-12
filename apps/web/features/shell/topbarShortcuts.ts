// Atalhos que o próprio usuário põe no menu de cima (ex.: Estoque), além das seções fixas. Ficam guardados NESTE
// navegador (localStorage): sem conta nova na API, e cada computador da loja pode ter os seus.
export const SHORTCUTS_KEY = "vitry.topbar.atalhos";
/** Mais que isso não cabe na barra sem apertar as outras seções. */
export const MAX_SHORTCUTS = 4;

/** Lê a lista guardada, descartando lixo, repetidos e páginas que este usuário não pode abrir (ex.: o funcionário). */
export function parseShortcuts(raw: string | null, allowed: ReadonlySet<string>, normalize: (id: string) => string = (id) => id): string[] {
  let value: unknown;
  try { value = raw ? JSON.parse(raw) : []; } catch { return []; }
  if (!Array.isArray(value)) return [];
  const ids = value.filter((id): id is string => typeof id === "string").map(normalize).filter((id) => allowed.has(id));
  return [...new Set(ids)].slice(0, MAX_SHORTCUTS);
}

export function readShortcuts(allowed: ReadonlySet<string>, normalize?: (id: string) => string): string[] {
  try { return parseShortcuts(window.localStorage.getItem(SHORTCUTS_KEY), allowed, normalize); } catch { return []; }
}

export function writeShortcuts(ids: readonly string[]) {
  try { window.localStorage.setItem(SHORTCUTS_KEY, JSON.stringify(ids)); } catch { /* sem armazenamento: vale só nesta visita */ }
}
