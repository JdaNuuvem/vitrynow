export type SubscriptionState = "trial" | "active" | "canceled" | "past_due" | "expired";

export type Subscription = {
  state: SubscriptionState;
  planCode: string | null;
  planName: string | null;
  features: string[];
  trialEndsAt: string;
  currentPeriodEnd: string | null;
  daysLeft: number;
  /** Fase de acesso (entitlements.ts): só consulta e suspensa vêm depois do vencimento. */
  phase?: "TRIAL" | "ACTIVE" | "READ_ONLY" | "SUSPENDED";
  /** A33: suspensa pela plataforma (GET /api/store/subscription). Painel só leitura, salvo pagar o plano, trocar a senha e sair de todas as sessões. */
  platformSuspended?: boolean;
};

export type PlanOffer = {
  code: string;
  name: string;
  priceCents: number;
  features: string[];
  limits?: { maxUsers?: number | null; maxPrinters?: number | null };
};

export type PixCheckout = {
  id: string;
  amountCents: number;
  pixQrCode: string | null;
  pixQrCodeBase64: string | null;
  expiresAt: string | null;
};

export type CheckoutStatus = "PENDENTE" | "APROVADO" | "REJEITADO" | "EXPIRADO" | "REEMBOLSADO";
