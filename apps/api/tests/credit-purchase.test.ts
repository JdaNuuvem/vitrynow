// COMPRA DE CRÉDITOS pelo painel: pacote (CREDIT_PACKAGES) -> Pix da plataforma (AbacatePay) -> webhook aprova -> PURCHASE no livro-razão.
// Teto do saldo (20.000) contando as compras em aberto; estorno tira os créditos de volta; Pix vencido expira.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@meucardapio/db";
import { creditPackages, expireCreditPurchases, parseCreditPackages } from "../src/lib/creditPurchase";
import { paymentVerifyJob, resetPlatformVerifyMemory, VERIFY_GRACE_MS } from "../src/jobs/paymentVerify";
import { createPlatformPix, signAbacateBody } from "../src/lib/abacatePay";
import { resetLimits } from "../src/lib/slidingLimit";
import { makeApp, registerStore, resetDb } from "./helpers";
import { setDish3dEnabledForTests } from "../src/lib/dish3dSwitch";

// O prato 3D está em STAND-BY no produto (DISH3D_ENABLED em shared-types). Estes testes provam o recurso com a chave religada só
// neste processo; o comportamento desligado é provado em dish3d-stand-by.test.ts.
setDish3dEnabledForTests(true);

// Estado que a "AbacatePay" devolve na consulta (GET /transparents/check), por id da cobrança.
const remoteStatus = new Map<string, string>();
let pixSeq = 0;

vi.mock("../src/lib/abacatePay", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/lib/abacatePay")>()),
  createPlatformPix: vi.fn(async () => ({
    providerPaymentId: `pix_char_credit${++pixSeq}`,
    status: "PENDING",
    pixQrCode: "000201pix-creditos",
    pixQrCodeBase64: "base64",
    expiresAt: new Date(Date.now() + 30 * 60_000),
  })),
  checkPlatformPix: vi.fn(async (id: string) => ({ id, status: remoteStatus.get(id) ?? "PAID" })),
}));

describe("compra de créditos — pacotes (CREDIT_PACKAGES)", () => {
  it("lê créditos:preço em reais, com vírgula ou ponto, R$, ponto de milhar e `=`; ordena e ignora repetido e inválido", () => {
    const { packages, invalid } = parseCreditPackages("1.500:179,90; 300 = R$ 39,90;3000:1.329,90; 300:10; abc; 0:10; 600:0,50; 21000:999");
    expect(packages).toEqual([
      { credits: 300, priceCents: 3990 },
      { credits: 1500, priceCents: 17990 },
      { credits: 3000, priceCents: 132990 },
    ]);
    expect(invalid).toEqual(["300:10", "abc", "0:10", "600:0,50", "21000:999"]); // repetido, lixo, zero, abaixo de R$ 1, acima do teto
    expect(parseCreditPackages("600:59.9").packages).toEqual([{ credits: 600, priceCents: 5990 }]);
    expect(parseCreditPackages(undefined).packages).toEqual([]);
    expect(parseCreditPackages("  ").packages).toEqual([]);
  });

  it("sem a chave da AbacatePay (ABACATEPAY_API_KEY) não há pacote à venda: nunca um botão que falha no Pix", () => {
    const packs = "300:9,90";
    expect(creditPackages({ CREDIT_PACKAGES: packs, ABACATEPAY_API_KEY: "CHAVE" })).toEqual([{ credits: 300, priceCents: 990 }]);
    expect(creditPackages({ CREDIT_PACKAGES: packs })).toEqual([]);
    expect(creditPackages({ CREDIT_PACKAGES: packs, ABACATEPAY_API_KEY: "  " })).toEqual([]);
    // O token do Mercado Pago não vende créditos: ele não é mais a conta da plataforma.
    expect(creditPackages({ CREDIT_PACKAGES: packs, MP_ACCESS_TOKEN: "TOKEN" })).toEqual([]);
  });
});

describe("compra de créditos (integração)", () => {
  let app: ReturnType<typeof makeApp>;

  beforeEach(async () => {
    resetLimits();
    remoteStatus.clear();
    process.env.CREDIT_PACKAGES = "300:39,90; 1500:179,90";
    app = makeApp();
    await app.ready();
  });
  afterEach(async () => {
    delete process.env.CREDIT_PACKAGES;
    vi.mocked(createPlatformPix).mockClear();
    await app.close();
    await resetDb();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function setup(credits = 0) {
    const { cookie, response } = await registerStore(app);
    const storeId = (JSON.parse(response.body) as { store: { id: string } }).store.id;
    if (credits) await prisma.aiCreditLedger.create({ data: { storeId, delta: credits, reason: "GRANT", note: "teste", idempotencyKey: `grant-${storeId}` } });
    return { cookie: cookie!, storeId };
  }
  const buy = (cookie: string, credits: number) => app.inject({ method: "POST", url: "/api/store/credits/purchase", headers: { cookie }, payload: { credits } });
  const status = (cookie: string, id: string) => app.inject({ method: "GET", url: `/api/store/credits/purchases/${id}`, headers: { cookie } });
  const balance = async (storeId: string) => (await prisma.aiCreditLedger.aggregate({ where: { storeId }, _sum: { delta: true } }))._sum.delta ?? 0;
  const json = (res: { body: string }) => JSON.parse(res.body);

  function webhook(dataId: string, event = "transparent.completed") {
    const raw = JSON.stringify({ id: `log_${dataId}_${Math.random().toString(36).slice(2)}`, event, apiVersion: 2, devMode: true, data: { transparent: { id: dataId } } });
    return app.inject({
      method: "POST",
      url: "/api/payments/abacatepay/webhook?webhookSecret=test-abacate-webhook-secret",
      headers: { "content-type": "application/json", "x-webhook-signature": signAbacateBody(raw) },
      payload: raw,
    });
  }

  it("a tela de Pratos 3D recebe os pacotes, o teto e quanto ainda cabe; sem CREDIT_PACKAGES não há venda", async () => {
    const { cookie } = await setup(500);
    const list = json(await app.inject({ method: "GET", url: "/api/dish3d", headers: { cookie } }));
    expect(list.credits).toMatchObject({ balance: 500, max: 20_000, room: 19_500, packages: [{ credits: 300, priceCents: 3990 }, { credits: 1500, priceCents: 17990 }] });

    delete process.env.CREDIT_PACKAGES;
    expect(json(await app.inject({ method: "GET", url: "/api/dish3d", headers: { cookie } })).credits.packages).toEqual([]);
    const closed = await buy(cookie, 300);
    expect(closed.statusCode).toBe(503);
    expect(json(closed).code).toBe("CREDIT_PURCHASE_UNAVAILABLE");
  });

  it("aviso perdido: o payment.verify pergunta ao provedor e lança os créditos (uma vez só)", async () => {
    resetPlatformVerifyMemory();
    const { cookie, storeId } = await setup();
    const { purchase } = json(await buy(cookie, 300));
    const silent = { info: () => {}, warn: () => {}, error: () => {} };
    // Dentro da folga o job ainda espera o webhook.
    await paymentVerifyJob.runOnce({ now: new Date(), db: prisma, log: silent, limit: 100 });
    expect(await balance(storeId)).toBe(0);

    const later = new Date(Date.now() + VERIFY_GRACE_MS + 1000);
    await paymentVerifyJob.runOnce({ now: later, db: prisma, log: silent, limit: 100 });
    expect(await balance(storeId)).toBe(300);
    expect(json(await status(cookie, purchase.id)).status).toBe("APROVADO");
    resetPlatformVerifyMemory();
    await paymentVerifyJob.runOnce({ now: new Date(later.getTime() + 10 * 60_000), db: prisma, log: silent, limit: 100 });
    expect(await balance(storeId)).toBe(300);
  });

  it("compra pelo Pix: o webhook aprova e lança os créditos uma vez só, mesmo com entrega repetida", async () => {
    const { cookie, storeId } = await setup();
    const started = await buy(cookie, 1500);
    expect(started.statusCode).toBe(201);
    const { purchase } = json(started);
    expect(purchase).toMatchObject({ credits: 1500, amountCents: 17990, status: "PENDENTE", pixQrCode: "000201pix-creditos" });
    expect(vi.mocked(createPlatformPix)).toHaveBeenCalledWith(expect.objectContaining({ externalId: purchase.id, amountCents: 17990, metadata: expect.objectContaining({ kind: "credits" }) }));
    expect(json(await status(cookie, purchase.id))).toMatchObject({ status: "PENDENTE", balance: 0 });

    const row = await prisma.aiCreditPurchase.findUniqueOrThrow({ where: { id: purchase.id } });
    const results = await Promise.all([webhook(row.providerPaymentId!), webhook(row.providerPaymentId!)]);
    expect(results.every((r) => r.statusCode === 200)).toBe(true);
    expect(await balance(storeId)).toBe(1500);
    const entry = await prisma.aiCreditLedger.findFirstOrThrow({ where: { storeId, reason: "PURCHASE" } });
    expect(entry).toMatchObject({ delta: 1500, priceCents: 17990, externalRef: `abacatepay:${row.providerPaymentId}`, actorAdminId: null });
    expect(json(await status(cookie, purchase.id))).toMatchObject({ status: "APROVADO", balance: 1500 });
    expect((await prisma.aiCreditPurchase.findUniqueOrThrow({ where: { id: purchase.id } })).paidAt).not.toBeNull();
    expect(await prisma.auditLog.count({ where: { storeId, action: "credits.purchase_paid" } })).toBe(1);
  });

  it("estorno ou contestação tira os créditos de volta (o saldo pode ficar negativo se já foram usados)", async () => {
    const { cookie, storeId } = await setup();
    const { purchase } = json(await buy(cookie, 300));
    const { providerPaymentId } = await prisma.aiCreditPurchase.findUniqueOrThrow({ where: { id: purchase.id } });
    await webhook(providerPaymentId!);
    expect(await balance(storeId)).toBe(300);
    await prisma.aiCreditLedger.create({ data: { storeId, delta: -300, reason: "CONSUME", note: "prato gerado", idempotencyKey: "usou-tudo" } });

    remoteStatus.set(providerPaymentId!, "REFUNDED");
    await webhook(providerPaymentId!, "transparent.refunded");
    await webhook(providerPaymentId!, "transparent.refunded");
    expect(await balance(storeId)).toBe(-300);
    expect(await prisma.aiCreditLedger.count({ where: { storeId, reason: "ADJUST" } })).toBe(1);
    expect((await prisma.aiCreditPurchase.findUniqueOrThrow({ where: { id: purchase.id } })).status).toBe("REEMBOLSADO");
  });

  it("teto de 20.000: conta o saldo e as compras em aberto; recusa com quanto ainda cabe", async () => {
    const { cookie } = await setup(19_500);
    expect((await buy(cookie, 300)).statusCode).toBe(201); // cabe: 19.800 com a compra em aberto
    const over = await buy(cookie, 300);
    expect(over.statusCode).toBe(409);
    expect(json(over)).toMatchObject({ code: "CREDIT_BALANCE_LIMIT" });
    expect(json(over).error).toContain("Ainda cabem 200");
    expect(json(await app.inject({ method: "GET", url: "/api/dish3d", headers: { cookie } })).credits.room).toBe(200);
  });

  it("pacote fora da lista é recusado; quantidade inválida é 400; quem não é dono não compra", async () => {
    const { cookie } = await setup();
    const unknown = await buy(cookie, 700);
    expect(unknown.statusCode).toBe(422);
    expect(json(unknown).code).toBe("CREDIT_PACKAGE_UNKNOWN");
    expect((await buy(cookie, 0)).statusCode).toBe(400);
    expect((await buy(cookie, 20_001)).statusCode).toBe(400);
    expect(await prisma.aiCreditPurchase.count()).toBe(0);
  });

  it("Pix que falha no provedor não deixa compra em aberto (nem ocupa o teto)", async () => {
    const { cookie } = await setup();
    vi.mocked(createPlatformPix).mockRejectedValueOnce(new Error("abacatepay fora do ar"));
    const failed = await buy(cookie, 300);
    expect(failed.statusCode).toBe(502);
    expect(json(failed).code).toBe("CREDIT_PIX_FAILED");
    expect(await prisma.aiCreditPurchase.count()).toBe(0);
  });

  it("compra de outra loja não aparece; Pix vencido expira e libera o teto; pago depois de vencido ainda entra", async () => {
    const a = await setup();
    const b = await setup();
    const { purchase } = json(await buy(a.cookie, 300));
    expect((await status(b.cookie, purchase.id)).statusCode).toBe(404);

    const later = new Date(Date.now() + 31 * 60_000);
    expect(await expireCreditPurchases(prisma, later)).toBe(1);
    expect((await prisma.aiCreditPurchase.findUniqueOrThrow({ where: { id: purchase.id } })).status).toBe("EXPIRADO");

    const { providerPaymentId } = await prisma.aiCreditPurchase.findUniqueOrThrow({ where: { id: purchase.id } });
    await webhook(providerPaymentId!); // o cliente pagou no último segundo: o dinheiro entrou, os créditos também
    expect(await balance(a.storeId)).toBe(300);
  });
});
