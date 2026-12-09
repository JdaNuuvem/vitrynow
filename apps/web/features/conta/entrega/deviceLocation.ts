import type { DeviceOrigin } from "@meucardapio/shared-types";

export type LocateResult = { ok: true; origin: DeviceOrigin } | { ok: false; error: string };

export const LOCATION_MESSAGES = {
  unsupported: "Este navegador não deixa usar a localização aqui. Use o endereço da loja ou abra o painel em um navegador atualizado (com https).",
  denied: "A localização foi bloqueada. Libere o acesso à localização no navegador (ícone ao lado do endereço do site) e tente de novo.",
  unavailable: "Não foi possível descobrir onde você está agora. Ligue a localização do aparelho ou tente perto de uma janela.",
  timeout: "A localização demorou demais para responder. Tente de novo.",
} as const;

/**
 * API de geolocalização do navegador: pede permissão uma vez e devolve as coordenadas do aparelho, com a precisão em
 * metros. Só funciona em página segura (https ou localhost). Nada é guardado: vale para a busca de bairros que vier em seguida.
 */
export function locateDevice(geo: Geolocation | undefined = typeof navigator === "undefined" ? undefined : navigator.geolocation,
  secure = typeof window === "undefined" ? false : window.isSecureContext): Promise<LocateResult> {
  if (!geo || !secure) return Promise.resolve({ ok: false, error: LOCATION_MESSAGES.unsupported });
  return new Promise((resolve) => {
    geo.getCurrentPosition(
      (position) => resolve({ ok: true, origin: {
        lat: position.coords.latitude, lng: position.coords.longitude,
        accuracyM: Number.isFinite(position.coords.accuracy) ? Math.round(position.coords.accuracy) : undefined,
      } }),
      (failure) => resolve({ ok: false, error: failure.code === 1 ? LOCATION_MESSAGES.denied : failure.code === 3 ? LOCATION_MESSAGES.timeout : LOCATION_MESSAGES.unavailable }),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  });
}

export const accuracyLabel = (meters?: number) =>
  meters === undefined ? "" : meters < 1000 ? `precisão de ${meters} m` : `precisão de ${(meters / 1000).toFixed(1).replace(".", ",")} km`;
