import type { StoreSettings, StoreSettingsInput } from "@/core/domain/store";
import { digitsToCents, maskMoneyInput } from "@/shared/format/money";
import { phoneDigits, withBrazilCountryCode } from "@/shared/format/phone";

// Campos como o formulário os edita: tudo texto (valores em R$ ficam mascarados, ex. "20,00").
export type ContaForm = {
  name: string;
  address: string;
  whatsapp: string;
  instagramUrl: string;
  facebookUrl: string;
  tiktokUrl: string;
  websiteUrl: string;
  openingHours: string;
  minOrder: string;
  deliveryFee: string;
  deliveryEnabled: boolean;
  pickupEnabled: boolean;
  hideSoldOutProducts?: boolean;
};

export function toForm(store: StoreSettings): ContaForm {
  return {
    name: store.name,
    address: store.address ?? "",
    whatsapp: store.whatsapp ?? "",
    instagramUrl: store.instagramUrl ?? "",
    facebookUrl: store.facebookUrl ?? "",
    tiktokUrl: store.tiktokUrl ?? "",
    websiteUrl: store.websiteUrl ?? "",
    openingHours: store.openingHours ?? "",
    minOrder: store.minOrderCents != null ? maskMoneyInput(String(store.minOrderCents)) : "",
    deliveryFee: store.deliveryFeeCents > 0 ? maskMoneyInput(String(store.deliveryFeeCents)) : "",
    deliveryEnabled: store.deliveryEnabled,
    pickupEnabled: store.pickupEnabled,
    hideSoldOutProducts: store.hideSoldOutProducts,
  };
}

// Pedido mínimo vazio = não mexe (a API não permite limpar); taxa de entrega vazia = sem taxa (0).
// WhatsApp: o dono digita com DDD, como fala ("(21) 99999-9999"); o 55 do Brasil entra sozinho (SSOT D9).
export function toPayload({ minOrder, deliveryFee, whatsapp, instagramUrl, facebookUrl, tiktokUrl, websiteUrl, ...rest }: ContaForm): StoreSettingsInput {
  return {
    ...rest,
    whatsapp: withBrazilCountryCode(phoneDigits(whatsapp)),
    instagramUrl: socialUrl(instagramUrl, "instagram"),
    facebookUrl: socialUrl(facebookUrl, "facebook"),
    tiktokUrl: socialUrl(tiktokUrl, "tiktok"),
    websiteUrl: socialUrl(websiteUrl, "site"),
    minOrderCents: minOrder.trim() ? digitsToCents(minOrder) : undefined,
    deliveryFeeCents: deliveryFee.trim() ? digitsToCents(deliveryFee) : 0,
  };
}

type SocialNetwork = "instagram" | "facebook" | "tiktok" | "site";
const PROFILE_URL: Record<Exclude<SocialNetwork, "site">, (handle: string) => string> = {
  instagram: (handle) => `https://instagram.com/${handle}`,
  facebook: (handle) => `https://facebook.com/${handle}`,
  tiktok: (handle) => `https://www.tiktok.com/@${handle}`,
};

/**
 * FACIL: o dono escreve a rede social do jeito que conhece ("@sualoja", "instagram.com/sualoja", "www.sualoja.com.br")
 * e aqui vira o endereço completo com https que a API exige. O que não der para entender vai como está (a API explica).
 */
export function socialUrl(raw: string, network: SocialNetwork): string {
  const value = raw.trim();
  if (!value) return "";
  if (/^https:\/\//i.test(value)) return value;
  if (/^http:\/\//i.test(value)) return `https://${value.slice(7)}`;
  if (/\s/.test(value)) return value;
  if (network !== "site") {
    const handle = value.replace(/^@/, "");
    if (/^[\w.]+$/.test(handle) && (value.startsWith("@") || !handle.includes("."))) return PROFILE_URL[network](handle);
  }
  return value.includes(".") ? `https://${value}` : value;
}

