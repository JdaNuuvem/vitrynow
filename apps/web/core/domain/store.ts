export type StoreSettings = {
  id: string;
  menuLayout?: "CLASSIC" | "REELS"; // modelo do cardápio público
  /** SSOT D1: fuso IANA da loja (ex.: America/Manaus). Toda data do painel usa este, nunca o do aparelho. */
  timezone?: string;
  name: string;
  slug: string;
  code: string;
  logoUrl: string | null;
  coverImageUrl: string | null;
  primaryColor: string | null;
  customDomain: string | null;
  address: string | null;
  whatsapp: string | null;
  instagramUrl: string | null;
  facebookUrl: string | null;
  tiktokUrl: string | null;
  websiteUrl: string | null;
  openingHours: string | null;
  minOrderCents: number | null;
  deliveryEnabled: boolean;
  pickupEnabled: boolean;
  acceptingOrders: boolean;
  hideSoldOutProducts?: boolean;
  deliveryFeeCents: number;
};

export type PlanState = "info" | "warning" | "expired" | "active";

export type PlanStatus = {
  trialEndsAt: string;
  daysLeft: number;
  state: PlanState;
  /**
   * A20: detalhe da assinatura (GET /api/store/subscription, que a API já devolve) para a faixa saber se é teste ou plano pago,
   * se foi cancelada e se a loja está só para consulta ou suspensa. Ausente se a leitura falhar.
   */
  subscription?: {
    state: "trial" | "active" | "canceled" | "past_due" | "expired";
    currentPeriodEnd: string | null;
    daysLeft: number;
    phase?: "TRIAL" | "ACTIVE" | "READ_ONLY" | "SUSPENDED";
    /** A33: loja suspensa pela plataforma (suporte), outro eixo que a fase do plano. */
    platformSuspended?: boolean;
  };
};

// Payload de POST /api/store/settings: campos de texto vazios limpam o valor no servidor.
export type StoreSettingsInput = {
  menuLayout?: "CLASSIC" | "REELS";
  hideSoldOutProducts?: boolean;
  name?: string;
  logoUrl?: string;
  coverImageUrl?: string;
  primaryColor?: string;
  address?: string;
  whatsapp?: string;
  instagramUrl?: string;
  facebookUrl?: string;
  tiktokUrl?: string;
  websiteUrl?: string;
  openingHours?: string;
  minOrderCents?: number;
  deliveryFeeCents?: number;
  deliveryEnabled?: boolean;
  pickupEnabled?: boolean;
};
