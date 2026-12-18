import { describe, expect, it } from "vitest";
import { platformPaymentWarnings } from "../../src/lib/paymentsBoot";

describe("avisos de boot do Mercado Pago", () => {
  it("tudo configurado: nenhum aviso", () => {
    expect(platformPaymentWarnings({ ABACATEPAY_API_KEY: "k", ABACATEPAY_WEBHOOK_SECRET: "s", MP_WEBHOOK_SECRET: "s", MP_OAUTH_MODE: "real", PUBLIC_API_URL: "https://x" })).toEqual([]);
  });
  it("sem chave da AbacatePay, e OAuth real sem segredo nem endereço público: um aviso para cada", () => {
    const warnings = platformPaymentWarnings({ ABACATEPAY_API_KEY: " ", MP_OAUTH_MODE: "real" });
    expect(warnings).toHaveLength(3);
    expect(warnings.join("\n")).toMatch(/ABACATEPAY_API_KEY/);
    expect(warnings.join("\n")).toMatch(/MP_WEBHOOK_SECRET/);
    expect(warnings.join("\n")).toMatch(/PUBLIC_API_URL/);
  });
});
