// Pix pela CHAVE da loja (sem Mercado Pago): o cliente recebe o "copia e cola" com o valor e o código do pedido; o pedido já vai
// para a cozinha; a equipe confirma o dinheiro no pedido ("Pix recebido"). Com Mercado Pago conectado, a cobrança automática vence.
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { crc16 } from "@meucardapio/shared-types";
import { FakePixGateway } from "../src/modules/storePayments/gateway";
import { connectPixAccount, makeApp, registerStore, resetDb } from "./helpers";

const json = (r: { body: string }) => JSON.parse(r.body);
const PIX = { type: "PHONE", key: "(21) 99876-5432", receiverName: "Loja do Teste", city: "Niterói" };

describe("Pix pela chave da loja", () => {
  let app: ReturnType<typeof makeApp>;
  beforeEach(async () => {
    FakePixGateway.reset();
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

  let seq = 0;
  async function loja(opts: { key?: boolean; gateway?: boolean } = {}) {
    seq += 1;
    const { cookie, response } = await registerStore(app, { slug: `chave-${seq}-${Date.now() % 100000}`, code: `CH${seq}`, pix: false });
    const { id: storeId, slug } = json(response).store as { id: string; slug: string };
    const category = json(await app.inject({ method: "POST", url: "/api/catalog/categories", headers: { cookie: cookie! }, payload: { name: "X" } })).category.id;
    const productId = json(await app.inject({ method: "POST", url: "/api/catalog/products", headers: { cookie: cookie! }, payload: { categoryId: category, name: "P", priceCents: 4719 } })).product.id as string;
    if (opts.key !== false) expect((await app.inject({ method: "POST", url: "/api/store/profile", headers: { cookie: cookie! }, payload: { pix: PIX } })).statusCode).toBe(200);
    if (opts.gateway) await connectPixAccount(storeId);
    return { cookie: cookie!, storeId, slug, productId };
  }
  type Loja = Awaited<ReturnType<typeof loja>>;
  const pedidoPix = (l: Loja) =>
    app.inject({ method: "POST", url: `/stores/${l.slug}/orders`, payload: { type: "BALCAO", items: [{ productId: l.productId, quantity: 1 }], paymentMethod: "PIX" } });
  const menu = async (l: Loja) => json(await app.inject({ method: "GET", url: `/stores/${l.slug}/menu` })).store.payment;

  it("sem Mercado Pago e sem chave: o cardápio não oferece Pix e o pedido Pix é recusado", async () => {
    const l = await loja({ key: false });
    expect(await menu(l)).toEqual({ pixAvailable: false, pixMode: null });
    const res = await pedidoPix(l);
    expect(res.statusCode).toBe(409);
    expect(json(res).code).toBe("PIX_UNAVAILABLE");
  });

  it("com a chave: o cardápio oferece Pix; o pedido sai com o copia e cola (valor + código), sem cobrança no provedor, e já vai para a cozinha", async () => {
    const l = await loja();
    expect(await menu(l)).toEqual({ pixAvailable: true, pixMode: "KEY" });
    const res = await pedidoPix(l);
    expect(res.statusCode, res.body).toBe(201);
    const body = json(res);
    expect(body.payment.kind).toBe("PIX_KEY");
    expect(body.payment.pixQrCodeBase64).toBeNull();
    const code: string = body.payment.pixQrCode;
    expect(code).toContain("0014br.gov.bcb.pix0114+5521998765432");
    expect(code).toContain("540547.19");
    expect(code).toContain("5913Loja do Teste");
    expect(code).toContain("6007Niteroi");
    expect(code).toContain(`05${String(body.code.replace(/[^A-Za-z0-9]/g, "").length).padStart(2, "0")}${body.code.replace(/[^A-Za-z0-9]/g, "")}`);
    expect(crc16(code.slice(0, -4))).toBe(code.slice(-4));

    const order = await prisma.order.findUniqueOrThrow({ where: { id: body.orderId }, include: { payment: true } });
    expect(order.paymentMethod).toBe("PIX");
    expect(order.awaitingPayment).toBe(false); // aparece no quadro de pedidos na hora
    expect(order.payment).toBeNull();
    expect(order.paidAt).toBeNull();
  });

  it("aviso 'O Pix não aparece para o cliente' some quando a loja cadastra a chave", async () => {
    const l = await loja({ key: false });
    const ids = async () => json(await app.inject({ method: "GET", url: "/api/setup-check", headers: { cookie: l.cookie } })).issues.map((i: { id: string }) => i.id);
    expect(await ids()).toContain("PIX_NOT_CONNECTED");
    await app.inject({ method: "POST", url: "/api/store/profile", headers: { cookie: l.cookie }, payload: { pix: PIX } });
    expect(await ids()).not.toContain("PIX_NOT_CONNECTED");
  });

  it("Mercado Pago conectado vence a chave: cobrança automática como antes", async () => {
    const l = await loja({ gateway: true });
    expect(await menu(l)).toEqual({ pixAvailable: true, pixMode: "GATEWAY" });
    const res = await pedidoPix(l);
    expect(res.statusCode, res.body).toBe(201);
    expect(json(res).payment.kind).toBeUndefined();
    const order = await prisma.order.findUniqueOrThrow({ where: { id: json(res).orderId }, include: { payment: true } });
    expect(order.awaitingPayment).toBe(true);
    expect(order.payment).not.toBeNull();
  });

  it("a equipe confirma o Pix recebido: grava a hora uma vez só; outro pedido ou outra loja não", async () => {
    const l = await loja();
    const orderId = json(await pedidoPix(l)).orderId as string;
    const view = (id: string) => app.inject({ method: "GET", url: `/api/orders/${id}`, headers: { cookie: l.cookie } });
    expect(json(await view(orderId)).order.paidAt).toBeNull();

    const first = await app.inject({ method: "POST", url: `/api/orders/${orderId}/pix-received`, headers: { cookie: l.cookie } });
    expect(first.statusCode, first.body).toBe(200);
    expect(json(first).paidAt).toBeTruthy();
    expect(json(await view(orderId)).order.paidAt).toBe(json(first).paidAt);
    const again = await app.inject({ method: "POST", url: `/api/orders/${orderId}/pix-received`, headers: { cookie: l.cookie } });
    expect(again.statusCode).toBe(409);
    expect(json(again).code).toBe("PIX_CONFIRM_INVALID");
    const audit = await prisma.auditLog.findFirst({ where: { storeId: l.storeId, action: "order.pix_received", targetId: orderId } });
    expect(audit).not.toBeNull();

    // pedido em dinheiro não tem Pix para confirmar; pedido de outra loja não existe para esta
    const cash = json(await app.inject({ method: "POST", url: `/stores/${l.slug}/orders`, payload: { type: "BALCAO", items: [{ productId: l.productId, quantity: 1 }], paymentMethod: "DINHEIRO" } })).orderId;
    expect((await app.inject({ method: "POST", url: `/api/orders/${cash}/pix-received`, headers: { cookie: l.cookie } })).statusCode).toBe(409);
    const other = await loja();
    expect((await app.inject({ method: "POST", url: `/api/orders/${orderId}/pix-received`, headers: { cookie: other.cookie } })).statusCode).toBe(404);
  });
});
