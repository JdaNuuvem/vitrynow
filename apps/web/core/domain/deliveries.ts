// Gestão de entregas (contrato de /api/deliverers, /api/deliveries, /api/deliverer-payouts, /api/deliverer-events).
// Valores de remuneração e pagamentos só chegam para o DONO.
export type DelivererBond = "PROPRIO" | "TERCEIRIZADO" | "OUTRO";
export type DelivererPayMode = "POR_ENTREGA" | "DIARIA" | "DIARIA_MAIS_ENTREGA" | "PERSONALIZADO";
export type PayoutMethod = "DINHEIRO_CAIXA" | "DINHEIRO" | "PIX" | "OUTRO";
export type DeliveryState = "AGUARDANDO_ENTREGADOR" | "AGUARDANDO_RETIRADA" | "EM_ROTA" | "ENTREGUE" | "CANCELADA";

export type DelivererProfile = {
  id: string; name: string; phone: string | null; active: boolean; available: boolean; bond: DelivererBond;
  document: string | null; vehicle: string | null; note: string | null; createdAt: string;
  ongoing: number; deliveredToday: number;
  payMode?: DelivererPayMode; perDeliveryCents?: number; dailyCents?: number; pendingCents?: number;
};
export type DelivererInput = {
  name: string; phone?: string; document?: string | null; vehicle?: string | null; note?: string | null; bond?: DelivererBond;
  payMode?: DelivererPayMode; perDeliveryCents?: number; dailyCents?: number; available?: boolean; active?: boolean;
};

export type Delivery = {
  id: string; code: string; status: string; state: DeliveryState; customerName: string | null; customerPhone: string | null; address: string | null;
  totalCents: number; deliveryFeeCents: number; paymentMethod: string | null; changeForCents: number | null; deliveryZoneName: string | null;
  delivererId: string | null; deliverer: { id: string; name: string; phone: string | null } | null; delivererAssignedAt: string | null;
  deliveryIssue: string | null; deliveryIssueAt: string | null; createdAt: string; readyAt: string | null; outAt: string | null; doneAt: string | null;
  minutesOnRoute: number | null; totalMinutes: number | null; late: boolean; waitingTooLong: boolean; waitingMinutes: number | null; noDeliverer: boolean;
};

export type DeliveriesOverview = {
  rules: { deliveryMaxPerDeliverer: number; deliveryLateMinutes: number };
  deliverers: { total: number; active: number; available: number; onRoute: number; unavailable: number };
  today: { delivered: number; canceled: number; pending: number; deliveryFeesCents: number; averageMinutes: number | null };
  pendingPayCents?: number; unpaidDeliveries?: number;
  alerts: {
    waitingTooLong: { orderId: string; code: string; minutes: number | null }[];
    late: { orderId: string; code: string; minutes: number | null; deliverer: string | null }[];
    issues: { orderId: string; code: string; issue: string | null }[];
    noDelivererOnRoute: { orderId: string; code: string }[];
    noneAvailable: boolean;
    overloaded: { id: string; name: string; ongoing: number }[];
  };
};
export type AutoAssignResult = { assigned: { orderId: string; code: string; delivererName: string }[]; skipped: { orderId: string; code: string; reason: string }[] };

export type PayoutPreview = {
  deliverer: { id: string; name: string; payMode: DelivererPayMode; perDeliveryCents: number; dailyCents: number };
  from: string; to: string;
  deliveries: { orderId: string; code: string; day: string; doneAt: string; customerName: string | null; feeCents: number; feeFromCurrentRate: boolean }[];
  days: string[]; deliveriesCents: number; dailyCents: number; totalCents: number;
};
export type Payout = {
  id: string; delivererId: string; delivererName?: string; periodFrom: string; periodTo: string; deliveriesCount: number; deliveriesCents: number;
  daysCount: number; dailyCents: number; bonusCents: number; discountCents: number; totalCents: number; method: PayoutMethod; note: string | null;
  cashMovementId: string | null; createdAt: string; canceledAt: string | null;
};
export type PayoutInput = { from: string; to: string; orderIds: string[]; days: string[]; bonusCents: number; discountCents: number; method: PayoutMethod; note?: string };

export type DelivererEvent = { id: string; type: string; orderId: string | null; createdAt: string; delivererId: string | null; delivererName: string | null; userEmail: string | null; data: Record<string, unknown> };
export type DelivererDetail = {
  deliverer: DelivererProfile;
  orders: { id: string; code: string; status: string; address: string | null; customerName: string | null; deliveryFeeCents: number; delivererFeeCents?: number | null; paid: boolean; deliveryIssue: string | null; createdAt: string; outAt: string | null; doneAt: string | null }[];
  unpaid?: { deliveries: number; days: number; totalCents: number };
  payouts?: Payout[];
};
export type DeliveryReport = {
  fromDate: string; toDate: string;
  deliverers: { delivererId: string; name: string; active: boolean; delivered: number; canceled: number; issues: number; averageMinutes: number | null; deliveryFeesCents: number; paidCents: number; pendingCents: number }[];
  byDay: { day: string; count: number }[];
};

export const BOND_LABEL: Record<DelivererBond, string> = { PROPRIO: "Da casa", TERCEIRIZADO: "Terceirizado", OUTRO: "Outro" };
export const PAY_MODE_LABEL: Record<DelivererPayMode, string> = { POR_ENTREGA: "Por entrega", DIARIA: "Diária", DIARIA_MAIS_ENTREGA: "Diária + por entrega", PERSONALIZADO: "Combinado à parte" };
export const METHOD_LABEL: Record<PayoutMethod, string> = { DINHEIRO_CAIXA: "Dinheiro do caixa", DINHEIRO: "Dinheiro (fora do caixa)", PIX: "Pix", OUTRO: "Outro" };
export const STATE_LABEL: Record<DeliveryState, string> = { AGUARDANDO_ENTREGADOR: "Sem entregador", AGUARDANDO_RETIRADA: "Aguardando retirada", EM_ROTA: "Em rota", ENTREGUE: "Entregue", CANCELADA: "Cancelada" };
export const EVENT_LABEL: Record<string, string> = {
  ASSIGNED: "recebeu a entrega", UNASSIGNED: "saiu da entrega", ISSUE: "ocorrência registrada", ISSUE_RESOLVED: "ocorrência resolvida",
  AVAILABLE: "ficou disponível", UNAVAILABLE: "ficou fora do turno", CREATED: "foi cadastrado", UPDATED: "teve o cadastro alterado",
  ACTIVATED: "foi reativado", DEACTIVATED: "foi desativado", PAYOUT: "recebeu pagamento", PAYOUT_CANCELED: "teve pagamento cancelado", ORDER_CANCELED: "teve o pedido cancelado",
};
export const payPerDelivery = (m?: DelivererPayMode) => m === "POR_ENTREGA" || m === "DIARIA_MAIS_ENTREGA";
export const payDaily = (m?: DelivererPayMode) => m === "DIARIA" || m === "DIARIA_MAIS_ENTREGA";
