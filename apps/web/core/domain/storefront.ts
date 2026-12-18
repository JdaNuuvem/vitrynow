import type { OrderStatus, OrderType } from "./orders";

export type Additional = { id: string; name: string; priceCents: number };

export type OptionSelection = { optionId: string; quantity: number };

export type PublicOptionGroup = {
  id: string;
  name: string;
  helpText: string | null;
  minSelect: number;
  maxSelect: number | null;
  maxPerOption: number;
  priceMode: "BASE" | "SUM";
  options: Additional[];
};

export type ProductOptions = {
  optionGroups?: PublicOptionGroup[];
  fromPriceCents?: number | null;
  unavailableByOptions?: boolean;
};

export type OrderOptionSnapshot = {
  groupName: string;
  name: string;
  priceCents: number;
  quantity: number;
  priceMode: PublicOptionGroup["priceMode"];
};

export type Product = {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  priceCents: number;
  promoCents?: number | null; // promoção ativa já resolvida pelo servidor
  saleUnit?: "UN" | "KG" | "HG"; // priceCents é o preço do quilo nas duas unidades de peso
  featured?: boolean;
  soldOut?: boolean;
  model3dUrl?: string | null; // PRATO 3D: GLB publicado pelo dono (null/ausente = sem 3D)
  model3dWidthMm?: number | null; // PRATO 3D: largura real do prato (o .glb já está nessa medida); sem ela, sem câmera
  additionals: Additional[];
} & ProductOptions;

export type Category = { id: string; name: string; icon: string | null; products: Product[] };

export type PublicStoreHours = {
  status: "ABERTO" | "FECHADO" | "PAUSADO";
  reason: "SWITCHED_OFF" | "PAUSED" | "CLOSED_TODAY" | "OUTSIDE_HOURS" | null;
  nextOpenAt: string | null;
  closesAt: string | null;
  message: string;
};

export type StoreInfo = {
  name: string;
  slug: string;
  logoUrl: string | null;
  coverImageUrl: string | null;
  primaryColor: string | null;
  address: string | null;
  whatsapp: string | null;
  instagramUrl?: string | null;
  facebookUrl?: string | null;
  tiktokUrl?: string | null;
  websiteUrl?: string | null;
  openingHours: string | null;
  minOrderCents: number | null;
  deliveryEnabled: boolean;
  pickupEnabled: boolean;
  acceptingOrders: boolean;
  accepting?: boolean;
  hours?: PublicStoreHours | null;
  prepMinutes?: { delivery: number | null; pickup: number | null };
  deliveryFeeCents: number;
  /** `pixMode`: GATEWAY = Mercado Pago (confirma sozinho); KEY = chave Pix da loja (a loja confere e confirma). */
  /** `cardAvailable`: cartão de crédito pago pelo site (Mercado Pago da loja, com a chave pública). */
  payment?: { pixAvailable: boolean; pixMode?: "GATEWAY" | "KEY" | null; cardAvailable?: boolean };
  campaign?: MenuBannerConfig | null;
  // API-40: a loja aceita pedido agendado (a vitrine mostra "Agendar"). Fuso da loja: datas e horários do agendamento.
  scheduling?: boolean;
  menuLayout?: "CLASSIC" | "REELS"; // modelo do cardápio escolhido pelo dono
  hasReels?: boolean; // REELS: a loja tem vídeo publicado (a vitrine só busca a lista quando true)
  reservations?: boolean; // SALÃO 3D: o cliente pode pedir reserva pelo link (botão "Reservar mesa")
  timezone?: string;
};

export type MenuBannerTarget = { kind: "category" | "product"; id: string };
export type MenuBannerConfig = {
  id: string;
  title: string;
  description?: string;
  imageUrl: string;
  imagePosition?: string;
  imageLayout?: "photo" | "cutout";
  action?: { label: string; target: MenuBannerTarget };
};
export type DeliveryZone = {
  id: string;
  name: string;
  feeCents: number;
  freeFromCents?: number | null;
  etaMinMinutes?: number | null;
  etaMaxMinutes?: number | null;
  city?: string | null;
  state?: string | null;
  /** Pedido mínimo para entregar neste bairro (o servidor confere de novo). */
  minOrderCents?: number | null;
};

export type DeliveryZones = {
  zones: DeliveryZone[];
  outsideMode: "REFUSE" | "DEFAULT_FEE";
  defaultFeeCents: number;
  freeShippingFromCents: number | null;
};

export type Menu = { store: StoreInfo; categories: Category[] };

export type CartLine = { productId: string; quantity: number; additionalIds: string[]; optionSelections?: OptionSelection[]; notes?: string };

export type DeliveryType = "DELIVERY" | "BALCAO";
export type PaymentMethod = "PIX" | "DINHEIRO" | "CREDITO" | "DEBITO" | "VR" | "VA";

export type PixPayment = { pixQrCode: string | null; pixQrCodeBase64: string | null; expiresAt?: string | null; kind?: "PIX_KEY"; receiverName?: string; proofRequired?: boolean };
/**
 * Pix pela chave da loja: "copia e cola" estático com o valor; sem acompanhamento automático (a loja confirma).
 * `proofRequired`: o pedido só vai para a loja depois que o cliente envia o comprovante.
 */
export type PixKeyPayment = { pixQrCode: string; receiverName: string; proofRequired?: boolean };

/** Comprovante do Pix: foto ou PDF, até 5 MB (mesmo limite da API). */
export const PAYMENT_PROOF_ACCEPT = "image/jpeg,image/png,image/webp,application/pdf";
export const PAYMENT_PROOF_MAX_BYTES = 5 * 1024 * 1024;

export type OrderTracking = {
  store: { name: string };
  order: { code: string; type: OrderType; status: OrderStatus; createdAt: string; awaitingPayment: boolean };
  timeline: { status: OrderStatus; at: string }[];
  cancelReason: { customerMessage: string; moneyLine: string | null } | null;
};

// GET /stores/:slug/orders/:orderId/payment-status (ADR-0007 §3.2). `terminal` e `cancelReason`
// só existem depois do API-02; até lá o front deduz dos estados.
export type PaymentStatusResponse = {
  awaitingPayment: boolean;
  paymentProof?: { sent: boolean } | null;
  orderStatus?: string;
  paymentStatus?: string | null;
  /** "PIX" | "CARD" (cartão pelo site); ausente em API antiga. */
  paymentKind?: string | null;
  terminal?: boolean;
  cancelReason?: { customerMessage?: string | null } | null;
};

export type PlaceOrderInput = {
  type: DeliveryType;
  neighborhoodId?: string;
  expectedDeliveryFeeCents?: number;
  customerName: string;
  customerPhone: string;
  address: string;
  couponCode: string;
  paymentMethod: PaymentMethod;
  /** Só com CREDITO: pagar agora, pelo site (formulário do Mercado Pago), em vez de na entrega. */
  payOnline?: true;
  // Só com DINHEIRO: valor da nota que o cliente vai entregar (precisa cobrir o total).
  changeForCents?: number;
  tipCents?: number;
  /** API-40: instante ISO do agendamento (só quando o cliente agendou). */
  scheduledFor?: string;
  cart: (CartLine & { expectedUnitPriceCents?: number })[];
};

// NG-16: `token` é o acesso do cliente ao PRÓPRIO pedido; a API o devolve UMA vez, na criação. Vai no cabeçalho
// `x-order-token` (nunca na URL) para consultar o pagamento e cancelar. Ausente = pedido sem acesso por este aparelho.
export const ORDER_TOKEN_HEADER = "x-order-token";
export type PlacedOrderResponse = {
  orderId: string;
  code: string;
  token?: string;
  totalCents?: number;
  discountCents?: number;
  payment?: PixPayment | CardPayment;
};

/** Cartão pelo site: o pedido nasce aguardando pagamento; a tela abre o formulário do Mercado Pago com a chave PÚBLICA da loja. */
export type CardPayment = { kind: "CARD"; publicKey: string; amountCents: number; expiresAt: string | null };
export const isCardPayment = (payment: PixPayment | CardPayment | null | undefined): payment is CardPayment => payment?.kind === "CARD";

/** POST /stores/:slug/orders/:orderId/card-payment. O número e o CVV nunca passam por aqui: só o token de uso único do Mercado Pago. */
export type CardPaymentRequest = {
  attemptId: string;
  token: string;
  paymentMethodId: string;
  issuerId?: string | number | null;
  installments: number;
  payer: { email: string; identification?: { type: "CPF" | "CNPJ"; number: string } };
};
export type CardPaymentResult = { result: "APPROVED" | "PENDING" };
