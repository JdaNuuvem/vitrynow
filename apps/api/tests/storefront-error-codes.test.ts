// A28: erros do pedido público (validação, mínimo, cupom, troco) voltam com `code` estável do catálogo, sem mudar a mensagem.
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { errorMessages } from "../../../packages/shared-types/src/errorMessages";
import { resetLimits } from "../src/lib/slidingLimit";
import { makeApp, registerStore, resetDb } from "./helpers";

const json = (r: { body: string }) => JSON.parse(r.body);

describe("A28 — códigos dos erros do pedido público", () => {
  let app: ReturnType<typeof makeApp>;
  beforeEach(async () => {
    resetLimits();
    app = makeApp();
    await app.ready();
  });
  afterEach(async () => {
    await app.close();
    await resetDb();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("validação, mínimo da loja, cupom (inexistente, expirado, mínimo) e troco", async () => {
    const { cookie, response } = await registerStore(app);
    const store = json(response).store as { id: string; slug: string };
    const cat = json(await app.inject({ method: "POST", url: "/api/catalog/categories", headers: { cookie: cookie! }, payload: { name: "C" } })).category.id;
    const productId = json(await app.inject({ method: "POST", url: "/api/catalog/products", headers: { cookie: cookie! }, payload: { categoryId: cat, name: "P", priceCents: 1000 } })).product.id as string;
    const pedir = (extra: Record<string, unknown> = {}) =>
      app.inject({ method: "POST", url: `/stores/${store.slug}/orders`, payload: { type: "BALCAO", paymentMethod: "DINHEIRO", items: [{ productId, quantity: 1 }], ...extra } });
    const expectCode = async (res: Awaited<ReturnType<typeof pedir>>, code: string, message?: string) => {
      expect(res.statusCode, res.body).toBe(400);
      expect(json(res).code).toBe(code);
      expect(errorMessages).toHaveProperty(code);
      if (message) expect(json(res).error).toBe(message);
    };

    const invalid = await pedir({ items: [] });
    await expectCode(invalid, "VALIDATION_ERROR");
    expect(typeof json(invalid).error).toBe("object"); // o detalhe por campo continua igual

    await expectCode(await pedir({ couponCode: "NAOEXISTE" }), "COUPON_INVALID", "Este cupom não existe ou não vale nesta loja.");
    await prisma.coupon.create({ data: { storeId: store.id, code: "VELHO", discountType: "FIXED", discountValue: 100, expiresAt: new Date(Date.now() - 60_000) } });
    await expectCode(await pedir({ couponCode: "VELHO" }), "COUPON_EXPIRED", "Este cupom expirou.");
    await prisma.coupon.create({ data: { storeId: store.id, code: "GRANDE", discountType: "FIXED", discountValue: 100, minOrderCents: 5000 } });
    await expectCode(await pedir({ couponCode: "GRANDE" }), "COUPON_MIN_ORDER");

    await expectCode(await pedir({ paymentMethod: "CARTAO", changeForCents: 5000 }), "CHANGE_ONLY_CASH", "Troco só vale para pagamento em dinheiro.");
    await expectCode(await pedir({ changeForCents: 500 }), "CHANGE_TOO_LOW", "O valor para troco precisa cobrir o total do pedido.");

    await prisma.store.update({ where: { id: store.id }, data: { minOrderCents: 5000 } });
    await expectCode(await pedir(), "MIN_ORDER");
  });
});
