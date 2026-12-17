import { randomBytes } from "node:crypto";
import { resolveTxt as dnsResolveTxt } from "node:dns/promises";
import { prisma } from "@meucardapio/db";
import { customDomainSchema, errorMessages, type StoreDomainStatus, type StoreDomainView, storeMenuPath } from "@meucardapio/shared-types";
import type { FastifyPluginAsync } from "fastify";
import { logAudit } from "../../lib/audit";
import { isInternalConnection, isInternalService } from "../../lib/clientIp";
import { isPrismaError } from "../../lib/logging";
import { allowedOrigin, internalServiceSecrets } from "../../lib/securityConfig";
import { storeMenuUrl } from "../../lib/storeMenuUrl";
import { verifiedStoreSlugByHost } from "../../lib/storeOrigins";

// Domínios e subdomínios da loja: o dono cadastra um host SEU (validado como nome de host puro em shared-types),
// a API gera o valor de um registro TXT (`vitrynow-verify-<48 hex>`); o dono cola no DNS dele o registro
// `_vitrynow.<host>` com esse valor. Cadastrou o host e "Verificar" chama resolveTxt: achou o token ⇒ VERIFIED
// (o Caddy emite o certificado sob demanda e o web serve o cardápio da loja na raiz do host). O subdomínio PADRÃO da plataforma
// (<slug>.PLATFORM_SUBDOMAIN_BASE) não é linha no banco: é derivado do slug a cada resposta.
// Sem `PLATFORM_SUBDOMAIN_BASE` no servidor, `platform` vem null. `menuUrl` é sempre o endereço de verdade do cardápio
// (app.<domínio>/<loja>), para a tela mostrar mesmo sem subdomínio.
const VERIFY_PREFIX = "vitrynow-verify-";
const VERIFY_LABEL = "_vitrynow";

type ResolveTxt = (name: string) => Promise<string[][]>;
let resolveTxtImpl: ResolveTxt = dnsResolveTxt;
/** Injeção só para teste (resolveTxt real faria rede fora da máquina do CI). */
export function setStoreDomainsDnsForTests(fn: ResolveTxt | null): void {
  resolveTxtImpl = fn ?? dnsResolveTxt;
}

function platformBase(): string | null {
  const base = (process.env.PLATFORM_SUBDOMAIN_BASE ?? "").trim().toLowerCase().replace(/\.$/, "");
  if (!base || base.includes("/") || base.includes(" ")) return null;
  return base;
}

function inPlatformZone(host: string, base: string | null): boolean {
  return base !== null && (host === base || host.endsWith(`.${base}`));
}

/**
 * Para onde o dono aponta o domínio (registro CNAME): o host do app (WEB_ORIGIN), o mesmo que o Caddy serve. O site
 * `:443` do Caddy atende qualquer host que chegue a ele (certificado sob demanda, só para VERIFIED), então apontar o
 * CNAME para cá basta. Null se WEB_ORIGIN não for uma URL.
 */
function dnsTarget(): string | null {
  try {
    return new URL(allowedOrigin()).hostname || null;
  } catch {
    return null;
  }
}

/**
 * Quem pode perguntar "host → loja" (GET /api/internal/store-host): o web, pela rede interna e com o segredo de serviço
 * (SEC-24). Sem segredo configurado (dev, ou `API_INTERNAL_SECRET=none`), basta a conexão vir da rede interna, como o
 * ask de TLS. A internet nunca chega: o Caddy responde 404 a /api/internal/* em todos os sites.
 */
function isInternalCaller(request: Parameters<typeof isInternalService>[0]): boolean {
  if (isInternalService(request)) return true;
  return internalServiceSecrets().length === 0 && isInternalConnection(request);
}

function isUniqueViolation(error: unknown): boolean {
  return isPrismaError(error) && (error as { code?: unknown }).code === "P2002";
}

function view(row: { id: string; host: string; status: string; token: string; verifiedAt: Date | null }): StoreDomainView {
  return {
    id: row.id,
    host: row.host,
    status: row.status as StoreDomainStatus,
    verifyName: `${VERIFY_LABEL}.${row.host}`,
    verifyValue: row.token,
    verifiedAt: row.verifiedAt ? row.verifiedAt.toISOString() : null,
  };
}

async function dnsTextValues(name: string): Promise<string[]> {
  try {
    const sets = await resolveTxtImpl(name);
    return sets.flat();
  } catch {
    // sem registro (NXDOMAIN/ENOTFOUND/SERVFAIL) ou DNS fora do ar: continua PENDING, nunca 5xx por causa do DNS do cliente
    return [];
  }
}

const storeDomainRoutes: FastifyPluginAsync = async (app) => {
  app.get("/api/store/domains", { preHandler: app.requirePanelAuth }, async (request, reply) => {
    const { storeId } = request.user;
    const store = await prisma.store.findUnique({ where: { id: storeId }, select: { slug: true } });
    if (!store) return reply.code(404).send({ error: "Loja não encontrada." });
    const rows = await prisma.storeDomain.findMany({ where: { storeId }, orderBy: { createdAt: "asc" } });
    const base = platformBase();
    return {
      domains: rows.map(view),
      menuUrl: storeMenuUrl(store),
      dnsTarget: dnsTarget(),
      platform: base ? { host: `${store.slug}.${base}`, url: `https://${store.slug}.${base}${storeMenuPath(store.slug)}` } : null,
    };
  });

  app.post("/api/store/domains", { preHandler: [app.requirePanelAuth, app.requireOwner], config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request, reply) => {
    const { storeId, userId } = request.user;
    const parsed = customDomainSchema.safeParse((request.body as { host?: unknown } | null)?.host ?? "");
    if (!parsed.success) return reply.code(400).send({ error: errorMessages.CUSTOM_DOMAIN_INVALID.message, code: "CUSTOM_DOMAIN_INVALID" });
    const host = parsed.data;
    if (inPlatformZone(host, platformBase())) {
      // sem isso o cliente reivindicaria um subdomínio NOSSO (minhaloja.vitrynow.com.br) e o roteamento por host entraria em conflito com o padrão
      return reply.code(400).send({ error: "Esse domínio fica dentro da zona da plataforma. Use um domínio seu, ex. cardapio.sualoja.com.br.", code: "CUSTOM_DOMAIN_PLATFORM_ZONE" });
    }
    // host é ÚNICO no banco (mesma convenção SEC-14 de customDomain): a consulta é UX (mensagem certa), quem decide a disputa é o índice (P2002).
    const existing = await prisma.storeDomain.findUnique({ where: { host } });
    if (existing) {
      if (existing.storeId === storeId) return { domain: view(existing), created: false }; // reenviar o mesmo host não cria nem troca token
      return reply.code(409).send({ error: "Este domínio já está ligado a outra loja.", code: "CUSTOM_DOMAIN_TAKEN" });
    }
    const created = await prisma.storeDomain
      .create({ data: { storeId, host, status: "PENDING", token: `${VERIFY_PREFIX}${randomBytes(24).toString("hex")}` } })
      .catch((error: unknown) => (isUniqueViolation(error) ? "taken" : Promise.reject(error)));
    if (created === "taken") return reply.code(409).send({ error: "Este domínio já está ligado a outra loja.", code: "CUSTOM_DOMAIN_TAKEN" });
    logAudit({ storeId, userId, action: "store.domain_add", targetType: "StoreDomain", targetId: created.id, metadata: { host } });
    return reply.code(201).send({ domain: view(created), created: true });
  });

  app.post("/api/store/domains/:id/verify", { preHandler: [app.requirePanelAuth, app.requireOwner], config: { rateLimit: { max: 15, timeWindow: "1 minute" } } }, async (request, reply) => {
    const { storeId, userId } = request.user;
    const { id } = request.params as { id: string };
    const row = await prisma.storeDomain.findFirst({ where: { id, storeId } });
    if (!row) return reply.code(404).send({ error: "Domínio não encontrado." });
    if (row.status === "VERIFIED") return { domain: view(row), verified: true };
    const values = await dnsTextValues(`${VERIFY_LABEL}.${row.host}`);
    if (!values.includes(row.token)) return { domain: view(row), verified: false }; // TXT ainda não no lugar (ou outro valor)
    const updated = await prisma.storeDomain.update({ where: { id: row.id }, data: { status: "VERIFIED", verifiedAt: new Date() } });
    logAudit({ storeId, userId, action: "store.domain_verify", targetType: "StoreDomain", targetId: row.id, metadata: { host: row.host } });
    return { domain: view(updated), verified: true };
  });

  app.delete("/api/store/domains/:id", { preHandler: [app.requirePanelAuth, app.requireOwner] }, async (request, reply) => {
    const { storeId, userId } = request.user;
    const { id } = request.params as { id: string };
    const result = await prisma.storeDomain.deleteMany({ where: { id, storeId } });
    if (result.count === 0) return reply.code(404).send({ error: "Domínio não encontrado." });
    logAudit({ storeId, userId, action: "store.domain_remove", targetType: "StoreDomain", targetId: id, metadata: {} });
    return { deleted: true };
  });

  // Ask de TLS on-demand do Caddy (`on_demand_tls { permission http ... }` no Caddyfile): ao receber SNI de um host
  // sem certificado em cache, o Caddy 2.11 faz GET nesta rota acrescentando `?domain=<host>` sozinho (não envia cabeçalho
  // para o endpoint). 2xx = emitir/carregar o certificado (ACME HTTP-01 na porta 80); qualquer outro status = negar o
  // handshake. A fonte da verdade é o banco, não a configuração: subdomínio da zona da plataforma sempre liberado (a loja
  // é identificada por path/slug); domínio próprio só se VERIFIED em StoreDomain — remover o domínio para de emitir logo.
  app.get("/api/internal/tls-ask", async (request, reply) => {
    if (!isInternalConnection(request)) return reply.code(404).send({}); // api:3000 não é publicada fora: sem rede interna não é o Caddy
    const query = request.query as { domain?: unknown };
    const parsed = customDomainSchema.safeParse(typeof query.domain === "string" ? query.domain : "");
    if (!parsed.success) return reply.code(404).send({}); // parâmetro ausente ou fora do formato de host: sem nome válido, sem certificado
    const host = parsed.data;
    if (inPlatformZone(host, platformBase())) return { allowed: true };
    const row = await prisma.storeDomain.findUnique({ where: { host }, select: { status: true } });
    if (row?.status === "VERIFIED") return { allowed: true };
    request.log.info({ domain: host }, "on-demand TLS: emissão de certificado recusada");
    return reply.code(404).send({});
  });

  // A1: host → loja, para o web servir o cardápio na RAIZ do domínio próprio (middleware do Next). Só domínio VERIFIED
  // responde com o slug; PENDING, removido, desconhecido ou fora do formato de host ⇒ 404 (mesma resposta para tudo: não dá
  // para enumerar). Só o web chama (isInternalCaller); o Caddy barra /api/internal/* vindo da internet.
  app.get("/api/internal/store-host", async (request, reply) => {
    if (!isInternalCaller(request)) return reply.code(404).send({});
    const query = request.query as { host?: unknown };
    const parsed = customDomainSchema.safeParse(typeof query.host === "string" ? query.host : "");
    if (!parsed.success) return reply.code(404).send({});
    const slug = await verifiedStoreSlugByHost(parsed.data);
    if (!slug) return reply.code(404).send({});
    return { slug };
  });
};

export default storeDomainRoutes;
