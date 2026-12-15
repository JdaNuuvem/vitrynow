import type { OrdersGateway } from "@/core/gateways/OrdersGateway";

// A10: o garçom só com a área Mesas aceita o pedido que chegou pelo QR da mesa ali mesmo, sem depender da tela de Pedidos.
// Usa a rota de sempre (POST /api/orders/:id/transition para CONFIRMADO); quem decide se a pessoa pode é a API.
export const canAcceptFromTable = (order: { status: string }) => order.status === "PENDENTE";

export async function acceptTableOrder(orders: Pick<OrdersGateway, "transition">, order: { id: string; code: string }): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const result = await orders.transition(order.id, "CONFIRMADO");
  return result.ok ? { ok: true, message: `Pedido ${order.code} aceito.` } : { ok: false, error: result.error };
}
