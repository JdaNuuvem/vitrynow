import { storeMenuPath } from "@meucardapio/shared-types";

// URL pública do cardápio da loja — fonte única (SSOT). Usada na primeira mensagem do robô de
// WhatsApp (API-41) e em qualquer outro lugar que precise "apontar para a vitrine desta loja".
// Sempre pela origem da plataforma: o domínio próprio da loja ainda não resolve para a vitrine
// (sem site próprio no Caddy e sem host→slug no web), então `customDomain` não entra na URL.
export function storeMenuUrl(store: { slug: string }): string {
  const origin = (process.env.WEB_ORIGIN ?? "http://localhost:3000").replace(/\/+$/, "");
  return `${origin}${storeMenuPath(store.slug)}`;
}
