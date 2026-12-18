import { useEffect, useRef, useState } from "react";
import type { PixKeyPayment, PixPayment } from "@/core/domain/storefront";
import { PixKeyPayBox } from "./PixKeyPayBox";
import type { ReadOrderTracking } from "@/core/gateways/StorefrontGateway";
import { OrderTrackingPanel } from "./OrderTrackingPanel";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { formatCents } from "@/shared/format/money";
import { Icon } from "@/shared/icons/Icon";
import type { OrderSummary } from "../checkoutForm";
import { PIX_EXPIRED_MESSAGE, PIX_PAID_REASSURANCE, PIX_RESUMED_MESSAGE, TRACKING_UNAVAILABLE_MESSAGE } from "../hooks/useOrderFlow";
import { Sheet } from "./Sheet";
import { useBrokenImage } from "../hooks/useBrokenImage";
import { orderLabel, orderHash } from "@/shared/format/orderCode";
import { whatsappHref } from "@/shared/format/phone";
import { formatInStoreTimezone } from "@/shared/format/storeTime";
import "../purchase-flow.css";

// Conversa com a loja no WhatsApp, só com o código do pedido na mensagem (sem token nem dado do cliente). Sem número
// cadastrado devolve null e a tela mostra só o texto.
export function storeChatLink(whatsapp: string | null | undefined, code: string): string | null {
  return whatsappHref(whatsapp, orderLabel(code)); // SSOT D9: com o DDI 55 quando a loja cadastrou sem ele
}

const formatClockIn = (timeZone?: string) => (ms: number) => formatInStoreTimezone(ms, timeZone, { hour: "2-digit", minute: "2-digit" });

function Receipt({ summary }: { summary: OrderSummary }) {
  return (
    <section className="loja__result-summary menu-receipt" aria-label="Resumo do pedido">
      <h2 className="loja__summary-title">Resumo do pedido</h2>
      <ul>{summary.lines.map((line, index) => <li key={index}>{line}</li>)}</ul>
      {summary.discountCents != null && summary.discountCents > 0 && (
        <p className="loja__receipt-discount">Desconto do cupom · −{formatCents(summary.discountCents)}</p>
      )}
      <p className="loja__receipt-total">
        {summary.totalCents != null && <>Total {formatCents(summary.totalCents)} · </>}{summary.paymentLabel}
      </p>
      <p>{summary.deliveryLabel}{summary.address ? ` · ${summary.address}` : ""}</p>
    </section>
  );
}

// Telas pós-pedido (spec 09 §10.2): resumo do que foi pedido, "Voltar ao cardápio" como ação
// principal e o cancelamento numa folha que escreve o efeito (nunca confirm() nativo).
// Apresentação pura; cancelar e acompanhar pagamento ficam em useOrderFlow.
export function OrderResultScreen({
  code,
  cancelled,
  pixData,
  pixKey = null,
  proofSent = false,
  onSendProof,
  paymentConfirmed,
  paymentFailedMessage,
  cancelError,
  trackingUnavailable = false,
  resume = "none",
  pixExpiresAt = null,
  storeName = null,
  storeSlug,
  storeCoverUrl,
  totalCents = null,
  summary = null,
  whatsapp = null,
  readTracking,
  onCancel,
  onBack,
  timeZone,
  paidWithCard = false,
}: {
  timeZone?: string; // SSOT D1: fuso da loja (cardápio público)
  /** Pago com cartão pelo site: a confirmação não fala em PIX. */
  paidWithCard?: boolean;
  code: string;
  cancelled: boolean;
  pixData: PixPayment | null;
  /** Pix pela chave da loja: mostra o "copia e cola" no recibo; quem confirma o dinheiro é a loja. */
  pixKey?: PixKeyPayment | null;
  /** Pix pela chave fixa: comprovante já enviado. */
  proofSent?: boolean;
  /** Envia o comprovante; devolve a mensagem de erro ou null. */
  onSendProof?: (file: File) => Promise<string | null>;
  paymentConfirmed: boolean;
  paymentFailedMessage: string | null;
  cancelError: string | null;
  // NG-16: sem acesso ao pedido neste aparelho: sem acompanhar o PIX nem cancelar; o cliente fala com a loja.
  trackingUnavailable?: boolean;
  // WEB-33b: tela recuperada depois de recarregar (só QR) ou com o PIX vencido.
  resume?: "none" | "valid" | "expired";
  pixExpiresAt?: number | null;
  // Contexto de quem volta de outra aba (A4) e o valor a pagar (A2: total com taxa e gorjeta).
  storeName?: string | null;
  storeSlug?: string;
  storeCoverUrl?: string | null;
  totalCents?: number | null;
  summary?: OrderSummary | null;
  whatsapp?: string | null;
  readTracking?: ReadOrderTracking;
  onCancel: () => void | Promise<void>;
  onBack: () => void;
}) {
  const formatClock = formatClockIn(timeZone);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [copyNote, setCopyNote] = useState<string | null>(null);
  const pixCodeRef = useRef<HTMLTextAreaElement>(null);
  const chatLink = storeChatLink(whatsapp, code);
  const ramenku = storeSlug === "ramenku";
  const coverUrl = ramenku ? "/campanhas/ramenku-pedido-390.webp" : storeCoverUrl;
  const cover = useBrokenImage(coverUrl);
  // A5: no celular não se escaneia a própria tela; o QR fica recolhido (para pagar com OUTRO aparelho). Sem matchMedia = amplo.
  const wide = useMediaQuery("(min-width: 800px)", true);

  async function copyPixCode() {
    try {
      await navigator.clipboard.writeText(pixData?.pixQrCode ?? "");
      setCopyNote("Código PIX copiado.");
    } catch {
      // sem permissão ou sem suporte: deixa o código selecionado para o cliente copiar
      pixCodeRef.current?.focus();
      pixCodeRef.current?.select();
      setCopyNote("Não deu para copiar sozinho. Copie o código selecionado abaixo.");
    }
  }

  // Ao entrar na tela, o foco vai ao título: o leitor de tela anuncia o resultado.
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  async function confirmCancel() {
    setCancelling(true);
    try {
      await onCancel();
    } finally {
      setCancelling(false);
    }
  }

  const cancelSheet = cancelOpen && (
        <Sheet title="Cancelar este pedido?" onClose={() => setCancelOpen(false)}>
          <p className="loja__result-text">O pedido será cancelado e a loja será avisada.</p>
          {cancelError && (
            <div role="alert" className="loja__error-summary">
              <p>{cancelError}</p>
              {chatLink && (
                <a href={chatLink} target="_blank" rel="noreferrer" className="loja__empty-menu-link">
                  Falar com a loja no WhatsApp
                </a>
              )}
            </div>
          )}
          <button type="button" onClick={confirmCancel} disabled={cancelling} className="loja__cta loja__cta--danger loja__cta--spaced">
            {cancelling ? "Cancelando…" : "Cancelar pedido"}
          </button>
          <button type="button" onClick={() => setCancelOpen(false)} className="loja__result-secondary">
            Manter pedido
          </button>
        </Sheet>
      );

  if (cancelled) {
    return (
      <main className="loja__result menu-result">
        <span className="loja__result-symbol"><Icon name="close" size={32} /></span>
        <h1 ref={headingRef} tabIndex={-1} className="loja__result-title">
          Pedido #{code} cancelado
        </h1>
        <button type="button" onClick={onBack} className="loja__cta">
          Voltar ao cardápio
        </button>
      </main>
    );
  }

  if (resume === "expired") {
    return (
      <main className="loja__result menu-result">
        <span className="loja__result-symbol"><Icon name="orders" size={32} /></span>
        {storeName && <p className="loja__result-store">{storeName}</p>}
        <h1 ref={headingRef} tabIndex={-1} className="loja__result-title">
          {`${orderLabel(code)}`}
        </h1>
        <p role="status" className="loja__result-text">
          {PIX_EXPIRED_MESSAGE}
        </p>
        {chatLink && (
          <a href={chatLink} target="_blank" rel="noreferrer" className="loja__empty-menu-link">
            Falar com a loja no WhatsApp
          </a>
        )}
        <button type="button" onClick={onBack} className="loja__cta">
          Voltar ao cardápio
        </button>
      </main>
    );
  }

  if (pixData && paymentFailedMessage) {
    return (
      <main className="loja__result menu-result">
        <span className="loja__result-symbol loja__result-symbol--error"><Icon name="close" size={32} /></span>
        <h1 ref={headingRef} tabIndex={-1} className="loja__result-title">
          Pedido #{code} não concluído
        </h1>
        <p className="loja__result-error" role="alert">
          {paymentFailedMessage}
        </p>
        <button type="button" onClick={onBack} className="loja__cta">
          Voltar ao cardápio
        </button>
      </main>
    );
  }

  const awaitingPix = Boolean(pixData) && !paymentConfirmed;
  const resumedValid = resume === "valid" && awaitingPix;
  const watchingPix = awaitingPix && !trackingUnavailable;
  const title = paymentConfirmed ? "Pagamento confirmado" : resumedValid ? `${orderLabel(code)} enviado` : awaitingPix ? `${orderLabel(code)}` : "Pedido enviado";

  if (awaitingPix && pixData) {
    const copyPhrase = wide || !pixData.pixQrCode ? "Escaneie o QR Code ou copie o código para pagar via PIX:" : "Copie o código e pague no app do seu banco.";
    const qrImage = pixData.pixQrCodeBase64 ? (
      // eslint-disable-next-line @next/next/no-img-element -- QR em data: URL, não há otimização possível
      <img src={`data:image/png;base64,${pixData.pixQrCodeBase64}`} alt={`QR Code do PIX do pedido ${orderHash(code)}`} className="loja__qr" />
    ) : null;
    return (
      <main className="loja__result menu-result menu-result--pix">
        <header className="menu-result__payment-heading">
        {storeName && <p className="loja__result-store">{storeName}</p>}
        <h1 ref={headingRef} tabIndex={-1} className="loja__result-title">
          {resumedValid ? `${orderLabel(code)} enviado` : `${orderLabel(code)}`}
        </h1>
        {totalCents !== null && <p className="loja__result-total">Total a pagar: {formatCents(totalCents)}</p>}
        {resumedValid && pixExpiresAt !== null && <p className="loja__result-hint">Vale até {formatClock(pixExpiresAt)}</p>}
        </header>

        {watchingPix && (
          <div role="status">
            <p className="loja__result-hint">Aguardando confirmação do pagamento…</p>
          </div>
        )}
        {!resumedValid && <p className="loja__result-warning">Não feche esta página antes de pagar.</p>}

        <p className="loja__result-text">{copyPhrase}</p>
        {pixData.pixQrCode && (
          <>
            <button type="button" onClick={copyPixCode} className="loja__cta">
              <Icon name="copy" size={18} /> Copiar código PIX
            </button>
            <p aria-live="polite" className="loja__result-hint">
              {copyNote}
            </p>
            <label htmlFor="loja-pix-code" className="loja__label">
              Código PIX (copia e cola)
            </label>
            <textarea id="loja-pix-code" ref={pixCodeRef} readOnly value={pixData.pixQrCode} className="loja__pix-code" rows={3} />
          </>
        )}
        {qrImage &&
          (wide ? (
            qrImage
          ) : (
            <details className="loja__qr-box">
              <summary>Mostrar QR Code</summary>
              {qrImage}
            </details>
          ))}

        {resumedValid && (
          <div role="status" className="loja__result-notice">
            <p className="loja__result-text">{PIX_RESUMED_MESSAGE}</p>
          </div>
        )}
        {trackingUnavailable && !resumedValid && (
          <div role="status" className="loja__result-notice">
            <p className="loja__result-text">{TRACKING_UNAVAILABLE_MESSAGE}</p>
            <p className="loja__result-text">{PIX_PAID_REASSURANCE}</p>
          </div>
        )}
        {chatLink && (
          <a href={chatLink} target="_blank" rel="noreferrer" className="loja__empty-menu-link">
            Falar com a loja no WhatsApp
          </a>
        )}

        {summary && <Receipt summary={summary} />}
        {readTracking && !trackingUnavailable && <OrderTrackingPanel read={readTracking} timeZone={timeZone} />}

        {/* com PIX para pagar o primário é "Copiar código PIX"; voltar é secundário (contorno) */}
        <button type="button" onClick={onBack} className="loja__cta loja__cta--outline">
          Voltar ao cardápio
        </button>
        {!trackingUnavailable && (
          <button type="button" onClick={() => setCancelOpen(true)} className="loja__result-secondary">
            Cancelar pedido
          </button>
        )}
        {cancelSheet}
      </main>
    );
  }

  return (
    <main className="loja__result loja__result--receipt menu-result">
      <header className="loja__receipt-heading menu-result__receipt-head">
        {coverUrl && !cover.failed ? (
          <img
            className="loja__receipt-hero" ref={cover.ref} onError={cover.onError}
            alt="" src={coverUrl} width={390} height={390}
            srcSet={ramenku ? "/campanhas/ramenku-pedido-390.webp 390w, /campanhas/ramenku-pedido-780.webp 780w" : undefined}
            sizes={ramenku ? "(max-width: 480px) 27vw, 138px" : undefined}
          />
        ) : <span className={`loja__result-symbol${paymentConfirmed ? " loja__result-symbol--paid" : ""}`}>
          <Icon name={paymentConfirmed ? "check" : "orders"} size={32} />
        </span>}
        <div>
          {storeName && <p className="loja__result-store">{storeName}</p>}
          <h1 ref={headingRef} tabIndex={-1} className="loja__result-title">{title}</h1>
          <p className="loja__result-code">Pedido #{code}</p>
        </div>
      </header>

      <div role="status">
        {paymentConfirmed ? (
          <p className="loja__result-text loja__result-text--ok">{paidWithCard ? "O pagamento com cartão foi aprovado." : "O pagamento via PIX foi aprovado."}</p>
        ) : !readTracking ? (
          <p className="loja__result-text">A loja ainda precisa aceitar o pedido.</p>
        ) : null}
      </div>

      {trackingUnavailable && !paymentConfirmed && (
        <div role="status" className="loja__result-notice">
          <p className="loja__result-text">{TRACKING_UNAVAILABLE_MESSAGE}</p>
          {chatLink && (
            <a href={chatLink} target="_blank" rel="noreferrer" className="loja__empty-menu-link">
              Falar com a loja no WhatsApp
            </a>
          )}
        </div>
      )}

      {pixKey && !cancelled && <PixKeyPayBox pix={pixKey} totalCents={totalCents} code={code} wide={wide} proofSent={proofSent} onSendProof={onSendProof} />}
      {readTracking && !trackingUnavailable && <OrderTrackingPanel read={readTracking} chatLink={chatLink} timeZone={timeZone} />}
      {summary && <Receipt summary={summary} />}
      <button type="button" onClick={onBack} className="loja__cta">
        Voltar ao cardápio
      </button>
      {!paymentConfirmed && !trackingUnavailable && (
        <button type="button" onClick={() => setCancelOpen(true)} className="loja__result-secondary">
          Cancelar pedido
        </button>
      )}

      {cancelSheet}
    </main>
  );
}
