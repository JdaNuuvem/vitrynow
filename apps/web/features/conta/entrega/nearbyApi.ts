import type { AddNearbyZonesInput, AddNearbyZonesView, NearbyBand, NearbyZonesView } from "@meucardapio/shared-types";
import { FetchHttpClient } from "@/core/http/FetchHttpClient";

const http = new FetchHttpClient();

// Bairros ao redor (mapa aberto): buscar não grava nada; "adicionar" grava só os bairros que o dono marcou.
export const nearbyApi = {
  search: (bands: NearbyBand[]) => http.post<NearbyZonesView>("/api/delivery-zones/nearby", { bands }),
  add: (zones: AddNearbyZonesInput["zones"]) => http.post<AddNearbyZonesView>("/api/delivery-zones/bulk", { zones }),
};
