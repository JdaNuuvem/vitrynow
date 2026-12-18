// Pix pela CHAVE da loja (sem Mercado Pago): o cliente recebe o "copia e cola" com o valor e o código do pedido e ENVIA O COMPROVANTE;
// só então o pedido vai para a cozinha; a equipe confirma o dinheiro no pedido ("Pix recebido"). Com Mercado Pago conectado, a cobrança automática vence.
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { crc16 } from "@meucardapio/shared-types";
import { FakePixGateway } from "../src/modules/storePayments/gateway";
import { InMemoryObjectStorage, setObjectStorage } from "../src/lib/objectStorage";
import { paymentExpireJob } from "../src/jobs/paymentExpire";
import { PIX_EXPIRATION_MINUTES } from "../src/lib/mercadopago";
import { connectPixAccount, makeApp, registerStore, resetDb } from "./helpers";

const json = (r: { body: string }) => JSON.parse(r.body);
const PIX = { type: "PHONE", key: "(21) 99876-5432", receiverName: "Loja do Teste", city: "Niterói" };

describe("Pix pela chave da loja", () => {
  let app: ReturnType<typeof makeApp>;
  let storage: InMemoryObjectStorage;
  beforeEach(async () => {
    FakePixGateway.reset();
    storage = new InMemoryObjectStorage();
    setObjectStorage(storage);
    app = makeApp();
    await app.ready();
  });
  afterEach(async () => {
    await app.close();
    await resetDb();
  });
  afterAll(async () => {
    setObjectStorage(undefined);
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
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
  const PDF = Buffer.from("%PDF-1.4\n%comprovante\n");
  const boundary = "----comprovante";
  const enviarComprovante = (l: Loja, orderId: string, token: string | null, file: Buffer, name = "c.png") =>
    app.inject({
      method: "POST",
      url: `/stores/${l.slug}/orders/${orderId}/payment-proof`,
      headers: { ...(token ? { "x-order-token": token } : {}), "content-type": `multipart/form-data; boundary=${boundary}` },
      payload: Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: image/png\r\n\r\n`), file, Buffer.from(`\r\n--${boundary}--\r\n`)]),
    });
  const pedidoComComprovante = async (l: Loja) => {
    const body = json(await pedidoPix(l));
    expect((await enviarComprovante(l, body.orderId, body.token, PNG)).statusCode).toBe(201);
    return body.orderId as string;
  };
  const menu = async (l: Loja) => json(await app.inject({ method: "GET", url: `/stores/${l.slug}/menu` })).store.payment;

  it("sem Mercado Pago e sem chave: o cardápio não oferece Pix e o pedido Pix é recusado", async () => {
    const l = await loja({ key: false });
    expect(await menu(l)).toEqual({ pixAvailable: false, pixMode: null, cardAvailable: false });
    const res = await pedidoPix(l);
    expect(res.statusCode).toBe(409);
    expect(json(res).code).toBe("PIX_UNAVAILABLE");
  });

  it("com a chave: o cardápio oferece Pix; o pedido sai com o copia e cola (valor + código), sem cobrança no provedor, e espera o comprovante", async () => {
    const l = await loja();
    expect(await menu(l)).toEqual({ pixAvailable: true, pixMode: "KEY", cardAvailable: false });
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
    expect(body.payment.proofRequired).toBe(true);
    expect(order.awaitingPayment).toBe(true); // fora do quadro até o comprovante
    expect(order.paymentProofRequired).toBe(true);
    expect(await prisma.printJob.count({ where: { orderId: order.id } })).toBe(0);
    expect(order.payment).toBeNull();
    expect(order.paidAt).toBeNull();
  });

  it("reenvio com a mesma chave (resposta perdida): devolve o mesmo pedido, o mesmo copia e cola e ainda pede o comprovante", async () => {
    const l = await loja();
    const send = () =>
      app.inject({ method: "POST", url: `/stores/${l.slug}/orders`, headers: { "idempotency-key": "11111111-2222-4333-8444-555555555555" }, payload: { type: "BALCAO", items: [{ productId: l.productId, quantity: 1 }], paymentMethod: "PIX" } });
    const first = await send();
    expect(first.statusCode, first.body).toBe(201);
    const again = await send();
    expect(again.statusCode, again.body).toBe(200);
    const a = json(first), b = json(again);
    expect(b.replay).toBe(true);
    expect(b.orderId).toBe(a.orderId);
    expect(b.token).toBe(a.token);
    expect(b.payment).toEqual(a.payment);
    expect(b.payment.proofRequired).toBe(true);
    expect((await enviarComprovante(l, b.orderId, b.token, PNG)).statusCode).toBe(201);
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
    expect(await menu(l)).toEqual({ pixAvailable: true, pixMode: "GATEWAY", cardAvailable: false });
    const res = await pedidoPix(l);
    expect(res.statusCode, res.body).toBe(201);
    expect(json(res).payment.kind).toBeUndefined();
    const order = await prisma.order.findUniqueOrThrow({ where: { id: json(res).orderId }, include: { payment: true } });
    expect(order.awaitingPayment).toBe(true);
    expect(order.payment).not.toBeNull();
  });

  it("A2: sem comprovante o pedido aparece em 'Pix aguardando' e expira pelo MESMO prazo (cancelado pelo sistema); com comprovante não expira", async () => {
    const l = await loja();
    const res = json(await pedidoPix(l));
    const orderId = res.orderId as string;
    const created = (await prisma.order.findUniqueOrThrow({ where: { id: orderId } })).createdAt;
    expect(Date.parse(res.payment.expiresAt)).toBe(created.getTime() + PIX_EXPIRATION_MINUTES * 60_000);
    const enviado = await pedidoComComprovante(l);

    const lista = json(await app.inject({ method: "GET", url: "/api/orders/awaiting-payment", headers: { cookie: l.cookie } }));
    expect(lista.orders.map((o: { id: string }) => o.id)).toEqual([orderId]);
    expect(lista.orders[0].expiresAt).toBe(res.payment.expiresAt);

    const silent = { info() {}, warn() {}, error() {} };
    const run = (min: number) => paymentExpireJob.runOnce({ now: new Date(created.getTime() + min * 60_000), db: prisma, log: silent, limit: 100 });
    expect((await run(PIX_EXPIRATION_MINUTES - 1)).processed).toBe(0);
    expect((await run(PIX_EXPIRATION_MINUTES + 1)).processed).toBe(1);
    const cancelado = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(cancelado.status).toBe("CANCELADO");
    expect(await prisma.orderStatusHistory.findFirst({ where: { orderId, kind: "CANCEL" } })).toMatchObject({ reasonCode: "PAGAMENTO_NAO_APROVADO", source: "SYSTEM" });
    expect((await prisma.order.findUniqueOrThrow({ where: { id: enviado } })).status).toBe("PENDENTE");
    expect((await run(PIX_EXPIRATION_MINUTES + 2)).processed).toBe(0); // idempotente
    expect(json(await app.inject({ method: "GET", url: "/api/orders/awaiting-payment", headers: { cookie: l.cookie } })).count).toBe(0);
    // comprovante depois de expirado: recusado com a mensagem de pedido cancelado
    expect((await enviarComprovante(l, orderId, res.token, PNG)).statusCode).toBe(409);
  });

  it("a equipe confirma o Pix recebido: grava a hora uma vez só; outro pedido ou outra loja não", async () => {
    const l = await loja();
    const orderId = await pedidoComComprovante(l);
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
  it("comprovante: só com o token do pedido; foto ou PDF; o 1º envio libera o pedido (tíquete e quadro); trocar não reimprime", async () => {
    const l = await loja();
    const body = json(await pedidoPix(l));
    const orderId = body.orderId as string;
    const status = async () => json(await app.inject({ method: "GET", url: `/stores/${l.slug}/orders/${orderId}/payment-status`, headers: { "x-order-token": body.token } }));
    expect((await status()).paymentProof).toEqual({ sent: false });

    expect((await enviarComprovante(l, orderId, null, PNG)).statusCode).toBe(404);
    expect((await enviarComprovante(l, orderId, "token-errado", PNG)).statusCode).toBe(404);
    const invalid = await enviarComprovante(l, orderId, body.token, Buffer.from("isto não é imagem"));
    expect(invalid.statusCode).toBe(400);
    expect(json(invalid).code).toBe("PAYMENT_PROOF_INVALID_TYPE");
    expect(storage.objects.size).toBe(0);

    const first = await enviarComprovante(l, orderId, body.token, PNG);
    expect(first.statusCode, first.body).toBe(201);
    expect(json(first).released).toBe(true);
    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(order.awaitingPayment).toBe(false);
    expect(order.paidAt).toBeNull(); // a equipe ainda confere o dinheiro
    expect(order.paymentProofMime).toBe("image/png");
    expect(order.paymentProofKey?.startsWith(`private/payment-proofs/${l.storeId}/`)).toBe(true);
    expect(await prisma.printJob.count({ where: { orderId, kind: "ORDER_KITCHEN" } })).toBe(1);
    expect((await status()).paymentProof).toEqual({ sent: true });

    const panel = json(await app.inject({ method: "GET", url: `/api/orders/${orderId}`, headers: { cookie: l.cookie } })).order;
    expect(panel.paymentProof).toMatchObject({ mime: "image/png" });
    expect(panel.paymentProof.sentAt).toBeTruthy();
    const file = await app.inject({ method: "GET", url: `/api/orders/${orderId}/payment-proof`, headers: { cookie: l.cookie } });
    expect(file.statusCode).toBe(200);
    expect(file.headers["content-type"]).toBe("image/png");
    expect(file.rawPayload.equals(PNG)).toBe(true);

    // trocar por um PDF: arquivo novo, o antigo é apagado, nada de tíquete repetido
    const second = await enviarComprovante(l, orderId, body.token, PDF, "c.pdf");
    expect(second.statusCode).toBe(201);
    expect(json(second).released).toBe(false);
    expect(await prisma.printJob.count({ where: { orderId, kind: "ORDER_KITCHEN" } })).toBe(1);
    expect((await app.inject({ method: "GET", url: `/api/orders/${orderId}/payment-proof`, headers: { cookie: l.cookie } })).headers["content-type"]).toBe("application/pdf");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(storage.objects.size).toBe(1);

    // outra loja não vê o comprovante; pedido sem comprovante devolve 404
    const other = await loja();
    expect((await app.inject({ method: "GET", url: `/api/orders/${orderId}/payment-proof`, headers: { cookie: other.cookie } })).statusCode).toBe(404);
    const cash = json(await app.inject({ method: "POST", url: `/stores/${l.slug}/orders`, payload: { type: "BALCAO", items: [{ productId: l.productId, quantity: 1 }], paymentMethod: "DINHEIRO" } }));
    expect((await enviarComprovante(l, cash.orderId, cash.token, PNG)).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: `/api/orders/${cash.orderId}/payment-proof`, headers: { cookie: l.cookie } })).statusCode).toBe(404);
  });
});
