import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetMercadoPagoLoader, type CardBrickFormData } from "../mercadoPagoSdk";
import { CARD_LOAD_ERROR, CARD_PROCESSING_MESSAGE, CardPaymentScreen } from "./CardPaymentScreen";

// SDK do Mercado Pago falso: guarda as configurações de cada formulário criado para o teste "enviar" o cartão.
type Settings = { initialization: { amount: number }; customization: Record<string, unknown>; callbacks: { onReady: () => void; onSubmit: (d: CardBrickFormData) => Promise<void> } };
const created: Array<{ publicKey: string; container: string; settings: Settings; unmount: ReturnType<typeof vi.fn> }> = [];

function installSdk() {
  window.MercadoPago = class {
    constructor(private readonly key: string) {}
    bricks() {
      return {
        create: async (_kind: string, container: string, settings: Settings) => {
          const unmount = vi.fn();
          created.push({ publicKey: this.key, container, settings, unmount });
          settings.callbacks.onReady();
          return { unmount };
        },
      };
    }
  } as unknown as Window["MercadoPago"];
}

const card = { kind: "CARD" as const, publicKey: "TEST-public-loja", amountCents: 4590, expiresAt: null };
const formData: CardBrickFormData = {
  token: "tok_123456789",
  issuer_id: "25",
  payment_method_id: "visa",
  installments: 2,
  payer: { email: "ana@example.com", identification: { type: "CPF", number: "123.456.789-09" } },
};

describe("CardPaymentScreen", () => {
  beforeEach(() => {
    created.length = 0;
    resetMercadoPagoLoader();
    installSdk();
  });
  afterEach(() => {
    delete window.MercadoPago;
  });

  it("abre o formulário do Mercado Pago com a chave pública da loja e o valor do pedido, só crédito", async () => {
    render(<CardPaymentScreen code="0042" card={card} onPay={vi.fn()} onCancel={vi.fn()} />);
    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0].publicKey).toBe("TEST-public-loja");
    expect(created[0].settings.initialization.amount).toBe(45.9);
    expect(created[0].settings.customization).toMatchObject({ paymentMethods: { types: { excluded: ["debit_card", "prepaid_card"] } } });
    expect(screen.getByRole("heading", { name: "Pagar com cartão de crédito" })).toBeInTheDocument();
    expect(screen.getByText("Total a pagar: R$ 45,90")).toBeInTheDocument();
  });

  it("envia só o token e os dados do formulário (documento só com dígitos)", async () => {
    const onPay = vi.fn().mockResolvedValue({ error: null });
    render(<CardPaymentScreen code="0042" card={card} onPay={onPay} onCancel={vi.fn()} />);
    await waitFor(() => expect(created).toHaveLength(1));
    await act(() => created[0].settings.callbacks.onSubmit(formData));
    expect(onPay).toHaveBeenCalledWith({
      token: "tok_123456789",
      paymentMethodId: "visa",
      issuerId: "25",
      installments: 2,
      payer: { email: "ana@example.com", identification: { type: "CPF", number: "12345678909" } },
    });
  });

  it("recusado: mostra a frase e abre um formulário novo para outro cartão", async () => {
    const onPay = vi.fn().mockResolvedValue({ error: "O cartão não tem limite suficiente. Use outro cartão ou pague com Pix.", attemptsLeft: 2 });
    render(<CardPaymentScreen code="0042" card={card} onPay={onPay} onCancel={vi.fn()} />);
    await waitFor(() => expect(created).toHaveLength(1));
    await act(() => created[0].settings.callbacks.onSubmit(formData));
    expect(await screen.findByRole("alert")).toHaveTextContent("O cartão não tem limite suficiente. Use outro cartão ou pague com Pix. Tentativas restantes: 2.");
    await waitFor(() => expect(created).toHaveLength(2));
    expect(created[0].unmount).toHaveBeenCalled();
  });

  it("em análise: sem formulário, só o aviso de espera", () => {
    render(<CardPaymentScreen code="0042" card={card} processing onPay={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByText(CARD_PROCESSING_MESSAGE)).toBeInTheDocument();
    expect(created).toHaveLength(0);
  });

  it("SDK não carrega: avisa e deixa tentar de novo", async () => {
    delete window.MercadoPago;
    const append = vi.spyOn(document.head, "appendChild").mockImplementation((node) => {
      queueMicrotask(() => (node as HTMLScriptElement).onerror?.(new Event("error")));
      return node;
    });
    render(<CardPaymentScreen code="0042" card={card} onPay={vi.fn()} onCancel={vi.fn()} />);
    expect(await screen.findByText(CARD_LOAD_ERROR)).toBeInTheDocument();
    append.mockRestore();
    installSdk();
    await userEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    await waitFor(() => expect(created).toHaveLength(1));
  });

  it("cancelar pede confirmação numa folha", async () => {
    const onCancel = vi.fn();
    render(<CardPaymentScreen code="0042" card={card} onPay={vi.fn()} onCancel={onCancel} />);
    await userEvent.click(screen.getByRole("button", { name: "Cancelar pedido" }));
    const buttons = screen.getAllByRole("button", { name: "Cancelar pedido" });
    await userEvent.click(buttons[buttons.length - 1]);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
