import { describe, expect, it } from "vitest";
// @ts-expect-error módulo .mjs sem tipos (compartilhado com o next.config.mjs)
import { buildCsp, MERCADO_PAGO_ORIGINS, securityHeaders } from "./securityHeaders.mjs";

const API = "https://pedidos.exemplo.com.br";
const directive = (csp: string, name: string) => csp.split("; ").find((d) => d === name || d.startsWith(name + " ")) ?? "";

describe("CSP do web (NG-07)", () => {
  const csp: string = buildCsp({ apiUrl: API });

  it("só aceita script do próprio site: sem origem externa e sem eval em produção", () => {
    const script = directive(csp, "script-src");
    expect(script).toBe("script-src 'self' 'unsafe-inline'");
    expect(script).not.toContain("unsafe-eval");
    expect(script).not.toMatch(/https?:/);
  });

  it("fecha os vetores clássicos: object, base, form-action, clickjacking", () => {
    expect(directive(csp, "object-src")).toBe("object-src 'none'");
    expect(directive(csp, "base-uri")).toBe("base-uri 'self'");
    expect(directive(csp, "form-action")).toBe("form-action 'self'");
    expect(directive(csp, "frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(directive(csp, "default-src")).toBe("default-src 'self'");
  });

  it("connect-src: o site, blob: da própria página (texturas do 3D), a API e o WebSocket da API — e mais nada", () => {
    expect(directive(csp, "connect-src")).toBe("connect-src 'self' blob: https://pedidos.exemplo.com.br wss://pedidos.exemplo.com.br");
  });

  it("media-src: o site e a origem do app/API (A1: no domínio próprio os vídeos vêm de <app>/media) — e mais nada", () => {
    expect(directive(csp, "media-src")).toBe("media-src 'self' https://pedidos.exemplo.com.br");
    expect(directive(buildCsp({ apiUrl: "não é url" }), "media-src")).toBe("media-src 'self'");
  });

  it("imagens: https livre (URL do lojista), data: do QR do PIX; nada de http puro", () => {
    const img = directive(csp, "img-src");
    expect(img).toContain("data:");
    expect(img).toContain("https:");
    expect(img).not.toMatch(/(^|\s)http:/);
  });

  it("produção força upgrade para https; desenvolvimento libera eval e localhost", () => {
    expect(csp).toContain("upgrade-insecure-requests");
    const dev: string = buildCsp({ apiUrl: "http://localhost:3001", dev: true });
    expect(dev).not.toContain("upgrade-insecure-requests");
    expect(directive(dev, "script-src")).toContain("'unsafe-eval'");
    expect(directive(dev, "connect-src")).toContain("ws://localhost:3001");
  });

  it("URL da API inválida ou ausente não quebra a política: cai para o próprio site", () => {
    expect(directive(buildCsp({ apiUrl: "lixo" }), "connect-src")).toBe("connect-src 'self' blob:");
    expect(directive(buildCsp({}), "connect-src")).toBe("connect-src 'self' blob:");
  });

  it("nenhuma diretiva carrega curinga solto de script ou de conexão", () => {
    expect(directive(csp, "script-src")).not.toContain("*");
    expect(directive(csp, "connect-src")).not.toContain("*");
  });

  it("captcha Turnstile: sem chave nada muda; com chave, SÓ a origem da Cloudflare entra em script, iframe e conexão", () => {
    expect(directive(csp, "frame-src")).toBe("");
    expect(csp).not.toContain("challenges.cloudflare.com");
    const withCaptcha: string = buildCsp({ apiUrl: API, turnstile: true });
    expect(directive(withCaptcha, "script-src")).toBe("script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com");
    expect(directive(withCaptcha, "frame-src")).toBe("frame-src https://challenges.cloudflare.com");
    expect(directive(withCaptcha, "connect-src")).toBe("connect-src 'self' blob: https://pedidos.exemplo.com.br wss://pedidos.exemplo.com.br https://challenges.cloudflare.com");
    expect(directive(withCaptcha, "frame-ancestors")).toBe("frame-ancestors 'none'"); // o painel continua não embutível
  });

  it("cartão pelo site: com a opção, SÓ hosts explícitos do Mercado Pago entram (sem curinga); o resto da política não muda", () => {
    const withMp: string = buildCsp({ apiUrl: API, mercadoPago: true });
    expect(directive(withMp, "script-src")).toBe(`script-src 'self' 'unsafe-inline' ${MERCADO_PAGO_ORIGINS.script.join(" ")}`);
    expect(directive(withMp, "script-src")).toContain("https://sdk.mercadopago.com");
    expect(directive(withMp, "frame-src")).toContain("https://secure-fields.mercadopago.com");
    expect(directive(withMp, "connect-src")).toContain("https://api.mercadopago.com");
    for (const name of ["script-src", "connect-src", "frame-src", "style-src", "font-src"]) expect(directive(withMp, name)).not.toContain("*");
    for (const name of ["object-src", "base-uri", "form-action", "frame-ancestors", "default-src", "img-src", "media-src"]) {
      expect(directive(withMp, name)).toBe(directive(csp, name));
    }
    const both: string = buildCsp({ apiUrl: API, mercadoPago: true, turnstile: true });
    expect(directive(both, "frame-src")).toBe(`frame-src https://challenges.cloudflare.com ${MERCADO_PAGO_ORIGINS.frame.join(" ")}`);
  });
});

describe("cabeçalhos de segurança do web (NG-07)", () => {
  const names = (list: { key: string }[]) => list.map((h) => h.key);

  it("produção: CSP, nosniff, DENY, Referrer, Permissions, COOP e HSTS", () => {
    const h = securityHeaders({ apiUrl: API });
    expect(names(h)).toEqual([
      "Content-Security-Policy",
      "X-Content-Type-Options",
      "X-Frame-Options",
      "Referrer-Policy",
      "Permissions-Policy",
      "Cross-Origin-Opener-Policy",
      "Strict-Transport-Security",
    ]);
    expect(h.find((x: { key: string }) => x.key === "X-Frame-Options").value).toBe("DENY");
    expect(h.find((x: { key: string }) => x.key === "Permissions-Policy").value).toContain("camera=()");
    expect(h.find((x: { key: string }) => x.key === "Permissions-Policy").value).toContain("geolocation=(self)"); // só o próprio site (Bairros ao redor)
  });

  it("desenvolvimento não manda HSTS (não prende o localhost em https)", () => {
    expect(names(securityHeaders({ apiUrl: "http://localhost:3001", dev: true }))).not.toContain("Strict-Transport-Security");
  });

  it("modo rápido local (produção em http://127.0.0.1): sem https forçado, mas o resto da política de produção igual", () => {
    const local = securityHeaders({ apiUrl: "http://127.0.0.1:3001", httpsOnly: false });
    expect(names(local)).not.toContain("Strict-Transport-Security");
    const csp: string = local.find((x: { key: string }) => x.key === "Content-Security-Policy").value;
    expect(csp).not.toContain("upgrade-insecure-requests");
    expect(directive(csp, "script-src")).toBe("script-src 'self' 'unsafe-inline'"); // sem eval: continua a de produção
    expect(directive(csp, "connect-src")).toBe("connect-src 'self' blob: http://127.0.0.1:3001 ws://127.0.0.1:3001");
  });
});
