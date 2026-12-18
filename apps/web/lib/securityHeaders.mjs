// NG-07 / ST-09: cabeçalhos de segurança do web (CSP e afins). Módulo .mjs puro para o next.config.mjs
// importar e o vitest testar sem subir o Next.
//
// Limites honestos da política:
//  - `script-src 'unsafe-inline'`: o Next 14 injeta scripts inline de hidratação. A saída "certa" é CSP com
//    nonce por requisição (middleware), mas isso torna TODAS as páginas dinâmicas e quebra o SSR/ISR do
//    cardápio público (ADR-0013). Mesmo assim a política bloqueia script de qualquer origem externa, `eval`,
//    `<object>`, `<base>` falso, formulário para fora e embutir o painel em outro site (clickjacking).
//  - `img-src https:`: imagens de produto/logo são URLs livres do lojista até o upload próprio (B12).
//    Quando o B12 entrar, trocar por `'self' data:` + o domínio do armazenamento.

function origin(url) {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

function wsOrigin(httpOrigin) {
  return httpOrigin ? httpOrigin.replace(/^http/, "ws") : null;
}

// Captcha do pedido público (NG-08): o widget do Cloudflare Turnstile carrega script e iframe de UMA origem fixa.
// Só entra na política quando a loja tem a chave do site configurada no build (sem chave, nada muda).
export const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";

// Cartão de crédito pelo site (Mercado Pago, Card Payment Brick): o SDK vem de sdk.mercadopago.com, os campos do cartão são
// iframes do Mercado Pago e o formulário fala com a API deles (tokenização, parcelas, antifraude). Só domínios do próprio
// Mercado Pago / Mercado Livre (dono do SDK e dos estáticos em mlstatic). O número do cartão nunca passa pela nossa página.
export const MERCADO_PAGO_ORIGINS = {
  // Hosts EXPLÍCITOS (sem curinga, como o resto da política). Conferir no teste com credenciais TEST-...: host faltando aparece como
  // "Refused to ..." no console do navegador e o formulário não abre (docs/PARA-O-FRONTEND.md, "Cartão pelo site").
  script: ["https://sdk.mercadopago.com", "https://http2.mlstatic.com", "https://www.mercadolibre.com"],
  connect: ["https://api.mercadopago.com", "https://api.mercadolibre.com", "https://events.mercadopago.com", "https://http2.mlstatic.com", "https://www.mercadolibre.com"],
  frame: ["https://secure-fields.mercadopago.com", "https://api-static.mercadopago.com", "https://www.mercadopago.com", "https://www.mercadolibre.com"],
  style: ["https://http2.mlstatic.com"],
  font: ["https://http2.mlstatic.com"],
};

// `httpsOnly` (padrão: fora do dev): manda o navegador usar só https (upgrade-insecure-requests + HSTS). O modo rápido
// LOCAL (build de produção servido em http://127.0.0.1, VITRY_LOCAL_HTTP=1) desliga só isso; o resto da política fica igual.
// `mercadoPago`: libera o formulário de cartão do Mercado Pago (o next.config liga; sem a opção, a política fica só com o próprio site).
export function buildCsp({ apiUrl, dev = false, turnstile = false, mercadoPago = false, httpsOnly = !dev } = {}) {
  const api = origin(apiUrl);
  const captcha = turnstile ? [TURNSTILE_ORIGIN] : [];
  // `blob:`: o visualizador 3D (model-viewer/three) lê as texturas embutidas no .glb por fetch() de um blob: criado na
  // própria página; sem isso o prato aparece branco. blob: só aponta para dados da mesma página (não abre saída externa).
  const mp = mercadoPago ? MERCADO_PAGO_ORIGINS : { script: [], connect: [], frame: [], style: [], font: [] };
  const connect = ["'self'", "blob:", api, wsOrigin(api), ...captcha, ...mp.connect].filter(Boolean);
  const directives = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : []), ...captcha, ...mp.script],
    "style-src": ["'self'", "'unsafe-inline'", ...mp.style],
    "img-src": ["'self'", "data:", "blob:", "https:"],
    "font-src": ["'self'", "data:", ...mp.font],
    "connect-src": dev ? [...connect, "ws://localhost:*", "http://localhost:*"] : connect,
    // A1: no domínio PRÓPRIO da loja os vídeos (Reels) continuam vindo de <app>/media, que não é 'self' lá: a origem da API
    // (a mesma do app em produção) entra aqui. No site da plataforma nada muda (já era 'self').
    "media-src": ["'self'", api].filter(Boolean),
    ...(turnstile || mercadoPago ? { "frame-src": [...(turnstile ? [TURNSTILE_ORIGIN] : []), ...mp.frame] } : {}),
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
    ...(httpsOnly ? { "upgrade-insecure-requests": [] } : {}),
  };
  return Object.entries(directives)
    .map(([name, values]) => (values.length ? `${name} ${values.join(" ")}` : name))
    .join("; ");
}

export function securityHeaders({ apiUrl, dev = false, turnstile = false, mercadoPago = false, httpsOnly = !dev } = {}) {
  const headers = [
    { key: "Content-Security-Policy", value: buildCsp({ apiUrl, dev, turnstile, mercadoPago, httpsOnly }) },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    // geolocation=(self): só o próprio site pode pedir a localização (Bairros ao redor: "Minha localização atual"); terceiros, não.
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self), payment=(), usb=()" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ];
  // HSTS só em produção: em desenvolvimento (http://localhost) prenderia o navegador em https.
  if (httpsOnly) headers.push({ key: "Strict-Transport-Security", value: "max-age=15552000" });
  return headers;
}
