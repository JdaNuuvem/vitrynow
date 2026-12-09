import type { FastifyPluginAsync } from "fastify";
import { assignDelivererSchema, createDelivererSchema, updateDelivererSchema } from "@meucardapio/shared-types";
import { useDomainErrors } from "../../shared/errors";
import type { DeliverersService } from "./deliverers.service";

// Entregadores: cadastro, perfil e atribuição a pedidos de delivery — autenticado pelo painel. Valores: só o dono.
export function buildDelivererRoutes(service: DeliverersService): FastifyPluginAsync {
  return async (app) => {
    useDomainErrors(app);
    const auth = { preHandler: app.requirePanelAuth };
    const ownerOnly = { preHandler: [app.requirePanelAuth, app.requireOwner] };

    app.get("/api/deliverers", auth, async (request) => ({ deliverers: await service.list(request.user) }));

    app.get("/api/deliverers/:id", auth, async (request) => service.detail(request.user, (request.params as { id: string }).id));

    app.post("/api/deliverers", auth, async (request, reply) => {
      const parsed = createDelivererSchema.safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
      return reply.code(201).send({ deliverer: await service.create(request.user, parsed.data) });
    });

    app.post("/api/deliverers/:id", auth, async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = updateDelivererSchema.safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
      return { deliverer: await service.update(request.user, id, parsed.data) };
    });

    app.post("/api/deliverers/:id/delete", ownerOnly, async (request) => {
      await service.delete(request.user, (request.params as { id: string }).id);
      return { ok: true };
    });

    app.post("/api/orders/:id/deliverer", auth, async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = assignDelivererSchema.safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
      await service.assignToOrder(request.user, id, parsed.data.delivererId ?? null);
      return { ok: true };
    });
  };
}
