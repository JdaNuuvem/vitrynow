import type { StaffArea } from "@meucardapio/shared-types";

// EQUIPE-FUNCOES: que ÁREA cada rota do painel exige de um FUNCIONÁRIO (STAFF). Fonte única, aplicada a toda rota por
// plugins/staffAreaGate. Valor = lista de áreas, e basta ter UMA (ex.: o garçom lança pedido na mesa pela rota de pedidos).
// "common" = qualquer funcionário (sessão, avisos, leituras que várias telas usam). Rotas só do dono (requireOwner) nem passam
// por aqui. Rota nova de funcionário fora da tabela reprova no teste staff-areas (classificar é obrigatório).

export type AreaRule = readonly StaffArea[] | "common";

const P = ["PEDIDOS"] as const;
const PM = ["PEDIDOS", "MESAS"] as const;
const PE = ["PEDIDOS", "ENTREGAS"] as const;
const M = ["MESAS"] as const;
const C = ["CARDAPIO"] as const;
const CX = ["CAIXA"] as const;
const E = ["ESTOQUE"] as const;
const ENT = ["ENTREGAS"] as const;
const R = ["RELATORIOS"] as const;

export const STAFF_ROUTE_AREAS: Record<string, AreaRule> = {
  // Sessão, conta e avisos: todo funcionário.
  "GET /auth/me": "common",
  "POST /auth/change-password": "common",
  "POST /auth/logout-all": "common",
  "POST /api/auth/verify-email/resend": "common",
  "GET /api/account/2fa": "common",
  "POST /api/account/2fa/app/confirm": "common",
  "POST /api/account/2fa/app/start": "common",
  "POST /api/account/2fa/disable": "common",
  "POST /api/account/2fa/email/confirm": "common",
  "POST /api/account/2fa/email/start": "common",
  "POST /api/account/2fa/recovery-codes": "common",
  "POST /api/mfa/challenge": "common",
  "POST /api/mfa/verify": "common",
  "GET /api/notices": "common",
  "POST /api/notices/:id/read": "common",
  "GET /api/device-alerts": "common",
  "GET /api/onboarding": "common",
  "GET /api/setup-check": "common",
  "GET /api/plans": "common",
  "GET /api/store/plan": "common",
  "GET /api/store/subscription": "common",
  "GET /api/store/subscription/payments/:id": "common",
  "POST /api/store/feature-interest": "common",
  "POST /api/feedback": "common",
  "GET /ws/panel": "common",
  "GET /api/cep/:cep": "common",
  // Leituras de configuração usadas por várias telas (nome da loja, horários, limites): sem dado sensível.
  "GET /api/store/settings": "common",
  "GET /api/store/hours": "common",
  "GET /api/store/manual-discount-limit": "common",
  "GET /api/store/domains": "common",
  "GET /api/store/ifood": "common",
  "GET /api/store/whatsapp/bot": "common",
  // Cardápio: leitura serve a quem lança pedido (pedidos, mesas) e a quem cuida do estoque; escrita só CARDAPIO.
  "GET /api/catalog/categories": "common",
  "GET /api/catalog/option-groups": "common",
  "GET /api/catalog/option-groups/:id/products": "common",
  "GET /api/catalog/products/:id/option-groups": "common",
  "GET /api/catalog/import/:batchId": C,
  "GET /api/catalog/import/guide": C,
  "GET /api/catalog/import/template": C,
  "POST /api/catalog/categories": C,
  "POST /api/catalog/categories/:id": C,
  "POST /api/catalog/categories/:id/delete": C,
  "POST /api/catalog/categories/:id/move-products": C,
  "POST /api/catalog/categories/reorder": C,
  "POST /api/catalog/import/:batchId/confirm": C,
  "POST /api/catalog/import/:batchId/discard": C,
  "POST /api/catalog/import/preview": C,
  "POST /api/catalog/option-groups": C,
  "POST /api/catalog/option-groups/:id": C,
  "POST /api/catalog/option-groups/:id/delete": C,
  "POST /api/catalog/option-groups/:id/products": C,
  "POST /api/catalog/products": C,
  "POST /api/catalog/products/:id": C,
  "POST /api/catalog/products/:id/delete": C,
  "POST /api/catalog/products/:id/option-groups": C,
  "POST /api/catalog/products/:id/sold-out": ["CARDAPIO", "PEDIDOS", "ESTOQUE"], // esgotar na hora do movimento
  "POST /api/catalog/products/reorder": C,
  "GET /api/coupons": C,
  "POST /api/coupons": C,
  "POST /api/coupons/:id": C,
  "POST /api/coupons/:id/delete": C,
  "GET /api/reels": C,
  "GET /api/reels/stats": C, // métricas dos vídeos (visualizações, assistidos até o fim, adicionados)
  "GET /api/reels/:id": C,
  "POST /api/reels": C,
  "POST /api/media/images": C,
  // Pedidos.
  "GET /api/orders": PM,
  "GET /api/orders/:id": PM,
  "GET /api/orders/kitchen": PM, // modo cozinha: quem prepara (inclusive o garçom que ajuda na cozinha)
  "GET /api/orders/ready-to-serve": PM, // aviso ao garçom: prato pronto para levar à mesa
  "GET /api/orders/waiter": M, // Modo garçom: pratos prontos + chamados das mesas ("Atendido" já é da área Mesas)
  "POST /api/orders": PM, // pedido no painel; o garçom lança na mesa por aqui
  "POST /api/orders/:id/transition": PM,
  "POST /api/orders/:id/status": PM,
  "POST /api/orders/:id/cancel": PM,
  "POST /api/orders/:id/undo": PM,
  "POST /api/orders/:id/cancel-request": PM, // P7: as mesmas áreas de quem cancela (o garçom pede pela mesa, a cozinha pelos Pedidos)
  "POST /api/orders/:id/cancel-request/kitchen": PM,
  "POST /api/orders/:id/cancel-request/reject": PM, // o serviço exige dono ou gerente
  "POST /api/orders/:id/items/:itemId/cancel": PM, // P6: cancelar item (o serviço aplica a mesma regra de quem cancela o pedido)
  "POST /api/orders/:id/items": PM,
  "POST /api/orders/:id/move-table": M,
  "POST /api/orders/:id/remake": PM, // P10: refazer prato de mesa (o serviço só deixa o dono e o gerente) // P9: mudar o pedido de mesa (quem trabalha nas mesas; a cozinha não) // P6: acrescentar itens (o garçom acrescenta na mesa, o balcão nos Pedidos)
  "POST /api/orders/:id/reprint": PM,
  "POST /api/orders/:id/internal-note": PM,
  "POST /api/orders/:id/customer-receipt": PM,
  "GET /api/orders/awaiting-payment": P,
  "GET /api/orders/history": ["PEDIDOS", "RELATORIOS"],
  "GET /api/orders/refund-stuck": P,
  "GET /api/orders/scheduled": P,
  "POST /api/orders/:id/payment/check": P,
  "POST /api/orders/:id/pix-received": P,
  "GET /api/orders/:id/payment-proof": P,
  "POST /api/orders/:id/refund/abandon": P,
  "POST /api/orders/:id/refund/manual": P,
  "POST /api/orders/:id/refund/retry": P,
  "POST /api/orders/:id/deliverer": PE,
  "POST /api/orders/:id/delivery-issue": PE,
  "POST /api/orders/:id/delivery-issue/resolve": PE,
  "GET /api/print-jobs": P,
  "GET /api/print-jobs/summary": P,
  "GET /api/print-jobs/health": PM, // P13: faixa "não impresso" de Pedidos e do Modo cozinha (este também abre para MESAS)
  "POST /api/print-jobs/:id/print-now": P,
  "PUT /api/store/print-mode": P,
  // Abrir/fechar/pausar a loja durante o movimento.
  "POST /api/store/status": P, // menos o garçom: STORE_PAUSE_ROUTES (idem availability)
  "POST /api/store/availability": P,
  "POST /api/store/busy": P,
  "DELETE /api/store/busy": P,
  // Mesas e salão.
  "GET /api/floor": M,
  "GET /api/tables": M,
  "GET /api/tables/service-time": M, // SALÃO 3D: tempo médio no HUD
  "GET /api/tables/:id/account": M,
  "POST /api/tables/:id/alerts/clear": M,
  "POST /api/tables/:id/guests": M,
  "POST /api/tables/:id/join": M,
  "POST /api/tables/:id/receive": ["MESAS", "CAIXA"],
  "POST /api/receipts/:id/reverse": ["MESAS", "CAIXA"], // P8: só o dono (requireOwner); a área fica igual à do receber
  "POST /api/tables/:id/separate": M,
  "POST /api/tables/:id/waiter": M,
  "GET /api/reservations": M,
  "POST /api/reservations": M,
  "PATCH /api/reservations/:id": M,
  // Caixa.
  "GET /api/cashier/close-preview": CX,
  "GET /api/cashier/current": CX,
  "GET /api/cashier/sessions": CX,
  "GET /api/cashier/sessions/:id/summary": CX,
  "POST /api/cashier/close": CX,
  "POST /api/cashier/movements": CX,
  "POST /api/cashier/notices/:id/dismiss": CX,
  "POST /api/cashier/open": CX,
  // Estoque.
  "GET /api/stock/ingredients": E,
  "GET /api/stock/movements": E,
  "GET /api/stock/options/:id/recipe": E,
  "GET /api/stock/overview": E,
  "GET /api/stock/products/:id/recipe": E,
  "POST /api/stock/ingredients/:id/loss": E,
  "POST /api/stock/ingredients/:id/purchase": E,
  "POST /api/stock/movements/:id/undo": E,
  "POST /api/stock/products/:id/loss": E,
  "POST /api/stock/purchases": E,
  // Entregas (a lista de entregadores também serve ao card do pedido, para escolher quem leva).
  "GET /api/deliverers": PE,
  "GET /api/deliverers/:id": ENT,
  "POST /api/deliverers": ENT,
  "POST /api/deliverers/:id": ENT,
  "GET /api/deliverer-events": ENT,
  "GET /api/deliveries": ENT,
  "GET /api/deliveries/overview": ENT,
  "POST /api/deliveries/auto-assign": ENT,
  "GET /api/delivery-zones": ["ENTREGAS", "PEDIDOS"], // o pedido de entrega no painel cota a taxa pelo bairro
  // Relatórios (o Início mostra o faturamento).
  "GET /api/reports/summary": R,
};

/** Rotas que pausam, fecham ou reabrem a loja: além da área, a função precisa poder (shared-types mayPauseStore). */
export const STORE_PAUSE_ROUTES: ReadonlySet<string> = new Set(["POST /api/store/status", "POST /api/store/availability"]);

export const staffAreaKey = (method: string, url: string) => `${method.toUpperCase()} ${url}`;

/** O funcionário com estas áreas pode usar a rota? Regra ausente = recusa (padrão seguro; o teste exige classificar). */
export function staffMayUse(rule: AreaRule | undefined, areas: readonly string[]): boolean {
  if (rule === "common") return true;
  if (!rule) return false;
  return rule.some((area) => areas.includes(area));
}
