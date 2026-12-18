import { securityHeaders } from "./lib/securityHeaders.mjs";

// Cardápio na raiz: /<slug> (o slug segue a regra do cadastro: [a-z0-9-]) e o endereço antigo /loja/<slug>. Ver redirects/rewrites.
export const STORE_ROOT_SOURCE = "/:slug([a-z0-9-]+)";
export const STORE_LEGACY_SOURCE = "/loja/:slug([a-z0-9-]+)";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Bundle mínimo (só o necessário pra rodar, sem a árvore de node_modules do monorepo) —
  // o Dockerfile copia só .next/standalone em vez do workspace inteiro. Só liga dentro do
  // build Docker (NEXT_OUTPUT_STANDALONE=1): a etapa de "trace" do standalone cria symlinks,
  // e isso quebra `next build` local no Windows sem Modo de Desenvolvedor/Administrador.
  output: process.env.NEXT_OUTPUT_STANDALONE ? "standalone" : undefined,
  poweredByHeader: false,
  // SSOT D3/D4: status e papéis vêm de @meucardapio/shared-types/constants (pacote do monorepo, em TypeScript no dev).
  transpilePackages: ["@meucardapio/shared-types"],
  async headers() {
    const dev = process.env.NODE_ENV !== "production";
    // VITRY_LOCAL_HTTP=1 só no modo rápido local (Abrir-VitryNow rapido): build de produção em http://127.0.0.1, sem https.
    const httpsOnly = !dev && process.env.VITRY_LOCAL_HTTP !== "1";
    const common = securityHeaders({ apiUrl: process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001", dev, httpsOnly, turnstile: Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim()), mercadoPago: true });
    const privateLink = common.map((header) =>
      header.key === "Referrer-Policy" ? { ...header, value: "no-referrer" } : header,
    );
    return [
      { source: "/reset-senha", headers: privateLink },
      { source: "/loja/:slug/m/:token", headers: privateLink },
      { source: "/((?!reset-senha$|loja/[^/]+/m/[^/]+$).*)", headers: common },
    ];
  },
  // Cardápio na RAIZ do site (app.vitryfood.com.br/<slug>; storeMenuPath em @meucardapio/shared-types). O endereço antigo
  // /loja/<slug> redireciona para o novo (links e QR antigos continuam valendo); pedido, mesa e links (/loja/<slug>/...) não
  // mudam. A reescrita só vale quando nenhuma rota real do web atende o caminho (rewrites "afterFiles"), e os nomes das rotas
  // de topo estão em RESERVED_SLUGS (guarda: core/routing/storeRoutes.test.ts).
  async redirects() {
    return [{ source: STORE_LEGACY_SOURCE, destination: "/:slug", permanent: true }];
  },
  async rewrites() {
    return [{ source: STORE_ROOT_SOURCE, destination: "/loja/:slug" }];
  },
};

export default nextConfig;

