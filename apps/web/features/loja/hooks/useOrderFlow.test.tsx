import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PaymentStatusResponse } from "@/core/domain/storefront";
import type { StorefrontGateway } from "@/core/gateways/StorefrontGateway";
import type { HttpResult } from "@/core/http/HttpClient";
import { StorefrontServicesProvider } from "@/core/services/StorefrontServices";
import type { CheckoutForm } from "../checkoutForm";
import { resumeKey } from "../pixResume";
import { CANCEL_UNAVAILABLE_MESSAGE, PAYMENT_POLL_MS, useOrderFlow } from "./useOrderFlow";

const form: CheckoutForm = {
  deliveryType: "BALCAO",
  customerName: "Maria",
  customerPhone: "21999999999",
  address: "",
  couponCode: "",
  paymentMethod: "PIX",
  changeFor: "",
  tipCents: 0,
};
const cart = [{ productId: "p1", quantity: 1, additionalIds: [] }];
const TOKEN = "mco_token-de-teste-do-pedido";

function ok<T>(data: T): HttpResult<T> {
  return { ok: true, data };
}

function setup(statuses: Array<HttpResult<PaymentStatusResponse>>, placeResult?: Awaited<ReturnType<StorefrontGateway["placeOrder"]>>) {
  const getPaymentStatus = vi.fn();
  statuses.forEach((s) => getPaymentStatus.mockResolvedValueOnce(s));
  // depois da lista, mantém o último (como um servidor estável)
  getPaymentStatus.mockResolvedValue(statuses[statuses.length - 1]);
  const storefront = {
    getMenu: vi.fn(),
    cancelOrder: vi.fn().mockResolvedValue(ok({})),
    getPaymentStatus,
    placeOrder: vi.fn().mockResolvedValue(
      placeResult ?? ok({ orderId: "o1", code: "0042", token: TOKEN, payment: { pixQrCode: "000201...", pixQrCodeBase64: null } }),
    ),
  } as unknown as StorefrontGateway;
  const onPlaced = vi.fn();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <StorefrontServicesProvider services={{ storefront }}>{children}</StorefrontServicesProvider>
  );
  const hook = renderHook(() => useOrderFlow("loja", onPlaced), { wrapper });
  return { ...hook, storefront, getPaymentStatus, onPlaced };
}

async function placePixOrder(result: ReturnType<typeof setup>) {
  await act(async () => {
    await result.result.current.submit(form, cart, 3000);
  });
}

describe("useOrderFlow: total final do cupom", () => {
  afterEach(() => sessionStorage.clear());
  const couponForm = { ...form, couponCode: "CASA" };
  const summary = { lines: ["1× Prato"], totalCents: 3000, paymentLabel: "PIX", deliveryLabel: "Retirada", address: null };

  it("usa o total do servidor no PIX, no histórico e no comprovante", async () => {
    const t = setup([], ok({
      orderId: "o1", code: "0042", totalCents: 2400, discountCents: 600,
      payment: { pixQrCode: "000201", pixQrCodeBase64: null },
    }));
    await act(async () => { await t.result.current.submit(couponForm, cart, 3000, summary); });
    expect(t.onPlaced).toHaveBeenCalledWith(expect.objectContaining({ totalCents: 2400 }));
    expect(t.result.current.placed?.summary).toMatchObject({ totalCents: 2400, discountCents: 600 });
    expect(JSON.parse(sessionStorage.getItem(resumeKey("loja"))!)).toMatchObject({ totalCents: 2400 });
  });

  it("respeita desconto integral e a ausência de cobrança", async () => {
    const t = setup([], ok({ orderId: "o1", code: "0042", totalCents: 0, discountCents: 3000 }));
    await act(async () => { await t.result.current.submit(couponForm, cart, 3000, summary); });
    expect(t.result.current.placed).toMatchObject({ totalCents: 0, pixData: null, summary: { paymentLabel: "Sem cobrança" } });
    expect(t.onPlaced).toHaveBeenCalledWith(expect.objectContaining({ totalCents: 0 }));
  });

  it("omite o total desconhecido e preserva o QR de um servidor anterior", async () => {
    const t = setup([], ok({ orderId: "o1", code: "0042", payment: { pixQrCode: "000201", pixQrCodeBase64: null } }));
    await act(async () => { await t.result.current.submit(couponForm, cart, 3000, summary); });
    expect(t.result.current.placed).toMatchObject({ totalCents: null, summary: { totalCents: null } });
    expect(t.onPlaced).toHaveBeenCalledWith(expect.objectContaining({ totalCents: null }));
    expect(JSON.parse(sessionStorage.getItem(resumeKey("loja"))!)).toMatchObject({ totalCents: null, pix: { pixQrCode: "000201" } });
  });
});

async function tick(ms = PAYMENT_POLL_MS) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe("useOrderFlow: acompanhamento do PIX (B15)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("PIX aprovado: confirma e para de consultar", async () => {
    const t = setup([ok({ awaitingPayment: false, orderStatus: "PENDENTE", paymentStatus: "APROVADO" })]);
    await placePixOrder(t);
    await tick();
    expect(t.result.current.placed?.paymentConfirmed).toBe(true);
    const calls = t.getPaymentStatus.mock.calls.length;
    await tick(PAYMENT_POLL_MS * 5);
    expect(t.getPaymentStatus.mock.calls.length).toBe(calls);
  });

  it("PIX expirado: mostra falha, NÃO confirma e para de consultar", async () => {
    const t = setup([ok({ awaitingPayment: false, orderStatus: "PENDENTE", paymentStatus: "EXPIRADO" })]);
    await placePixOrder(t);
    await tick();
    expect(t.result.current.placed?.paymentConfirmed).toBe(false);
    expect(t.result.current.placed?.paymentFailedMessage).toContain("PIX");
    const calls = t.getPaymentStatus.mock.calls.length;
    await tick(PAYMENT_POLL_MS * 5);
    expect(t.getPaymentStatus.mock.calls.length).toBe(calls);
  });

  it("pedido cancelado pela loja durante o PIX: falha com a mensagem do servidor", async () => {
    const t = setup([
      ok({ awaitingPayment: true, orderStatus: "PENDENTE", paymentStatus: "PENDENTE" }),
      ok({ awaitingPayment: false, orderStatus: "CANCELADO", paymentStatus: "PENDENTE", terminal: true, cancelReason: { customerMessage: "Item indisponível" } }),
    ]);
    await placePixOrder(t);
    await tick();
    expect(t.result.current.placed?.paymentFailedMessage).toBeNull();
    await tick();
    expect(t.result.current.placed?.paymentFailedMessage).toBe("Item indisponível");
    expect(t.result.current.placed?.paymentConfirmed).toBe(false);
  });

  it("continua consultando enquanto pendente e se recupera de uma falha de rede", async () => {
    const t = setup([
      ok({ awaitingPayment: true, orderStatus: "PENDENTE", paymentStatus: "PENDENTE" }),
      { ok: false, status: 0, error: "sem rede" },
      ok({ awaitingPayment: false, orderStatus: "PENDENTE", paymentStatus: "APROVADO" }),
    ]);
    await placePixOrder(t);
    await tick();
    await tick();
    expect(t.result.current.placed?.paymentConfirmed).toBe(false);
    await tick();
    expect(t.result.current.placed?.paymentConfirmed).toBe(true);
    expect(t.getPaymentStatus).toHaveBeenCalledTimes(3);
  });

  it("404 (NG-16: igual para pedido inexistente e token recusado): para de consultar, sem dizer que o pedido não existe nem que o pagamento falhou", async () => {
    const t = setup([{ ok: false, status: 404, error: "pedido não encontrado" }]);
    await placePixOrder(t);
    await tick();
    expect(t.result.current.placed?.trackingUnavailable).toBe(true);
    expect(t.result.current.placed?.paymentFailedMessage).toBeNull();
    expect(JSON.stringify(t.result.current.placed)).not.toMatch(/não encontr|não existe/i);
    await tick(PAYMENT_POLL_MS * 3);
    expect(t.getPaymentStatus).toHaveBeenCalledTimes(1);
  });

  it("não consulta nada para pagamento presencial (sem PIX)", async () => {
    const t = setup([ok({ awaitingPayment: false, paymentStatus: "APROVADO" })], ok({ orderId: "o2", code: "0043" }));
    await placePixOrder(t);
    await tick(PAYMENT_POLL_MS * 3);
    expect(t.getPaymentStatus).not.toHaveBeenCalled();
    expect(t.result.current.placed?.pixData).toBeNull();
  });

  it("ao desmontar, para de consultar", async () => {
    const t = setup([ok({ awaitingPayment: true, orderStatus: "PENDENTE", paymentStatus: "PENDENTE" })]);
    await placePixOrder(t);
    await tick();
    const calls = t.getPaymentStatus.mock.calls.length;
    t.unmount();
    await tick(PAYMENT_POLL_MS * 5);
    expect(t.getPaymentStatus.mock.calls.length).toBe(calls);
  });

  it("consulta lenta não empilha chamadas (uma por vez)", async () => {
    let resolveFirst: (value: HttpResult<PaymentStatusResponse>) => void = () => {};
    const t = setup([ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })]);
    t.getPaymentStatus.mockReset();
    t.getPaymentStatus.mockImplementationOnce(() => new Promise((resolve) => (resolveFirst = resolve)));
    t.getPaymentStatus.mockResolvedValue(ok({ awaitingPayment: true, paymentStatus: "PENDENTE" }));
    await placePixOrder(t);
    await tick();
    await tick(PAYMENT_POLL_MS * 4); // primeira consulta ainda "no ar"
    expect(t.getPaymentStatus).toHaveBeenCalledTimes(1);
    await act(async () => resolveFirst(ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })));
    await tick();
    expect(t.getPaymentStatus).toHaveBeenCalledTimes(2);
  });
});


describe("useOrderFlow: token do pedido (NG-16)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    sessionStorage.clear();
  });

  it("consulta o pagamento com o token que a API devolveu na criação", async () => {
    const t = setup([ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })]);
    await placePixOrder(t);
    await tick();
    expect(t.getPaymentStatus).toHaveBeenCalledWith("loja", "o1", TOKEN);
  });

  it("cancela com o token", async () => {
    const t = setup([ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })]);
    await placePixOrder(t);
    await act(async () => {
      await t.result.current.cancel();
    });
    expect(t.storefront.cancelOrder).toHaveBeenCalledWith("loja", "o1", TOKEN);
    expect(t.result.current.placed?.cancelled).toBe(true);
  });

  it("o token fica só em memória: não aparece no estado da tela, no histórico, nem em localStorage/sessionStorage", async () => {
    const t = setup([ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })]);
    await placePixOrder(t);
    expect(JSON.stringify(t.result.current.placed)).not.toContain(TOKEN);
    expect(JSON.stringify(t.onPlaced.mock.calls)).not.toContain(TOKEN);
    expect(JSON.stringify({ ...localStorage })).not.toContain(TOKEN);
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(TOKEN);
  });

  it("sem token na resposta (API antiga ou outro aparelho): não consulta, não cancela e avisa para falar com a loja", async () => {
    const t = setup([ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })], ok({ orderId: "o9", code: "0099", payment: { pixQrCode: "000201...", pixQrCodeBase64: null } }));
    await placePixOrder(t);
    expect(t.result.current.placed?.trackingUnavailable).toBe(true);
    await tick(PAYMENT_POLL_MS * 3);
    expect(t.getPaymentStatus).not.toHaveBeenCalled();
    await act(async () => {
      await t.result.current.cancel();
    });
    expect(t.storefront.cancelOrder).not.toHaveBeenCalled();
    expect(t.result.current.placed?.cancelled).toBe(false);
    expect(t.result.current.placed?.cancelError).toBe(CANCEL_UNAVAILABLE_MESSAGE);
  });

  it("cancelar com 404 não vira 'pedido não encontrado': pede para falar com a loja", async () => {
    const t = setup([ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })]);
    (t.storefront.cancelOrder as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: false, status: 404, error: "pedido não encontrado" });
    await placePixOrder(t);
    await act(async () => {
      await t.result.current.cancel();
    });
    expect(t.result.current.placed?.cancelError).toBe(CANCEL_UNAVAILABLE_MESSAGE);
    expect(t.result.current.placed?.cancelled).toBe(false);
  });

  it("cancelar recusado por outro motivo (loja já aceitou) mantém a mensagem do servidor", async () => {
    const t = setup([ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })]);
    (t.storefront.cancelOrder as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: false, status: 409, error: "A loja já aceitou o pedido." });
    await placePixOrder(t);
    await act(async () => {
      await t.result.current.cancel();
    });
    expect(t.result.current.placed?.cancelError).toBe("A loja já aceitou o pedido.");
  });
});


describe("useOrderFlow: confirmação ao recarregar durante o PIX (WEB-33)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const unload = () => {
    const event = new Event("beforeunload", { cancelable: true }) as BeforeUnloadEvent;
    window.dispatchEvent(event);
    return event;
  };

  it("com o PIX na tela, recarregar pede a confirmação padrão do navegador", async () => {
    const t = setup([ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })]);
    await placePixOrder(t);
    expect(unload().defaultPrevented).toBe(true);
  });

  it("também avisa quando o PIX está na tela mas sem acompanhamento (sem token): o QR se perde igual", async () => {
    const t = setup([ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })], ok({ orderId: "o9", code: "0099", payment: { pixQrCode: "000201...", pixQrCodeBase64: null } }));
    await placePixOrder(t);
    expect(unload().defaultPrevented).toBe(true);
  });

  it("sem pedido ou pedido presencial: nada a avisar", async () => {
    const t = setup([ok({ awaitingPayment: false, paymentStatus: "APROVADO" })], ok({ orderId: "o2", code: "0043" }));
    expect(unload().defaultPrevented).toBe(false);
    await placePixOrder(t);
    expect(unload().defaultPrevented).toBe(false);
  });

  it("sai quando o pagamento confirma", async () => {
    const t = setup([ok({ awaitingPayment: false, orderStatus: "PENDENTE", paymentStatus: "APROVADO" })]);
    await placePixOrder(t);
    expect(unload().defaultPrevented).toBe(true);
    await tick();
    expect(t.result.current.placed?.paymentConfirmed).toBe(true);
    expect(unload().defaultPrevented).toBe(false);
  });

  it("sai quando o PIX falha (expirado)", async () => {
    const t = setup([ok({ awaitingPayment: false, orderStatus: "PENDENTE", paymentStatus: "EXPIRADO", terminal: true })]);
    await placePixOrder(t);
    await tick();
    expect(t.result.current.placed?.paymentFailedMessage).toBeTruthy();
    expect(unload().defaultPrevented).toBe(false);
  });

  it("sai quando o pedido é cancelado", async () => {
    const t = setup([ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })]);
    await placePixOrder(t);
    await act(async () => {
      await t.result.current.cancel();
    });
    expect(unload().defaultPrevented).toBe(false);
  });

  it("ao desmontar o ouvinte é removido", async () => {
    const t = setup([ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })]);
    await placePixOrder(t);
    t.unmount();
    expect(unload().defaultPrevented).toBe(false);
  });
});


describe("useOrderFlow: voltar ao QR depois de recarregar (WEB-33b)", () => {
  const KEY = resumeKey("loja");
  const NOW = Date.now();
  const saved = (over: Record<string, unknown> = {}) =>
    sessionStorage.setItem(
      KEY,
      JSON.stringify({ v: 1, code: "0123", placedAt: NOW, totalCents: 4500, paymentMethod: "PIX", pix: { pixQrCode: "000201PIXCODE", pixQrCodeBase64: "QUJD" }, pixExpiresAt: NOW + 20 * 60_000, pixExpiryKnown: true, ...over }),
    );
  beforeEach(() => {
    sessionStorage.clear();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  });
  afterEach(() => {
    vi.useRealTimers();
    sessionStorage.clear();
  });

  it("depois de criar o pedido PIX guarda só o que pode: nada de token nem orderId", async () => {
    const t = setup([ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })]);
    await placePixOrder(t);
    const raw = sessionStorage.getItem(KEY) as string;
    expect(JSON.parse(raw)).toMatchObject({ code: "0042", totalCents: 3000, paymentMethod: "PIX" });
    expect(raw).not.toContain(TOKEN);
    expect(raw).not.toContain('"o1"');
    expect(localStorage.length).toBe(0);
  });

  it("usa o prazo que a API devolveu (expiresAt)", async () => {
    const expiresAt = new Date(NOW + 10 * 60_000).toISOString();
    const t = setup(
      [ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })],
      ok({ orderId: "o1", code: "0042", token: TOKEN, payment: { pixQrCode: "000201...", pixQrCodeBase64: null, expiresAt } }),
    );
    await placePixOrder(t);
    expect(JSON.parse(sessionStorage.getItem(KEY) as string).pixExpiresAt).toBe(Date.parse(expiresAt));
  });

  it("sem expiresAt da API, a chave guarda o prazo de reserva marcado como não informado", async () => {
    const t = setup([ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })]);
    await placePixOrder(t);
    expect(JSON.parse(sessionStorage.getItem(KEY) as string).pixExpiryKnown).toBe(false);
  });

  it("pedido em dinheiro não guarda nada", async () => {
    const t = setup([ok({ awaitingPayment: false, paymentStatus: "APROVADO" })], ok({ orderId: "o2", code: "0043", token: TOKEN }));
    await placePixOrder(t);
    expect(sessionStorage.length).toBe(0);
  });

  it("UI-V-20: recarregar com PIX válido volta ao QR, sem acompanhar, sem cancelar e sem consultar a API", async () => {
    saved();
    const t = setup([ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })]);
    await act(async () => {});
    expect(t.result.current.placed).toMatchObject({ code: "0123", resume: "valid", trackingUnavailable: true, paymentConfirmed: false });
    expect(t.result.current.placed?.pixData).toEqual({ pixQrCode: "000201PIXCODE", pixQrCodeBase64: "QUJD" });
    expect(t.result.current.placed?.pixExpiresAt).toBe(NOW + 20 * 60_000);
    await tick(PAYMENT_POLL_MS * 4);
    expect(t.getPaymentStatus).not.toHaveBeenCalled();
    await act(async () => {
      await t.result.current.cancel();
    });
    expect(t.storefront.cancelOrder).not.toHaveBeenCalled();
    expect(JSON.stringify(t.result.current.placed)).not.toMatch(/não encontr|não existe/i);
  });

  it("prazo vindo do servidor aparece na tela recuperada; prazo só de reserva NÃO (hora inventada)", async () => {
    saved();
    const known = setup([ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })]);
    await act(async () => {});
    expect(known.result.current.placed?.pixExpiresAt).toBe(NOW + 20 * 60_000);
    known.unmount();

    saved({ pixExpiryKnown: false });
    const reserve = setup([ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })]);
    await act(async () => {});
    expect(reserve.result.current.placed?.resume).toBe("valid"); // o QR continua à mostra
    expect(reserve.result.current.placed?.pixExpiresAt).toBeNull(); // mas sem hora
    expect(reserve.result.current.pendingPix?.expiresAt).toBe(NOW + 20 * 60_000); // o prazo de reserva só decide esconder o QR
  });

  it("na tela recuperada recarregar de novo é seguro: sem aviso do navegador", async () => {
    saved();
    const t = setup([ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })]);
    await act(async () => {});
    const event = new Event("beforeunload", { cancelable: true }) as BeforeUnloadEvent;
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it("A2: o total a pagar volta junto da retomada (e o do pedido recém-feito fica no estado)", async () => {
    saved({ totalCents: 4500 });
    const t = setup([ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })]);
    await act(async () => {});
    expect(t.result.current.placed?.totalCents).toBe(4500);
    t.unmount();
    sessionStorage.clear();
    const live = setup([ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })]);
    await placePixOrder(live);
    expect(live.result.current.placed?.totalCents).toBe(3000);
  });

  it("UI-V-21: recarregar com PIX vencido mostra 'venceu' (sem QR) e apaga a chave", async () => {
    saved({ placedAt: NOW - 3_600_000, pixExpiresAt: NOW - 1000 });
    const t = setup([ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })]);
    await act(async () => {});
    expect(t.result.current.placed).toMatchObject({ code: "0123", resume: "expired", pixData: null });
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it("UI-V-28: chave adulterada é descartada inteira e a tela cai no cardápio normal", async () => {
    saved({ paymentMethod: "BOLETO" });
    const t = setup([ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })]);
    await act(async () => {});
    expect(t.result.current.placed).toBeNull();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it("UI-V-26: sem chave (outra aba) não há retomada", async () => {
    const t = setup([ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })]);
    await act(async () => {});
    expect(t.result.current.placed).toBeNull();
  });

  it("UI-V-22: pagamento confirmado apaga a chave", async () => {
    const t = setup([ok({ awaitingPayment: false, orderStatus: "PENDENTE", paymentStatus: "APROVADO" })]);
    await placePixOrder(t);
    expect(sessionStorage.getItem(KEY)).not.toBeNull();
    await tick();
    expect(t.result.current.placed?.paymentConfirmed).toBe(true);
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it("UI-V-22: PIX que falhou/expirou apaga a chave", async () => {
    const t = setup([ok({ awaitingPayment: false, orderStatus: "PENDENTE", paymentStatus: "EXPIRADO", terminal: true })]);
    await placePixOrder(t);
    await tick();
    expect(t.result.current.placed?.paymentFailedMessage).toBeTruthy();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it("UI-V-22: cancelar apaga a chave", async () => {
    const t = setup([ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })]);
    await placePixOrder(t);
    await act(async () => {
      await t.result.current.cancel();
    });
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it("'Voltar ao cardápio' da tela do pedido recém-feito MANTÉM a chave (recarregar ainda volta ao QR)", async () => {
    const t = setup([ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })]);
    await placePixOrder(t);
    act(() => t.result.current.back());
    expect(sessionStorage.getItem(KEY)).not.toBeNull();
    expect(t.result.current.pendingPix?.code).toBe("0042");
  });

  it("'Voltar ao cardápio' da tela RECUPERADA dispensa a retomada e apaga a chave", async () => {
    saved();
    const t = setup([ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })]);
    await act(async () => {});
    act(() => t.result.current.back());
    expect(sessionStorage.getItem(KEY)).toBeNull();
    expect(t.result.current.pendingPix).toBeNull();
    expect(t.result.current.placed).toBeNull();
  });

  it("varredura: nenhum token nem orderId em sessionStorage, localStorage nem no estado devolvido", async () => {
    const t = setup([ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })]);
    await placePixOrder(t);
    // o orderId existe só na memória da tela (precisa dele para consultar); fora dela, nunca
    const outside = JSON.stringify({ ...sessionStorage, ...localStorage, pending: t.result.current.pendingPix });
    expect(outside).not.toMatch(/"o1"|orderId/);
    expect(outside).not.toContain(TOKEN);
    expect(JSON.stringify(t.result.current.placed)).not.toContain(TOKEN);
  });
});

describe("useOrderFlow: cartão de crédito pelo site", () => {
  afterEach(() => {
    sessionStorage.clear();
    vi.useRealTimers();
  });
  const cardForm: CheckoutForm = { ...form, paymentMethod: "CREDITO", payOnline: true };
  const cardPlaced = ok({ orderId: "o9", code: "0099", token: TOKEN, totalCents: 4590, payment: { kind: "CARD" as const, publicKey: "TEST-pk", amountCents: 4590, expiresAt: null } });
  const cardInput = { token: "tok_1", paymentMethodId: "visa", issuerId: "25", installments: 1, payer: { email: "a@b.co" } };

  function cardSetup(pay: HttpResult<{ result: "APPROVED" | "PENDING" }>, statuses: Array<HttpResult<PaymentStatusResponse>> = [ok({ awaitingPayment: true, paymentStatus: "PENDENTE" })]) {
    const result = setup(statuses, cardPlaced);
    const payOrderWithCard = vi.fn().mockResolvedValue(pay);
    (result.storefront as unknown as { payOrderWithCard: typeof payOrderWithCard }).payOrderWithCard = payOrderWithCard;
    return { ...result, payOrderWithCard };
  }

  it("pedido de cartão guarda a chave pública e não vira PIX; aprovado confirma o pagamento", async () => {
    const result = cardSetup(ok({ result: "APPROVED" }));
    await act(async () => {
      await result.result.current.submit(cardForm, cart, 4590);
    });
    expect(result.storefront.placeOrder).toHaveBeenCalledWith("loja", expect.objectContaining({ paymentMethod: "CREDITO", payOnline: true }), expect.anything());
    expect(result.result.current.placed).toMatchObject({ card: { publicKey: "TEST-pk", amountCents: 4590 }, pixData: null, paymentConfirmed: false });
    let outcome;
    await act(async () => {
      outcome = await result.result.current.payCard(cardInput);
    });
    expect(outcome).toEqual({ error: null });
    expect(result.payOrderWithCard).toHaveBeenCalledWith("loja", "o9", TOKEN, expect.objectContaining({ ...cardInput, attemptId: expect.stringMatching(/^[0-9a-f-]{36}$/) }));
    expect(result.result.current.placed?.paymentConfirmed).toBe(true);
  });

  it("recusado: devolve a frase e as tentativas restantes, o pedido continua aguardando", async () => {
    const result = cardSetup({ ok: false, status: 402, code: "CARD_REJECTED", error: "O banco recusou o pagamento.", details: { attemptsLeft: 3 } });
    await act(async () => {
      await result.result.current.submit(cardForm, cart, 4590);
    });
    let outcome;
    await act(async () => {
      outcome = await result.result.current.payCard(cardInput);
    });
    expect(outcome).toEqual({ error: "O banco recusou o pagamento.", attemptsLeft: 3 });
    expect(result.result.current.placed).toMatchObject({ paymentConfirmed: false, paymentFailedMessage: null, cardProcessing: false });
  });

  it("em análise: acompanha o status até aprovar", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const result = cardSetup(ok({ result: "PENDING" }), [ok({ awaitingPayment: false, paymentStatus: "APROVADO", paymentKind: "CARD" })]);
    await act(async () => {
      await result.result.current.submit(cardForm, cart, 4590);
    });
    expect(result.getPaymentStatus).not.toHaveBeenCalled(); // antes de pagar não há o que consultar
    await act(async () => {
      await result.result.current.payCard(cardInput);
    });
    expect(result.result.current.placed?.cardProcessing).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PAYMENT_POLL_MS + 10);
    });
    expect(result.result.current.placed?.paymentConfirmed).toBe(true);
  });

  it("pedido que não aceita mais pagamento vira falha na tela", async () => {
    const result = cardSetup({ ok: false, status: 409, code: "ORDER_NOT_PAYABLE", error: "Este pedido não está mais aguardando pagamento." });
    await act(async () => {
      await result.result.current.submit(cardForm, cart, 4590);
    });
    await act(async () => {
      await result.result.current.payCard(cardInput);
    });
    expect(result.result.current.placed?.paymentFailedMessage).toBe("Este pedido não está mais aguardando pagamento.");
  });
});
