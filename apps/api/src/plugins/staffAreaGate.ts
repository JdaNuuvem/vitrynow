import fp from "fastify-plugin";
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { mayPauseStore, panelRoleSchema } from "@meucardapio/shared-types";
import { STAFF_ROUTE_AREAS, STORE_PAUSE_ROUTES, staffAreaKey, staffMayUse, type AreaRule } from "../lib/staffAreas";

// EQUIPE-FUNCOES: portão das ÁREAS do funcionário, igual ao portão da assinatura (onRoute, sem `if` espalhado). Toda rota com
// requirePanelAuth e SEM requireOwner ganha, logo depois da autenticação, a checagem da área da tabela lib/staffAreas.ts.
// O dono passa direto. O funcionário sem a área recebe 403 STAFF_AREA_FORBIDDEN.

export type StaffRouteRecord = { method: string; url: string; rule: AreaRule | undefined };

declare module "fastify" {
  interface FastifyInstance {
    /** Rotas que o funcionário alcança e a área que cada uma exige (usado pelo teste de contrato). */
    staffRouteRegistry: StaffRouteRecord[];
  }
}

const asArray = <T>(value: T | T[] | undefined): T[] => (value === undefined ? [] : Array.isArray(value) ? value : [value]);

function areaGate(rule: AreaRule | undefined, pausesStore: boolean) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    if (request.user.role === panelRoleSchema.enum.OWNER) return;
    // BUG-060: o garçom não pausa, fecha nem reabre a loja, mesmo com a área Pedidos.
    if (pausesStore && !mayPauseStore(request.user.staffFunction)) {
      return reply.code(403).send({ error: "O garçom não pode pausar nem reabrir a loja. Peça ao dono ou ao gerente.", code: "STORE_PAUSE_FORBIDDEN" });
    }
    if (staffMayUse(rule, request.user.areas ?? [])) return;
    return reply.code(403).send({ error: "Seu acesso não inclui esta parte do painel. Peça ao dono da loja.", code: "STAFF_AREA_FORBIDDEN" });
  };
}

const staffAreaGate: FastifyPluginAsync = async (app) => {
  const registry: StaffRouteRecord[] = [];
  app.decorate("staffRouteRegistry", registry);

  app.addHook("onRoute", (route) => {
    const hooks = asArray(route.preHandler as unknown as ((...args: never[]) => unknown) | Array<(...args: never[]) => unknown>);
    const panelAt = hooks.indexOf(app.requirePanelAuth as never);
    if (panelAt < 0 || hooks.includes(app.requireOwner as never)) return;
    const methods = asArray(route.method as string | string[]).filter((method) => method.toUpperCase() !== "HEAD");
    // HEAD é cópia do GET: mesma regra.
    const rule = methods.map((method) => STAFF_ROUTE_AREAS[staffAreaKey(method, route.url)]).find((value) => value !== undefined)
      ?? STAFF_ROUTE_AREAS[staffAreaKey("GET", route.url)];
    for (const method of methods) registry.push({ method: method.toUpperCase(), url: route.url, rule: STAFF_ROUTE_AREAS[staffAreaKey(method, route.url)] });
    // Depois do portão da assinatura (registrado antes, também logo após a autenticação): loja suspensa responde
    // "suspensa" antes de "fora do seu acesso".
    const at = Math.min(panelAt + 2, hooks.length);
    route.preHandler = [...hooks.slice(0, at), areaGate(rule, methods.some((method) => STORE_PAUSE_ROUTES.has(staffAreaKey(method, route.url)))) as never, ...hooks.slice(at)] as never;
  });
};

export default fp(staffAreaGate, { name: "staff-area-gate" });
