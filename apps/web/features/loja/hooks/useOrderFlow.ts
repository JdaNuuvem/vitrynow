import { useEffect, useRef, useState } from "react";
import { isCardPayment, PAYMENT_PROOF_MAX_BYTES, type CardPayment, type CardPaymentRequest, type PixKeyPayment, type PixPayment, type PlaceOrderInput } from "@/core/domain/storefront";
import type { ReadOrderTracking } from "@/core/gateways/StorefrontGateway";
import { useStorefrontServices } from "@/core/services/StorefrontServices";
import { STORE_CLOSED_MESSAGE, toPlaceOrderInput, type CheckoutForm, type OrderSummary } from "../checkoutForm";
import { interpretPaymentStatus } from "../paymentStatus";
import { clearResume, readResume, saveResume } from "../pixResume";
import { beginAttempt, settleAttempt, type OrderAttempt } from "../orderAttempt";
import type { PlacedOrder } from "./useOrderHistory";
import { isDeviceOffline, OFFLINE_SEND_MESSAGE } from "@/shared/net/deviceOnline";

export type PlacedOrderState = {
  orderId: string;
  code: string;
  pixData: PixPayment | null;
  /** Pix pela chave da loja: só o "copia e cola" (sem acompanhar nem guardar para recarregar; a loja confirma). */
  pixKey?: PixKeyPayment | null;
  /** Pix pela chave fixa: o comprovante já foi enviado (o pedido foi para a loja). */
  proofSent?: boolean;
  /** Cartão pelo site: chave pública e valor para o formulário do Mercado Pago (o pedido aguarda o pagamento). */
  card?: CardPayment | null;
  /** Cartão enviado e o provedor ainda decidindo (em análise): a tela espera o status, sem novo formulário. */
  cardProcessing?: boolean;
  paymentConfirmed: boolean;
  // Mensagem quando o PIX expirou/foi rejeitado ou a loja cancelou; null enquanto tudo certo.
  paymentFailedMessage: string | null;
  cancelled: boolean;
  cancelError: string | null;
  // O que o cliente pediu, para mostrar no resultado. Opcional: quem chama pode não ter montado.
  summary: OrderSummary | null;
  // NG-16: false = este aparelho não tem acesso ao pedido (a API não devolveu o token, ou recusou o que tinha).
  // Não dá para consultar o pagamento nem cancelar por aqui: a tela manda o cliente falar com a loja.
  trackingUnavailable: boolean;
  // WEB-33b: "none" = pedido feito nesta tela; "valid" = tela recuperada depois de recarregar, PIX ainda válido (só QR, sem
  // acompanhar nem cancelar); "expired" = recuperada com o PIX vencido. Só código, total e PIX voltam do sessionStorage.
  resume: "none" | "valid" | "expired";
  pixExpiresAt: number | null;
  // Total a pagar (com taxa e gorjeta), para a tela do PIX; na tela recuperada vem do que foi guardado.
  totalCents: number | null;
};

// Sem prometer telefone: a loja pública só tem WhatsApp (e nem toda loja o cadastrou). O botão do WhatsApp vem da tela, se houver.
export const TRACKING_UNAVAILABLE_MESSAGE = "Não é possível acompanhar este pedido por aqui. Fale com a loja.";
// Só em pedido PIX (em dinheiro ou cartão na entrega a frase enganaria).
export const PIX_PAID_REASSURANCE = "Se você já pagou, a loja recebe o pedido.";
export const PIX_RESUMED_MESSAGE = "Depois de pagar, a loja recebe o pedido. Se tiver dúvida, fale com a loja.";
export const PIX_EXPIRED_MESSAGE = "Este PIX venceu. Faça o pedido de novo. Se você já pagou, fale com a loja.";
export const CANCEL_UNAVAILABLE_MESSAGE = "Não é possível cancelar por aqui. Fale com a loja.";

export const PAYMENT_POLL_MS = 3000;
export const CARD_UNAVAILABLE_MESSAGE = "Não é possível pagar este pedido por aqui. Fale com a loja.";

/** Resultado de uma tentativa com o cartão, para a tela: `error` = mostrar e deixar tentar de novo (outro cartão, se recusado). */
export type CardAttemptOutcome = { error: string | null; attemptsLeft?: number };

function newAttemptId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const hex = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

// Ciclo de vida do pedido: enviar, acompanhar o PIX (polling) e cancelar. Não sabe de carrinho
// nem de telas — recebe o carrinho no submit e avisa o histórico via onPlaced.
export function useOrderFlow(slug: string, onPlaced: (order: PlacedOrder) => void) {
  const { storefront } = useStorefrontServices();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [errorDetails, setErrorDetails] = useState<unknown>(null);
  const [placed, setPlaced] = useState<PlacedOrderState | null>(null);
  const sending = useRef(false);
  // S-05/C2: tentativa em aberto (sem resposta definitiva): reenviar o mesmo pedido reusa a chave. P3: também guardada na aba, sobrevive a recarregar.
  const attemptRef = useRef<OrderAttempt | null>(null);
  // NG-16: o token fica SÓ em memória, num ref: não entra no estado que a tela recebe, não vai à URL, ao localStorage
  // (o histórico guarda só código e total) nem a log. Some ao recarregar a página.
  const tokenRef = useRef<string | null>(null);
  const trackingReaders = useRef(new Map<string, ReadOrderTracking>());

  function receiptKey(order: PlacedOrder) {
    return JSON.stringify([slug, order.code, order.placedAt]);
  }

  function trackingFor(order: PlacedOrder) {
    return trackingReaders.current.get(receiptKey(order));
  }
  // PIX deste pedido ainda guardado para retomada (código e prazo): a aba "Meus pedidos" só diz "a loja recebe o pedido"
  // enquanto houver um payload válido (em dúvida, omite).
  const [pendingPix, setPendingPix] = useState<{ code: string; expiresAt: number } | null>(null);

  function dropResume() {
    clearResume(slug);
    setPendingPix(null);
  }

  // Recarregou com um PIX guardado: volta ao QR (válido) ou diz que venceu. Valida o objeto inteiro (pixResume.ts).
  useEffect(() => {
    const reading = readResume(slug);
    if (!reading) return;
    if (reading.kind === "expired") {
      setPlaced((prev) =>
        prev ?? {
          orderId: "",
          code: reading.code,
          pixData: null,
          paymentConfirmed: false,
          paymentFailedMessage: null,
          cancelled: false,
          cancelError: null,
          summary: null,
          trackingUnavailable: true,
          resume: "expired",
          pixExpiresAt: null,
          totalCents: null,
        },
      );
      return;
    }
    const { record } = reading;
    setPendingPix({ code: record.code, expiresAt: record.pixExpiresAt as number });
    setPlaced((prev) =>
      prev ?? {
        orderId: "", // o orderId nunca é guardado: sem ele (e sem token) esta tela não consulta nem cancela
        code: record.code,
        pixData: record.pix,
        paymentConfirmed: false,
        paymentFailedMessage: null,
        cancelled: false,
        cancelError: null,
        summary: null,
        trackingUnavailable: true,
        resume: "valid",
        // só o prazo que o SERVIDOR deu vira "Vale até"; o de reserva local apenas esconde o QR quando vence
        pixExpiresAt: record.pixExpiryKnown ? record.pixExpiresAt : null,
        totalCents: record.totalCents,
      },
    );
  }, [slug]);

  // PIX pago, falho ou cancelado: a retomada não faz mais sentido.
  const finished = Boolean(placed?.paymentConfirmed || placed?.paymentFailedMessage || placed?.cancelled);
  useEffect(() => {
    if (finished) {
      clearResume(slug);
      setPendingPix(null);
    }
  }, [finished, slug]);

  // Acompanha o PIX até um estado final (pago, expirado, rejeitado ou cancelado). Uma consulta
  // por vez (setTimeout encadeado, não setInterval: consulta lenta não empilha chamadas) e para
  // sozinho ao desmontar, ao cancelar ou quando o pedido deixa de existir.
  const orderId = placed?.orderId;
  const watching =
    (Boolean(placed?.pixData) || Boolean(placed?.cardProcessing)) && !placed?.trackingUnavailable && !placed?.paymentConfirmed && !placed?.paymentFailedMessage && !placed?.cancelled;
  useEffect(() => {
    if (!orderId || !watching) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;

    async function tick() {
      const token = tokenRef.current;
      if (!token) return;
      const result = await storefront.getPaymentStatus(slug, orderId as string, token);
      if (stopped) return;
      if (result.ok) {
        const outcome = interpretPaymentStatus(result.data);
        if (outcome.kind === "PAID") {
          setPlaced((prev) => (prev ? { ...prev, paymentConfirmed: true } : prev));
          return;
        }
        if (outcome.kind === "FAILED") {
          setPlaced((prev) => (prev ? { ...prev, paymentFailedMessage: outcome.message } : prev));
          return;
        }
      } else if (result.status === 404) {
        // Com o NG-16 o 404 é o mesmo para pedido inexistente e para token recusado: não afirma que o pedido não
        // existe nem que o pagamento falhou (o cliente pode ter pago). Para de consultar e manda falar com a loja.
        setPlaced((prev) => (prev ? { ...prev, trackingUnavailable: true } : prev));
        return;
      }
      // Pendente ou falha de rede passageira: tenta de novo.
      timer = setTimeout(tick, PAYMENT_POLL_MS);
    }

    timer = setTimeout(tick, PAYMENT_POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [storefront, slug, orderId, watching]);

  // PIX na tela e ainda não resolvido: recarregar ou fechar a aba perde o QR e o "copia e cola" (o token só vive em
  // memória). Pede a confirmação padrão do navegador (sem texto próprio) até o pagamento confirmar, falhar ou cancelar.
  // Na tela recuperada (resume !== "none") recarregar é seguro: o QR volta; não precisa do aviso.
  // Pix pela chave fixa sem comprovante: recarregar perde o acesso ao pedido (o token só vive em memória) e o pedido não chega à loja.
  const proofPending = Boolean(placed?.pixKey?.proofRequired) && !placed?.proofSent && !placed?.cancelled;
  const pixOnScreen =
    proofPending || ((Boolean(placed?.pixData) || Boolean(placed?.card)) && placed?.resume === "none" && !placed?.paymentConfirmed && !placed?.paymentFailedMessage && !placed?.cancelled);
  useEffect(() => {
    if (!pixOnScreen) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [pixOnScreen]);

  // Devolve true se o pedido foi criado (quem chamou limpa o carrinho e fecha o checkout).
  async function submit(form: CheckoutForm, cart: PlaceOrderInput["cart"], estimatedTotalCents: number, summary: OrderSummary | null = null, captchaToken?: string): Promise<boolean> {
    if (sending.current) return false;
    if (form.deliveryType === "DELIVERY" && !form.address.trim()) {
      setError("informe o endereço de entrega");
      setErrorCode(null);
      return false;
    }
    if (isDeviceOffline()) { // P14: sem rede o envio falharia de certeza
      setError(OFFLINE_SEND_MESSAGE);
      setErrorCode(null);
      return false;
    }
    sending.current = true;
    setSubmitting(true);
    setError(null);
    setErrorCode(null);
    setErrorDetails(null);
    let result;
    const input = toPlaceOrderInput(form, cart);
    const attempt = beginAttempt({ slug }, attemptRef.current, JSON.stringify(input));
    attemptRef.current = attempt;
    try {
      result = await storefront.placeOrder(slug, input, { ...(captchaToken ? { captchaToken } : {}), idempotencyKey: attempt.key });
    } catch {
      setError("Não foi possível confirmar o envio do pedido. Confira com a loja antes de tentar novamente.");
      return false;
    } finally {
      sending.current = false;
      setSubmitting(false);
    }
    if (!settleAttempt({ slug }, attempt, result)) attemptRef.current = null;
    if (!result.ok) {
      setError(result.code === "STORE_CLOSED" ? `${STORE_CLOSED_MESSAGE}.` : result.error);
      setErrorCode(result.code ?? null);
      setErrorDetails(result.details);
      return false;
    }

    // Um servidor anterior pode omitir o total. Com cupom, só ele conhece o valor com desconto.
    const totalCents = result.data.totalCents ?? (form.couponCode.trim() ? null : estimatedTotalCents);
    const receipt = { code: result.data.code, totalCents, placedAt: new Date().toISOString() };
    const { token, orderId } = result.data;
    if (token && storefront.getOrderTracking) {
      const readers = trackingReaders.current;
      readers.set(receiptKey(receipt), storefront.getOrderTracking.bind(storefront, slug, orderId, token));
      const oldest = readers.keys().next().value;
      if (readers.size > 20 && oldest !== undefined) readers.delete(oldest);
    }
    onPlaced(receipt);
    tokenRef.current = token ?? null;
    // Pix pela chave da loja: não é a cobrança do Mercado Pago (sem acompanhar, sem prazo); vai à parte, em `pixKey`.
    const payment = result.data.payment;
    const card = isCardPayment(payment) ? payment : null;
    const pix = card ? null : (payment as PixPayment | undefined);
    const pixKey: PixKeyPayment | null =
      pix?.kind === "PIX_KEY" && pix.pixQrCode ? { pixQrCode: pix.pixQrCode, receiverName: pix.receiverName ?? "", proofRequired: pix.proofRequired === true } : null;
    const gatewayPix = pixKey ? null : pix ?? null;
    // WEB-33b: guarda o que permite VOLTAR ao QR depois de recarregar (nunca token nem orderId).
    const parsedExpiry = gatewayPix?.expiresAt ? Date.parse(gatewayPix.expiresAt) : NaN;
    const placedAt = Date.now();
    const saved = saveResume(slug, {
      code: result.data.code,
      totalCents,
      placedAt,
      pix: gatewayPix,
      pixExpiresAt: Number.isFinite(parsedExpiry) ? parsedExpiry : null,
    });
    if (saved) setPendingPix({ code: result.data.code, expiresAt: Number.isFinite(parsedExpiry) ? parsedExpiry : placedAt + 30 * 60 * 1000 });
    setPlaced({
      orderId: result.data.orderId,
      code: result.data.code,
      pixData: gatewayPix,
      pixKey,
      card,
      cardProcessing: false,
      proofSent: false,
      paymentConfirmed: false,
      paymentFailedMessage: null,
      cancelled: false,
      cancelError: null,
      summary: summary && {
        ...summary,
        totalCents,
        ...(result.data.discountCents ? { discountCents: result.data.discountCents } : {}),
        paymentLabel: totalCents === 0 ? "Sem cobrança" : summary.paymentLabel,
      },
      trackingUnavailable: !result.data.token,
      resume: "none",
      pixExpiresAt: null,
      totalCents,
    });
    return true;
  }

  // A confirmação é da tela (folha que escreve o efeito); aqui só executa. Nunca confirm() nativo.
  async function cancel() {
    if (!placed) return;
    const token = tokenRef.current;
    if (!token) {
      setPlaced((prev) => (prev ? { ...prev, cancelError: CANCEL_UNAVAILABLE_MESSAGE } : prev));
      return;
    }
    const result = await storefront.cancelOrder(slug, placed.orderId, token);
    // 404 = a API não reconhece o acesso a este pedido: não é "pedido não existe" para o cliente.
    const failure = result.ok ? null : result.status === 404 ? CANCEL_UNAVAILABLE_MESSAGE : result.error;
    setPlaced((prev) => (prev ? { ...prev, cancelError: failure, cancelled: failure === null } : prev));
  }

  /**
   * Envia o token do cartão (do formulário do Mercado Pago). Aprovado ⇒ pedido confirmado; em análise ⇒ acompanha o status.
   * Recusa e falhas passageiras devolvem a frase para a tela, que deixa tentar de novo; o pedido continua aguardando.
   */
  async function payCard(input: Omit<CardPaymentRequest, "attemptId">): Promise<CardAttemptOutcome> {
    const token = tokenRef.current;
    if (!placed?.card || !token || !storefront.payOrderWithCard) return { error: CARD_UNAVAILABLE_MESSAGE };
    if (isDeviceOffline()) return { error: OFFLINE_SEND_MESSAGE };
    const orderId = placed.orderId;
    const update = (patch: Partial<PlacedOrderState>) => setPlaced((current) => (current && current.orderId === orderId ? { ...current, ...patch } : current));
    let result;
    try {
      result = await storefront.payOrderWithCard(slug, orderId, token, { ...input, attemptId: newAttemptId() });
    } catch {
      return { error: "Não foi possível confirmar o pagamento. Aguarde alguns segundos e tente de novo." };
    }
    if (result.ok) {
      update(result.data.result === "APPROVED" ? { paymentConfirmed: true } : { cardProcessing: true });
      return { error: null };
    }
    if (result.status === 404) {
      update({ trackingUnavailable: true });
      return { error: CARD_UNAVAILABLE_MESSAGE };
    }
    if (result.code === "CARD_PAYMENT_IN_PROGRESS") {
      update({ cardProcessing: true });
      return { error: null };
    }
    if (result.code === "ORDER_NOT_PAYABLE" || result.code === "CARD_TOO_MANY_ATTEMPTS" || result.code === "CARD_UNAVAILABLE") {
      update({ paymentFailedMessage: result.error });
      return { error: result.error };
    }
    const details = result.details as { attemptsLeft?: unknown } | undefined;
    const attemptsLeft = typeof details?.attemptsLeft === "number" ? details.attemptsLeft : undefined;
    return { error: result.error, ...(attemptsLeft !== undefined ? { attemptsLeft } : {}) };
  }

  function back() {
    tokenRef.current = null;
    // Quem sai da tela RECUPERADA dispensou a retomada; quem sai da tela do pedido recém-feito ainda pode recarregar e voltar ao QR.
    if (placed && placed.resume !== "none") dropResume();
    setPlaced(null);
  }

  /** Envia o comprovante do Pix pela chave fixa. Devolve a mensagem de erro, ou null quando deu certo. */
  async function sendProof(file: File): Promise<string | null> {
    const token = tokenRef.current;
    if (!placed || !token || !storefront.uploadPaymentProof) return "Não é possível enviar o comprovante por aqui. Fale com a loja.";
    if (file.size > PAYMENT_PROOF_MAX_BYTES) return "O arquivo passa de 5 MB. Envie uma foto ou um PDF menor.";
    const result = await storefront.uploadPaymentProof(slug, placed.orderId, token, file);
    if (!result.ok) return result.error || "Não foi possível enviar o comprovante. Tente de novo.";
    setPlaced((current) => (current && current.orderId === placed.orderId ? { ...current, proofSent: true } : current));
    return null;
  }

  return { placed, submitting, error, errorCode, errorDetails, submit, cancel, back, pendingPix, trackingFor, sendProof, payCard };
}
