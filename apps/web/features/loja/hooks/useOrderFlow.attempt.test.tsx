// S-05/C2: o "Finalizar pedido" manda a chave da tentativa; depois de uma queda de rede, reenviar o MESMO pedido reusa a chave
// (o servidor devolve o pedido já gravado); resposta definitiva encerra a tentativa.
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StorefrontGateway } from "@/core/gateways/StorefrontGateway";
import type { HttpResult } from "@/core/http/HttpClient";
import { StorefrontServicesProvider } from "@/core/services/StorefrontServices";
import type { CheckoutForm } from "../checkoutForm";
import { useOrderFlow } from "./useOrderFlow";

const form: CheckoutForm = { deliveryType: "BALCAO", customerName: "Maria", customerPhone: "21999999999", address: "", couponCode: "", paymentMethod: "DINHEIRO", changeFor: "", tipCents: 0 };
const cart = [{ productId: "p1", quantity: 1, additionalIds: [] }];
const network: HttpResult<never> = { ok: false, status: 503, error: "Não foi possível conectar ao servidor. Verifique sua internet e tente de novo." };
const placed = { ok: true as const, data: { orderId: "o1", code: "0042", token: "mco_x", totalCents: 3000 } };

function setup(results: Array<HttpResult<unknown>>) {
  const placeOrder = vi.fn();
  for (const result of results) placeOrder.mockResolvedValueOnce(result);
  const storefront = { getMenu: vi.fn(), getPaymentStatus: vi.fn(), cancelOrder: vi.fn(), placeOrder } as unknown as StorefrontGateway;
  const wrapper = ({ children }: { children: ReactNode }) => <StorefrontServicesProvider services={{ storefront }}>{children}</StorefrontServicesProvider>;
  const hook = renderHook(() => useOrderFlow("loja", vi.fn()), { wrapper });
  const send = (f: CheckoutForm = form) => act(async () => void (await hook.result.current.submit(f, cart, 3000)));
  const keyOf = (call: number) => (placeOrder.mock.calls[call][2] as { idempotencyKey?: string }).idempotencyKey;
  return { placeOrder, send, keyOf, result: () => hook.result.current };
}

describe("useOrderFlow: chave da tentativa (S-05/C2)", () => {
  afterEach(() => sessionStorage.clear());

  it("queda de rede e reenvio do mesmo pedido: a MESMA chave (o servidor devolve o pedido já gravado, sem duplicar)", async () => {
    const t = setup([network, placed]);
    await t.send();
    await t.send();
    expect(t.keyOf(0)).toMatch(/^vitrine-[0-9a-f]{32}$/);
    expect(t.keyOf(1)).toBe(t.keyOf(0));
  });

  it("depois do pedido criado, o próximo pedido ganha chave nova", async () => {
    const t = setup([placed, placed]);
    await t.send();
    await t.send();
    expect(t.keyOf(1)).not.toBe(t.keyOf(0));
  });

  it("recusa definitiva (ex.: loja fechada) encerra a tentativa; conteúdo diferente também ganha chave nova", async () => {
    const t = setup([{ ok: false, status: 409, error: "fechada", code: "STORE_CLOSED" }, network, placed]);
    await t.send();
    await t.send();
    expect(t.keyOf(1)).not.toBe(t.keyOf(0));
    await t.send({ ...form, customerName: "Maria Clara" });
    expect(t.keyOf(2)).not.toBe(t.keyOf(1));
  });

  it("P3: queda de rede e página recarregada (hook novo, memória vazia): reenviar o mesmo pedido reusa a chave guardada na aba", async () => {
    const antes = setup([network]);
    await antes.send();
    const depois = setup([placed, placed]);
    await depois.send();
    expect(depois.keyOf(0)).toBe(antes.keyOf(0));
    await depois.send(); // pedido confirmado: o próximo ganha chave nova
    expect(depois.keyOf(1)).not.toBe(depois.keyOf(0));
  });

  it("P14: aparelho sem internet não tenta enviar e avisa", async () => {
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const t = setup([placed]);
    await t.send();
    expect(t.placeOrder).not.toHaveBeenCalled();
    expect(t.result().error).toMatch(/Sem internet neste aparelho/);
    onLine.mockRestore();
  });
});
