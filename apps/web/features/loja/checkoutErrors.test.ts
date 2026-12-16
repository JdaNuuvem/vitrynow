import { describe, expect, it } from "vitest";
import { checkoutErrorText, isCouponError } from "./checkoutErrors";

describe("erros do checkout (A28)", () => {
  it("cupom pelo código quando houver; sem código, pelo texto (como antes)", () => {
    expect(isCouponError("Este cupom expirou.", "COUPON_EXPIRED")).toBe(true);
    expect(isCouponError("Esse cupom acabou.", "COUPON_EXHAUSTED")).toBe(true);
    expect(isCouponError("O cupom não vale com retirada", "STORE_CLOSED")).toBe(false); // código de outra coisa manda
    expect(isCouponError("Este cupom não existe ou não vale nesta loja.", null)).toBe(true);
    expect(isCouponError("Loja fechada", null)).toBe(false);
    expect(isCouponError(null, "COUPON_EXPIRED")).toBe(false);
  });
  it("troca o nome técnico do campo pelo nome em português", () => {
    expect(checkoutErrorText("customerPhone: Telefone inválido")).toBe("Telefone: Telefone inválido");
    expect(checkoutErrorText("address.street: obrigatório")).toBe("Endereço: obrigatório");
    expect(checkoutErrorText("fooBar: algo errado")).toBe("algo errado");
    expect(checkoutErrorText("A loja está fechada.")).toBe("A loja está fechada.");
    expect(checkoutErrorText(null)).toBeNull();
  });
});
