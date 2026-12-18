// SDK do Mercado Pago (MercadoPago.js v2), carregado SÓ quando o cliente vai pagar com cartão pelo site. Os campos do cartão
// (número, validade, CVV) ficam em iframes do próprio Mercado Pago: nada disso passa pela página nem pela nossa API, só o token
// de uso único. A origem do script entra na CSP (lib/securityHeaders.mjs: MERCADO_PAGO_ORIGINS).

export const MERCADO_PAGO_SDK_URL = "https://sdk.mercadopago.com/js/v2";

/** O que o formulário de cartão (Card Payment Brick) entrega no envio. */
export type CardBrickFormData = {
  token: string;
  issuer_id?: string | number | null;
  payment_method_id: string;
  transaction_amount?: number;
  installments: number;
  payer: { email: string; identification?: { type: string; number: string } };
};

export type CardBrickController = { unmount: () => void };

type BrickSettings = {
  initialization: { amount: number };
  customization: Record<string, unknown>;
  callbacks: {
    onReady: () => void;
    onSubmit: (data: CardBrickFormData | { formData: CardBrickFormData }) => Promise<void>;
    onError: (error: unknown) => void;
  };
};

export type MercadoPagoInstance = {
  bricks: () => { create: (kind: "cardPayment", containerId: string, settings: BrickSettings) => Promise<CardBrickController> };
};

type MercadoPagoConstructor = new (publicKey: string, options?: { locale?: string }) => MercadoPagoInstance;

declare global {
  interface Window {
    MercadoPago?: MercadoPagoConstructor;
  }
}

let loading: Promise<MercadoPagoConstructor> | null = null;

/** Carrega o script uma vez por página. Falhou (rede/bloqueador)? A próxima chamada tenta de novo. */
export function loadMercadoPago(doc: Document = document): Promise<MercadoPagoConstructor> {
  if (typeof window !== "undefined" && window.MercadoPago) return Promise.resolve(window.MercadoPago);
  if (loading) return loading;
  loading = new Promise<MercadoPagoConstructor>((resolve, reject) => {
    const script = doc.createElement("script");
    script.src = MERCADO_PAGO_SDK_URL;
    script.async = true;
    script.onload = () => (window.MercadoPago ? resolve(window.MercadoPago) : reject(new Error("MercadoPago.js sem o objeto global")));
    script.onerror = () => reject(new Error("MercadoPago.js não carregou"));
    doc.head.appendChild(script);
  }).catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

/** O Brick entrega `formData` direto ou embrulhado (`{ formData }`), conforme a versão; aceita os dois. */
export function unwrapFormData(data: CardBrickFormData | { formData: CardBrickFormData }): CardBrickFormData {
  return "formData" in data ? data.formData : data;
}

/** CPF/CNPJ do formulário só com dígitos; outro tipo de documento não vai (a API só aceita CPF e CNPJ). */
export function toIdentification(identification: CardBrickFormData["payer"]["identification"]) {
  if (!identification) return undefined;
  const type = identification.type?.toUpperCase();
  const number = identification.number?.replace(/\D/g, "") ?? "";
  if ((type !== "CPF" && type !== "CNPJ") || number.length < 11 || number.length > 14) return undefined;
  return { type, number } as { type: "CPF" | "CNPJ"; number: string };
}

/** Apenas para testes: esquece o carregamento em andamento. */
export function resetMercadoPagoLoader() {
  loading = null;
}
