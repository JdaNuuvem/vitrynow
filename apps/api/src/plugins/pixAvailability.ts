import fp from "fastify-plugin";
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { storePixState } from "../lib/storePix";
import { storeCardState } from "../modules/payments/cardPayment";

// PIX por loja no cardápio público (ADR-0001 §3.5, decisão D1; condição de G3): sem conta do Mercado Pago CONECTADA e sem
// chave Pix cadastrada (assistente "Começar", lib/storePix) a opção PIX não existe. O servidor decide — não depende de a interface esconder o botão:
//  - POST /stores/:slug/orders com paymentMethod=PIX ⇒ 409 PIX_UNAVAILABLE ANTES da rota do pedido;
//  - GET /stores/:slug/menu ganha `store.payment.pixAvailable` e `pixMode` (GATEWAY = Mercado Pago; KEY = chave da loja).
// Feito no onRoute (como o portão da assinatura) para não editar as rotas do cardápio.

const UNAVAILABLE_MESSAGE = "O PIX não está disponível nesta loja no momento.";

// UMA consulta: existência da loja + conta CONNECTED ou chave Pix cadastrada (nulo = a loja não existe).
async function pixStateOf(slug: string | undefined): Promise<{ pixAvailable: boolean; pixMode: "GATEWAY" | "KEY" | null } | null> {
  if (!slug) return null;
  const state = await storePixState({ slug });
  return state ? { pixAvailable: state.mode !== null, pixMode: state.mode } : null;
}

const pixOrderGate = async (request: FastifyRequest, reply: FastifyReply) => {
  const body = request.body as { paymentMethod?: unknown } | null | undefined;
  if (body?.paymentMethod !== "PIX") return undefined;
  const state = await pixStateOf((request.params as { slug?: string }).slug);
  if (!state) return undefined; // a rota responde 404
  if (!state.pixAvailable) {
    return reply.code(409).send({ error: UNAVAILABLE_MESSAGE, code: "PIX_UNAVAILABLE" });
  }
  return undefined;
};

const menuSerializer = async (request: FastifyRequest, _reply: FastifyReply, payload: unknown) => {
  if (!payload || typeof payload !== "object") return payload;
  const body = payload as { store?: Record<string, unknown> };
  if (!body.store) return payload;
  const slug = (request.params as { slug?: string }).slug;
  const state = await pixStateOf(slug);
  // Cartão de crédito pago pelo site (Mercado Pago da loja com chave pública). A chave em si só vai na resposta do pedido.
  const card = state && slug ? await storeCardState({ slug }) : null;
  return { ...body, store: { ...body.store, payment: { pixAvailable: state?.pixAvailable ?? false, pixMode: state?.pixMode ?? null, cardAvailable: card !== null } } };
};

const asArray = <T>(value: T | T[] | undefined): T[] => (value === undefined ? [] : Array.isArray(value) ? value : [value]);

const pixAvailabilityPlugin: FastifyPluginAsync = async (app) => {
  app.addHook("onRoute", (route) => {
    const methods = asArray(route.method as string | string[]).map((m) => m.toUpperCase());
    if (methods.includes("POST") && route.url === "/stores/:slug/orders") {
      route.preHandler = [...asArray(route.preHandler as never), pixOrderGate] as never;
    }
    if (methods.includes("GET") && route.url === "/stores/:slug/menu") {
      route.preSerialization = [...asArray(route.preSerialization as never), menuSerializer] as never;
    }
  });
};

export default fp(pixAvailabilityPlugin, { name: "pix-availability" });
