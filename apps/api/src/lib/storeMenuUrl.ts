import { storeMenuPath } from "@meucardapio/shared-types";

// URL pública do cardápio da loja — fonte única (SSOT). Usada na primeira mensagem do robô de
// WhatsApp (API-41) e em qualquer outro lugar que precise "apontar para a vitrine desta loja".
// Sempre pela origem da plataforma. O domínio próprio VERIFICADO já abre o cardápio na raiz (A1: Caddy com certificado
// sob demanda + middleware do web), mas "verificado" só prova o TXT: não prova que o CNAME aponta para cá. Por isso o
// link que a plataforma manda continua sendo o da plataforma, que sempre funciona.
export function storeMenuUrl(store: { slug: string }): string {
  const origin = (process.env.WEB_ORIGIN ?? "http://localhost:3000").replace(/\/+$/, "");
  return `${origin}${storeMenuPath(store.slug)}`;
}
