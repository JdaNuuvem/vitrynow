import type { AddNearbyZonesInput, AddNearbyZonesView, DeviceOrigin, NearbyBand, NearbyZonesView } from "@meucardapio/shared-types";
import { FetchHttpClient } from "@/core/http/FetchHttpClient";

const http = new FetchHttpClient();

// Bairros ao redor (mapa aberto): buscar não grava nada; "adicionar" grava só os bairros que o dono marcou.
export const nearbyApi = {
  search: (bands: NearbyBand[], origin?: DeviceOrigin) => http.post<NearbyZonesView>("/api/delivery-zones/nearby", origin ? { bands, origin } : { bands }),
  add: (zones: AddNearbyZonesInput["zones"]) => http.post<AddNearbyZonesView>("/api/delivery-zones/bulk", { zones }),
};
