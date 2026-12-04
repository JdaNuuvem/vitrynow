import type { TableStatus } from "@meucardapio/shared-types";

// SALÃO 3D — paleta da cena. O WebGL precisa de cor concreta: os STATUS e o FUNDO vêm dos tokens do tema (lidos em tempo
// de execução, então acompanham claro/escuro); os MATERIAIS são a paleta fixa da maquete (madeira, linho, louça...).
export const MATERIALS = {
  floor: "#9b6b42", // tábuas (cada tábua varia um pouco em volta desta cor)
  floorGap: "#5b3a1f", // fresta entre tábuas
  wall: "#efe8dc",
  baseboard: "#cdbfa9",
  counterBody: "#6b4a2f",
  counterTop: "#e8e2d6", // pedra clara
  wood: "#5e3d25", // mesa e cadeiras
  cushion: "#8c2f3c", // almofada e guardanapo (vinho)
  cloth: "#f8f4ec", // toalha de linho
  ceramic: "#fbfaf7", // pratos e vasinho
  metal: "#c8ccd0", // talheres
  glass: "#dcecf0",
  flower: "#e7a33e",
  leaf: "#4f8a3c",
  leafDark: "#356b2a",
  pot: "#b5643b", // vaso de barro
  soil: "#3d2a1c",
  door: "#7a5a3a",
  brass: "#c9a463", // maçaneta
} as const;

const STATUS_TOKEN: Record<TableStatus, string> = {
  FREE: "--ok",
  OCCUPIED: "--danger",
  WAITING: "--info-ink",
  RESERVED: "--warn", // amarelo
  CALL_WAITER: "--ink", // escuro e pulsando
  ASK_BILL: "--color-primary",
  INACTIVE: "--line-strong",
};

/** Cor de um token CSS do tema (reserva neutra se o token não resolver). */
export function themeColor(token: string, fallback = "gray"): string {
  if (typeof window === "undefined") return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  return value || fallback;
}

/** Cor do status pelo token CSS (fallback neutro se o token não resolver). */
export function statusColor(status: TableStatus): string {
  return themeColor(STATUS_TOKEN[status]);
}

export const STATUS_TOKEN_VAR = STATUS_TOKEN;
