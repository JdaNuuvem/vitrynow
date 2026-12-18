import { useEffect, useId, useRef, useState } from "react";
import type { CardPayment, CardPaymentRequest } from "@/core/domain/storefront";
import { CARD_MAX_INSTALLMENTS } from "@meucardapio/shared-types";
import { formatCents } from "@/shared/format/money";
import { Icon } from "@/shared/icons/Icon";
import type { CardAttemptOutcome } from "../hooks/useOrderFlow";
import { loadMercadoPago, toIdentification, unwrapFormData, type CardBrickController, type CardBrickFormData } from "../mercadoPagoSdk";
import { Sheet } from "./Sheet";
import "../purchase-flow.css";

export const CARD_LOAD_ERROR = "Não foi possível abrir o pagamento com cartão. Confira a internet e tente de novo, ou cancele e escolha outra forma de pagamento.";
export const CARD_PROCESSING_MESSAGE = "Estamos confirmando o pagamento com o banco. Não feche esta página.";

// Cartão de crédito pelo site (tela NOVA, depois de criar o pedido): o formulário é o do Mercado Pago (Card Payment Brick), com a
// chave pública da loja. O pedido já existe e aguarda o pagamento; recusado, o cliente tenta outro cartão ou cancela.
export function CardPaymentScreen({
  code,
  card,
  storeName = null,
  processing = false,
  cancelError = null,
  onPay,
  onCancel,
}: {
  code: string;
  card: CardPayment;
  storeName?: string | null;
  /** Em análise no provedor: espera o status (sem formulário). */
  processing?: boolean;
  cancelError?: string | null;
  onPay: (input: Omit<CardPaymentRequest, "attemptId">) => Promise<CardAttemptOutcome>;
  onCancel: () => void | Promise<void>;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const containerId = `cartao-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [round, setRound] = useState(0); // novo formulário a cada recusa (o Brick não volta sozinho ao estado inicial)
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const payRef = useRef(onPay);
  payRef.current = onPay;

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  useEffect(() => {
    if (processing) return;
    let controller: CardBrickController | null = null;
    let disposed = false;
    setReady(false);
    setLoadError(false);
    loadMercadoPago()
      .then(async (MercadoPago) => {
        if (disposed) return;
        const mp = new MercadoPago(card.publicKey, { locale: "pt-BR" });
        const created = await mp.bricks().create("cardPayment", containerId, {
          initialization: { amount: card.amountCents / 100 },
          customization: {
            paymentMethods: { types: { excluded: ["debit_card", "prepaid_card"] }, maxInstallments: CARD_MAX_INSTALLMENTS },
            visual: { hideFormTitle: true, style: { theme: "default" } },
          },
          callbacks: {
            onReady: () => {
              if (!disposed) setReady(true);
            },
            onSubmit: async (raw) => {
              const data: CardBrickFormData = unwrapFormData(raw);
              const identification = toIdentification(data.payer?.identification);
              const outcome = await payRef.current({
                token: data.token,
                paymentMethodId: data.payment_method_id,
                issuerId: data.issuer_id ?? null,
                installments: Number(data.installments) || 1,
                payer: { email: data.payer?.email ?? "", ...(identification ? { identification } : {}) },
              });
              if (disposed || !outcome.error) return;
              const left = outcome.attemptsLeft;
              setMessage(left !== undefined && left <= 2 ? `${outcome.error} Tentativas restantes: ${left}.` : outcome.error);
              setRound((value) => value + 1);
            },
            onError: () => {
              // Erros de digitação o próprio formulário mostra; aqui só falha de carregamento sem formulário na tela.
            },
          },
        });
        if (disposed) created.unmount();
        else controller = created;
      })
      .catch(() => {
        if (!disposed) setLoadError(true);
      });
    return () => {
      disposed = true;
      controller?.unmount();
    };
  }, [card.publicKey, card.amountCents, containerId, round, processing]);

  async function confirmCancel() {
    setCancelling(true);
    try {
      await onCancel();
    } finally {
      setCancelling(false);
    }
  }

  return (
    <main className="loja__result menu-result">
      <header className="menu-result__payment-heading">
        {storeName && <p className="loja__result-store">{storeName}</p>}
        <h1 ref={headingRef} tabIndex={-1} className="loja__result-title">
          Pagar com cartão de crédito
        </h1>
        <p className="loja__result-code">Pedido #{code}</p>
      </header>
      <p className="loja__result-total">Total a pagar: {formatCents(card.amountCents)}</p>

      {processing ? (
        <div role="status" className="loja__result-notice">
          <p className="loja__result-text">{CARD_PROCESSING_MESSAGE}</p>
        </div>
      ) : (
        <>
          <p className="loja__result-warning">Não feche esta página antes de pagar.</p>
          {message && (
            <div role="alert" className="loja__error-summary">
              <p>{message}</p>
            </div>
          )}
          {loadError ? (
            <div role="alert" className="loja__error-summary">
              <p>{CARD_LOAD_ERROR}</p>
              <button type="button" className="loja__retry" onClick={() => setRound((value) => value + 1)}>
                Tentar novamente
              </button>
            </div>
          ) : (
            !ready && <p className="loja__result-hint" role="status">Carregando o pagamento seguro…</p>
          )}
          <div id={containerId} key={round} />
          <p className="loja__result-hint">
            <Icon name="wallet" size={16} /> Os dados do cartão vão direto para o Mercado Pago; a loja não vê o número do cartão.
          </p>
          <button type="button" onClick={() => setCancelOpen(true)} className="loja__result-secondary">
            Cancelar pedido
          </button>
        </>
      )}

      {cancelOpen && (
        <Sheet title="Cancelar este pedido?" onClose={() => setCancelOpen(false)}>
          <p className="loja__result-text">O pedido será cancelado e a loja será avisada.</p>
          {cancelError && (
            <div role="alert" className="loja__error-summary">
              <p>{cancelError}</p>
            </div>
          )}
          <button type="button" onClick={confirmCancel} disabled={cancelling} className="loja__cta loja__cta--danger loja__cta--spaced">
            {cancelling ? "Cancelando…" : "Cancelar pedido"}
          </button>
          <button type="button" onClick={() => setCancelOpen(false)} className="loja__result-secondary">
            Voltar ao pagamento
          </button>
        </Sheet>
      )}
    </main>
  );
}
