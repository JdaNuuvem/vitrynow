import { CANCEL_REQUEST_KITCHEN_LABELS, CANCEL_REQUEST_REJECT_TEXT_MAX, type OrderCancelRequestView } from "@meucardapio/shared-types";
import type { Order } from "@/core/domain/orders";
import { CANCEL_REASONS, type CancelDraft, type CancelReasonCode } from "./cancelReasons";

// P7 (auditoria de exceções, fase 2): pedido de cancelamento. Quem não pode cancelar PEDE com o mesmo motivo do cancelamento;
// a cozinha responde se já preparou; o dono ou o gerente (D1) cancela pelo fluxo normal ou recusa com motivo. Tudo puro aqui.

const kitchenLabel = (answer: string | null) => (answer ? ((CANCEL_REQUEST_KITCHEN_LABELS as Record<string, string>)[answer] ?? null) : null);

/** Faixa do cartão: o fato e, quando houver, a resposta da cozinha. */
export function cancelRequestCardText(request: OrderCancelRequestView): string {
  const kitchen = kitchenLabel(request.kitchenAnswer);
  return kitchen ? `Cancelamento pedido · Cozinha: ${kitchen}` : "Cancelamento pedido";
}

/** Motivo como a loja lê: o rótulo da lista e, em "Outro", a nota. */
export function cancelRequestReason(request: OrderCancelRequestView): string {
  const label = CANCEL_REASONS.find((reason) => reason.code === request.reasonCode)?.label ?? "Outro";
  return request.reasonText ? `${label} · ${request.reasonText}` : label;
}

export function cancelRequestKitchenText(request: OrderCancelRequestView): string {
  return kitchenLabel(request.kitchenAnswer) ?? "A cozinha ainda não respondeu.";
}

/** Quem decide abre a folha de cancelar JÁ preenchida com o motivo pedido e, se a cozinha disse que preparou, o desperdício (D6). */
export function draftFromCancelRequest(order: Pick<Order, "cancelRequest">): CancelDraft {
  const request = order.cancelRequest;
  if (!request) return { code: null, text: "" };
  const known = CANCEL_REASONS.some((reason) => reason.code === request.reasonCode);
  return {
    code: known ? (request.reasonCode as CancelReasonCode) : null,
    text: known && request.reasonCode === "OUTRO" ? (request.reasonText ?? "") : "",
    ...(request.kitchenAnswer === "PREPARADO" ? { stockWasted: true } : {}),
  };
}

export type RejectValidation = { ok: true } | { ok: false; hint: string };

/** Recusar exige o motivo (quem pediu precisa saber por quê), até o limite da API. */
export function validateReject(text: string): RejectValidation {
  const size = text.trim().length;
  if (size === 0) return { ok: false, hint: "Escreva o motivo da recusa para continuar" };
  if (size > CANCEL_REQUEST_REJECT_TEXT_MAX) return { ok: false, hint: `Use até ${CANCEL_REQUEST_REJECT_TEXT_MAX} caracteres` };
  return { ok: true };
}
