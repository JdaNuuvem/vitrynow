export type OrderType = "MESA" | "DELIVERY" | "BALCAO";

// Lista como valor de execução: os testes percorrem o enum inteiro para garantir que nenhum pedido
// some do quadro (contrato B3 §10). SAIU_PARA_ENTREGA entra com a API-02 (contrato B3 §7 item 8).
// SSOT D3: a lista vem de shared-types (a mesma da API); aqui só reexporta.
export { ORDER_STATUSES, FINAL_ORDER_STATUSES } from "@meucardapio/shared-types/constants";
export type { OrderStatus } from "@meucardapio/shared-types/constants";
import type { OrderStatus } from "@meucardapio/shared-types/constants";
import type { OrderCancelRequestView } from "@meucardapio/shared-types";

export type OrderItem = { id: string; quantity: number; productName: string };

export type PaymentStatus = "PENDENTE" | "APROVADO" | "REJEITADO" | "EXPIRADO" | "REEMBOLSADO" | "ESTORNO_PENDENTE" | "EM_ANALISE" | "CANCELADO";

// ---- contrato B3 (atlas\contratos\b3-estados-e-cancelamento.md §1, §8, §9) ----
// Todos os campos abaixo são OPCIONAIS no tipo: a API atual não os envia ainda, e a tela precisa
// continuar funcionando com ela. Com a API-02, eles passam a mandar nos botões.

export type TransitionKind = "ADVANCE" | "CANCEL";

export type AllowedTransition = {
  to: OrderStatus;
  label: string;
  kind: TransitionKind;
  primary?: boolean;
  // `refund`: o botão é "Cancelar e estornar R$ X" (só dono, PIX aprovado).
  requires?: { reason?: boolean; owner?: boolean; mfa?: boolean; refund?: boolean };
};

// Códigos estáveis dos motivos de bloqueio (§9). O front NUNCA mostra o código, só o texto do catálogo.
export type BlockedReasonCode =
  | "REFUND_PENDING"
  | "AWAITING_PAYMENT"
  | "ORDER_ALREADY_RECEIVED"
  | "CASH_CLOSED_OWNER_ONLY"
  | "REFUND_REQUIRES_OWNER"
  | "CANCEL_AFTER_PREP_OWNER_ONLY"
  | "UNDO_WINDOW_EXPIRED"
  | "DELIVERY_UNDO_EXPIRED" // P10: passou a janela de desfazer "Entregue na mesa"
  | "FORBIDDEN_ROLE";

export type BlockedTransition = { to: OrderStatus; reason: BlockedReasonCode };

export type OrderPayment = {
  status: PaymentStatus;
  refundPending?: boolean;
  /** API-61: o dono encerrou o estorno sem devolução (`refundAbandonedAt`); o status pode seguir ESTORNO_PENDENTE. */
  refundAbandoned?: boolean;
  refundLastError?: string | null;
};

export type Order = {
  id: string;
  code: string;
  type: OrderType;
  /** "Mesa 12" no pedido de mesa (a API antiga não manda: aparece só "Mesa"). */
  tableLabel?: string | null;
  status: OrderStatus;
  customerName: string | null;
  totalCents: number;
  // Gorjeta dentro do total (não é receita da loja, B14.1). A lista do painel manda; versões antigas não.
  tipCents?: number;
  items: OrderItem[];
  delivererId: string | null;
  payment: OrderPayment | null;
  paymentMethod?: string | null;
  /** Pix pela chave da loja: preenchido quando a equipe confirma "Pix recebido". */
  paidAt?: string | null;
  awaitingPayment?: boolean;
  /** Pix pela chave fixa (loja sem pagamento online): comprovante enviado pelo cliente; null = pedido sem essa exigência. */
  paymentProof?: { sentAt: string | null; mime: string | null } | null;
  allowedTransitions?: AllowedTransition[];
  blocked?: BlockedTransition[];
  // Desfazer: o dono (OWNER) não tem prazo (`undoUntil` null e `canUndo` true); a equipe tem 2 min.
  canUndo?: boolean;
  // P7 (auditoria de exceções): pedido de cancelamento EM ABERTO (quem pediu, motivo, resposta da cozinha) e o que este usuário
  // pode fazer com ele. A API antiga não manda: sem os campos, nada aparece.
  cancelRequest?: OrderCancelRequestView | null;
  canRequestCancel?: boolean;
  canDecideCancelRequest?: boolean;
  // P12 (auditoria de exceções, D4): pedido ainda não aceito com produto que esgotou (manual ou pelo estoque). A API antiga não manda.
  soldOutItems?: string[];
  undoUntil?: string | null;
  createdAt?: string;
  // Quando o pedido entrou no estado atual (ISO). A API de hoje NÃO manda este campo: sem ele a tela só
  // calcula o tempo de pedido NOVO, a partir de createdAt (lacuna registrada para o Turing).
  statusChangedAt?: string;
  // API-67: como a loja imprime (LEGACY: o cliente local pergunta ao servidor; QUEUE: fila com confirmação) e quando o pedido
  // foi impresso na cozinha. A API de hoje NÃO manda estes campos (Turing): sem eles nenhuma faixa aparece.
  printMode?: "LEGACY" | "QUEUE";
  printedAt?: string | null;
  // iFood: origem do pedido e número que o cliente vê no app de lá (§3t). Pedidos de outras origens não trazem `external`.
  source?: string;
  external?: { provider: "IFOOD"; displayId: string | null; data?: IfoodOrderData | null };
};

// Detalhe do pedido do iFood (só no GET do detalhe): pagamento, cupons e quem paga — critérios de homologação.
export type IfoodOrderData = {
  displayId: string | null;
  deliveredBy: "IFOOD" | "MERCHANT" | null;
  pickupCode: string | null;
  localizer: string | null;
  isTest: boolean;
  payments: { method: string; type: string; valueCents: number; brand: string | null; changeForCents: number | null }[];
  prepaidCents: number;
  pendingCents: number;
  benefits: { target: string; valueCents: number; sponsors: { name: string; valueCents: number }[] }[];
};

/** O iFood cancela sozinho o pedido não aceito em 8 minutos. */
export const IFOOD_ACCEPT_LIMIT_MIN = 8;
export const isIfoodOrder = (order: { source?: string; external?: { provider: string } }) => order.source === "IFOOD" || order.external?.provider === "IFOOD";

export type Deliverer = { id: string; name: string; phone: string | null; active: boolean };

// API-40: pedido agendado ainda retido (GET /api/orders/scheduled). Aceitar/cancelar usa as rotas normais do pedido.
export type ScheduledOrder = {
  id: string;
  code: string;
  type: OrderType;
  status: OrderStatus;
  scheduledFor: string;
  customerName: string | null;
  totalCents: number;
  paymentMethod: string | null;
  paidAt: string | null;
  createdAt: string;
  items: { productName: string; quantity: number }[];
};
