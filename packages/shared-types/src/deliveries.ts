import { z } from "zod";
import { textField } from "./text";

// GESTÃO DE ENTREGAS. Estados da entrega derivados do pedido DELIVERY (não há uma segunda máquina de estados):
// AGUARDANDO_ENTREGADOR (pronto para sair, sem entregador) · AGUARDANDO_RETIRADA (com entregador, ainda na loja) · EM_ROTA (saiu)
// · ENTREGUE (concluído) · CANCELADA · e o sinal COM_PROBLEMA (ocorrência aberta), que vale junto com qualquer um dos anteriores.
export const DELIVERY_STATES = ["AGUARDANDO_ENTREGADOR", "AGUARDANDO_RETIRADA", "EM_ROTA", "ENTREGUE", "CANCELADA"] as const;
export type DeliveryState = (typeof DELIVERY_STATES)[number];
// Pedido esperando entregador há mais que isto (desde que ficou pronto, ou desde a criação) vira alerta.
export const DELIVERY_WAITING_ALERT_MINUTES = 15;

export const deliveryIssueSchema = z.object({ issue: textField({ max: 200, min: 3 }) }).strict();
export const deliveryRulesSchema = z.object({
  deliveryMaxPerDeliverer: z.number().int().min(1).max(20).optional(),
  deliveryLateMinutes: z.number().int().min(5).max(240).optional(),
}).strict().refine((v) => Object.keys(v).length > 0, "nada para alterar");

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const DELIVERER_PAYOUT_METHODS = ["DINHEIRO_CAIXA", "DINHEIRO", "PIX", "OUTRO"] as const;
// Fechamento: período (dias no fuso da loja), entregas a pagar (ids conferidos na prévia) e ajustes.
export const payoutPreviewQuerySchema = z.object({ from: day, to: day });
export const createPayoutSchema = z.object({
  from: day,
  to: day,
  orderIds: z.array(z.string().min(1).max(50)).max(2000),
  days: z.array(day).max(400),
  bonusCents: z.number().int().nonnegative().max(10_000_000).default(0),
  discountCents: z.number().int().nonnegative().max(10_000_000).default(0),
  method: z.enum(DELIVERER_PAYOUT_METHODS),
  note: textField({ max: 200, min: 1 }).optional(),
}).strict();
export type CreatePayoutInput = z.infer<typeof createPayoutSchema>;
