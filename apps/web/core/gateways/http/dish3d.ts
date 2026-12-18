import { FetchHttpClient } from "@/core/http/FetchHttpClient";
import type { CreditPurchase, CreditPurchaseStatus, Dish3dDetail, Dish3dList } from "@/core/domain/dish3d";

// PRATO 3D: chamadas do painel (só o dono).
const http = new FetchHttpClient();
const enc = encodeURIComponent;

export const dish3dApi = {
  list: () => http.get<Dish3dList>("/api/dish3d"),
  /** Fotos do prato + TAMANHO REAL (largura em cm): o modelo pronto já sai nessa medida. */
  generate(productId: string, photos: File[], widthCm: number) {
    const form = new FormData();
    form.append("widthCm", String(widthCm)); // antes das fotos: o servidor lê o campo antes dos arquivos
    for (const photo of photos) form.append("photos", photo);
    return http.post<Dish3dDetail>(`/api/products/${enc(productId)}/3d`, form);
  },
  publish: (productId: string) => http.post<Dish3dDetail>(`/api/products/${enc(productId)}/3d/publish`, {}),
  unpublish: (productId: string) => http.post<Dish3dDetail>(`/api/products/${enc(productId)}/3d/unpublish`, {}),
  /** TAMANHO REAL: largura do prato em cm (3 a 80, aceita meio cm) */
  setSize: (productId: string, widthCm: number) => http.post<Dish3dDetail>(`/api/products/${enc(productId)}/3d/size`, { widthCm }),
  remove: (productId: string) => http.post<Dish3dDetail>(`/api/products/${enc(productId)}/3d/remove`, {}),
  /** COMPRA DE CRÉDITOS: gera o Pix do pacote escolhido (a confirmação chega pelo webhook). */
  buyCredits: (credits: number) => http.post<{ purchase: CreditPurchase }>("/api/store/credits/purchase", { credits }),
  purchaseStatus: (id: string) => http.get<CreditPurchaseStatus>(`/api/store/credits/purchases/${enc(id)}`),
};
