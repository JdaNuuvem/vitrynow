// Chamadas do SERVIDOR do web à API pela rede interna (SSR do cardápio e middleware do domínio próprio). Sem `server-only`
// de propósito: o middleware do Next roda no runtime edge e importa daqui. Nada aqui vai para o navegador (só é importado
// por lib/serverMenu.ts, lib/storeHost.ts e middleware.ts, todos de servidor).

// SEC-24: a chamada servidor-a-servidor se identifica à API com um segredo de serviço (variável de ambiente, nunca no
// código nem no navegador). Sem a variável não manda nada e a API usa o IP da conexão. O IP do visitante NÃO é
// repassado de propósito: ler `headers()` aqui tornaria a página dinâmica; a resposta guardada é a mesma para todos
// os visitantes e a API só é chamada na revalidação (≈ 1 chamada a cada 30 s por loja).
export const INTERNAL_SECRET_HEADER = "x-internal-service-secret";

export function internalApiUrl(): string {
  return (process.env.API_INTERNAL_URL ?? "http://localhost:3001").replace(/\/+$/, "");
}

// ST-41: o segredo só acompanha chamadas para um host INTERNO (loopback, rede privada, nome de serviço sem ponto,
// *.internal/*.local). Se a variável apontar para um endereço público, o cardápio ainda carrega, mas sem o segredo.
export function isInternalHost(baseUrl: string): boolean {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host === "::1") return true;
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  if (host.includes(":")) return /^(fc|fd|fe80)/.test(host); // IPv6 privado/link-local
  return !host.includes(".") || host.endsWith(".internal") || host.endsWith(".local") || host.endsWith(".lan");
}

export function internalHeaders(baseUrl: string): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const secret = process.env.API_INTERNAL_SECRET;
  if (secret && isInternalHost(baseUrl)) headers[INTERNAL_SECRET_HEADER] = secret;
  return headers;
}
