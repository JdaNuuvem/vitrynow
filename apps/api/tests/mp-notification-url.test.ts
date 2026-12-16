import { afterEach, describe, expect, it, vi } from "vitest";

// A3: toda cobrança PIX leva a `notification_url` do nosso webhook; a da loja com a dica `?store=` que o webhook espera.
const created: Array<Record<string, unknown>> = [];
vi.mock("mercadopago", () => ({
  MercadoPagoConfig: class {},
  PaymentRefund: class {},
  Payment: class {
    async create({ body }: { body: Record<string, unknown> }) {
      created.push(body);
      return { id: 123, status: "pending", point_of_interaction: { transaction_data: { qr_code: "000201x", qr_code_base64: "eA==" } } };
    }
  },
}));

const { mercadoPagoGateway, paymentNotificationUrl } = await import("../src/lib/mercadopago");

const charge = { orderId: "pedido-1", amountCents: 4500, description: "Pedido #1", payerEmail: "c@x.local" };

describe("notification_url do Mercado Pago (A3)", () => {
  afterEach(() => {
    created.length = 0;
    delete process.env.PUBLIC_API_URL;
  });

  it("monta o endereço do webhook com a dica ?store= no formato que o webhook aceita", () => {
    const url = paymentNotificationUrl("cmloja0000000000000000001", "https://api.vitry.app/");
    expect(url).toBe("https://api.vitry.app/api/payments/webhook?store=cmloja0000000000000000001");
    const hint = new URL(url!).searchParams.get("store");
    expect(hint).toMatch(/^[a-z0-9]{10,40}$/i); // mesma regex de payments.module
    expect(paymentNotificationUrl(undefined, "https://api.vitry.app")).toBe("https://api.vitry.app/api/payments/webhook");
  });

  it("sem PUBLIC_API_URL https não manda endereço (o MP recusa http/localhost)", () => {
    expect(paymentNotificationUrl("loja123456789", undefined)).toBeUndefined();
    expect(paymentNotificationUrl("loja123456789", "http://localhost:3333")).toBeUndefined();
  });

  it("a cobrança envia notification_url ao provedor (da loja quando informada; da plataforma por padrão)", async () => {
    process.env.PUBLIC_API_URL = "https://api.vitry.app";
    const gateway = mercadoPagoGateway("token");
    await gateway.createPixPayment({ ...charge, notificationUrl: paymentNotificationUrl("loja123456789") });
    await gateway.createPixPayment(charge);
    expect(created[0].notification_url).toBe("https://api.vitry.app/api/payments/webhook?store=loja123456789");
    expect(created[1].notification_url).toBe("https://api.vitry.app/api/payments/webhook");
  });

  it("sem endereço público a cobrança segue sem o campo", async () => {
    await mercadoPagoGateway("token").createPixPayment(charge);
    expect(created[0]).not.toHaveProperty("notification_url");
  });
});
