// P8 (auditoria de exceções, E2): estornar o recebimento da mesa e reabrir a conta. Só o dono, com o código de segurança e motivo.
// O recebimento fica marcado (nunca apagado) e deixa de ser venda; os pedidos voltam para a conta; o dinheiro sai do caixa aberto.
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@meucardapio/db";
import { sendMfaCodeEmail } from "../src/lib/email";
import { resetLimits } from "../src/lib/slidingLimit";
import { makeApp, registerStore, resetDb } from "./helpers";

vi.mock("../src/lib/email", async (original) => ({
  ...(await original<typeof import("../src/lib/email")>()),
  sendMfaCodeEmail: vi.fn(async () => undefined),
}));

describe("P8 — estornar o recebimento da mesa", () => {
  let app: ReturnType<typeof makeApp>;
  beforeEach(async () => {
    resetLimits();
    process.env.MFA_ENFORCED = "true";
    vi.mocked(sendMfaCodeEmail).mockClear();
    app = makeApp();
    await app.ready();
  });
  afterEach(async () => {
    delete process.env.MFA_ENFORCED;
    await app.close();
    await resetDb();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });
  const json = (r: { body: string }) => JSON.parse(r.body);

  async function loja() {
    const { cookie, response } = await registerStore(app);
    const store = json(response).store as { id: string; slug: string };
    const cat = json(await app.inject({ method: "POST", url: "/api/catalog/categories", headers: { cookie: cookie! }, payload: { name: "C" } })).category.id;
    const product = async (name: string, priceCents: number) => json(await app.inject({ method: "POST", url: "/api/catalog/products", headers: { cookie: cookie! }, payload: { categoryId: cat, name, priceCents } })).product.id as string;
    const p40 = await product("Pizza", 4000);
    const p25 = await product("Massa", 2500);
    const email = `s-${Math.random().toString(36).slice(2, 8)}@t.com`;
    const secret = randomUUID();
    await app.inject({ method: "POST", url: "/api/users", headers: { cookie: cookie! }, payload: { email, password: secret } });
    const staff = ((await app.inject({ method: "POST", url: "/auth/login", payload: { email, password: secret } })).headers["set-cookie"] as string).split(";")[0]!;
    const mesa = json(await app.inject({ method: "POST", url: "/api/tables", headers: { cookie: cookie! }, payload: { label: "4" } })).table as { id: string; qrToken: string };
    return { owner: cookie!, staff, store, p40, p25, mesa };
  }
  type Loja = Awaited<ReturnType<typeof loja>>;
  async function pedidoAceito(l: Loja, productId: string) {
    resetLimits();
    const r = await app.inject({ method: "POST", url: `/stores/${l.store.slug}/tables/${l.mesa.qrToken}/orders`, payload: { items: [{ productId, quantity: 1 }] } });
    expect(r.statusCode, r.body).toBe(201);
    const id = json(r).orderId as string;
    expect((await app.inject({ method: "POST", url: `/api/orders/${id}/transition`, headers: { cookie: l.staff }, payload: { to: "CONFIRMADO" } })).statusCode).toBe(200);
    return id;
  }
  const receber = (l: Loja, body: Record<string, unknown>) => app.inject({ method: "POST", url: `/api/tables/${l.mesa.id}/receive`, headers: { cookie: l.staff }, payload: body });
  const abrirCaixa = (l: Loja, opening = 10000) => app.inject({ method: "POST", url: "/api/cashier/open", headers: { cookie: l.owner }, payload: { openingBalanceCents: opening } });
  const conta = async (l: Loja) => json(await app.inject({ method: "GET", url: `/api/tables/${l.mesa.id}/account`, headers: { cookie: l.staff } }));
  const relatorio = async (l: Loja) => json(await app.inject({ method: "GET", url: "/api/reports/summary", headers: { cookie: l.owner } }));
  const caixa = async (l: Loja) => json(await app.inject({ method: "GET", url: "/api/cashier/current", headers: { cookie: l.owner } }));
  async function proof(cookie: string): Promise<string> {
    const challenge = await app.inject({ method: "POST", url: "/api/mfa/challenge", headers: { cookie }, payload: { purpose: "refund" } });
    expect(challenge.statusCode, challenge.body).toBe(201);
    const challengeId = json(challenge).challengeId as string;
    const code = vi.mocked(sendMfaCodeEmail).mock.calls.at(-1)![0].code;
    expect((await app.inject({ method: "POST", url: "/api/mfa/verify", headers: { cookie }, payload: { challengeId, code } })).statusCode).toBe(200);
    return challengeId;
  }
  const estornar = (cookie: string, receiptId: string, reason: Record<string, unknown> = { code: "FORMA_ERRADA" }, challenge?: string) =>
    app.inject({ method: "POST", url: `/api/receipts/${receiptId}/reverse`, headers: { cookie, ...(challenge ? { "x-mfa-challenge": challenge } : {}) }, payload: { reason } });

  it("FELIZ (dinheiro): o recebimento fica marcado, os pedidos voltam para a conta, o dinheiro sai do caixa e a venda some do relatório; dá para receber de novo", async () => {
    const l = await loja();
    const ids = [await pedidoAceito(l, l.p40), await pedidoAceito(l, l.p25)];
    expect((await abrirCaixa(l)).statusCode).toBe(201);
    const r = await receber(l, { paymentMethod: "DINHEIRO" });
    expect(r.statusCode, r.body).toBe(201);
    const receiptId = json(r).receipt.id as string;
    expect((await conta(l)).recentReceipts).toEqual([expect.objectContaining({ id: receiptId, totalCents: 6500, orders: 2, payments: [{ method: "DINHEIRO", amountCents: 6500 }] })]);
    expect((await caixa(l)).expectedBalanceCents).toBe(16500);

    const ok = await estornar(l.owner, receiptId, { code: "FORMA_ERRADA" }, await proof(l.owner));
    expect(ok.statusCode, ok.body).toBe(200);
    expect(json(ok).reversed).toEqual({ id: receiptId, orderIds: [...ids].sort(), cashCents: 6500, toReturn: [] });

    const receipt = await prisma.receipt.findUniqueOrThrow({ where: { id: receiptId } });
    expect(receipt.reversedAt).toBeTruthy();
    expect(receipt).toMatchObject({ reversalReason: "FORMA_ERRADA", reversalReasonText: null });
    expect([...receipt.reversedOrderIds].sort()).toEqual([...ids].sort());
    const movement = await prisma.cashMovement.findUniqueOrThrow({ where: { id: receipt.reversalCashMovementId! } });
    expect(movement).toMatchObject({ type: "DEVOLUCAO", amountCents: 6500, createdByRole: "OWNER" });
    for (const order of await prisma.order.findMany({ where: { id: { in: ids } } })) expect([order.receiptId, order.paidAt]).toEqual([null, null]);

    const c = await conta(l);
    expect([c.totalCents, c.orders.length, c.recentReceipts]).toEqual([6500, 2, []]);
    const rel = await relatorio(l);
    expect([rel.orderCount, rel.revenueCents]).toEqual([0, 0]);
    // entrou 65,00 e saiu 65,00 pela devolução: a gaveta volta à abertura
    expect((await caixa(l)).expectedBalanceCents).toBe(10000);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "table.receive_reverse", targetId: receiptId } });
    expect(audit.metadata).toMatchObject({ cashCents: 6500, toReturn: [], orders: 2, reason: "FORMA_ERRADA", totalCents: 6500 });

    // receber de novo, agora em PIX: a venda volta uma vez só
    const again = await receber(l, { paymentMethod: "PIX" });
    expect(again.statusCode, again.body).toBe(201);
    const rel2 = await relatorio(l);
    expect([rel2.orderCount, rel2.revenueCents, rel2.byPaymentMethod.PIX]).toEqual([1, 6500, { count: 1, revenueCents: 6500 }]);
    expect((await caixa(l)).expectedBalanceCents).toBe(10000);
  });

  it("cartão: nada sai da gaveta (sem caixa aberto também vale); a resposta e a auditoria dizem o que devolver; motivo Outro exige texto", async () => {
    const l = await loja();
    await pedidoAceito(l, l.p40);
    const receiptId = json(await receber(l, { paymentMethod: "CREDITO" })).receipt.id as string;
    const semTexto = await estornar(l.owner, receiptId, { code: "OUTRO" });
    expect([semTexto.statusCode, json(semTexto).code]).toEqual([400, "RECEIPT_REVERSE_TEXT_REQUIRED"]);
    const ok = await estornar(l.owner, receiptId, { code: "OUTRO", text: "cliente pediu a conta separada" }, await proof(l.owner));
    expect(ok.statusCode, ok.body).toBe(200);
    expect(json(ok).reversed).toMatchObject({ cashCents: 0, toReturn: [{ method: "CREDITO", amountCents: 4000 }] });
    const receipt = await prisma.receipt.findUniqueOrThrow({ where: { id: receiptId } });
    expect([receipt.reversalReason, receipt.reversalReasonText, receipt.reversalCashMovementId]).toEqual(["OUTRO", "cliente pediu a conta separada", null]);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "table.receive_reverse", targetId: receiptId } });
    expect(JSON.stringify(audit.metadata)).not.toContain("conta separada"); // texto livre nunca vai para a auditoria
  });

  it("travas: funcionário 403; sem código 403 MFA_REQUIRED (e nada muda); dinheiro sem caixa aberto 409 CASH_REQUIRED; repetir 409; outra loja 404", async () => {
    const l = await loja();
    await pedidoAceito(l, l.p40);
    await abrirCaixa(l);
    const receiptId = json(await receber(l, { paymentMethod: "DINHEIRO" })).receipt.id as string;

    expect((await estornar(l.staff, receiptId)).statusCode).toBe(403);
    const semCodigo = await estornar(l.owner, receiptId);
    expect([semCodigo.statusCode, json(semCodigo).code]).toEqual([403, "MFA_REQUIRED"]);
    expect((await prisma.receipt.findUniqueOrThrow({ where: { id: receiptId } })).reversedAt).toBeNull();

    // fecha o caixa: devolver dinheiro exige caixa aberto
    const cur = await caixa(l);
    expect((await app.inject({ method: "POST", url: "/api/cashier/close", headers: { cookie: l.owner }, payload: { closingBalanceCents: cur.expectedBalanceCents, expectedBalanceCents: cur.expectedBalanceCents } })).statusCode).toBe(200);
    const semCaixa = await estornar(l.owner, receiptId, { code: "VALOR_ERRADO" }, await proof(l.owner));
    expect([semCaixa.statusCode, json(semCaixa).code]).toEqual([409, "CASH_REQUIRED"]);
    expect((await prisma.receipt.findUniqueOrThrow({ where: { id: receiptId } })).reversedAt).toBeNull();
    expect(await prisma.order.count({ where: { receiptId } })).toBe(1);

    await abrirCaixa(l, 0);
    expect((await estornar(l.owner, receiptId, { code: "VALOR_ERRADO" }, await proof(l.owner))).statusCode).toBe(200);
    const de_novo = await estornar(l.owner, receiptId, { code: "VALOR_ERRADO" });
    expect([de_novo.statusCode, json(de_novo).code]).toEqual([409, "RECEIPT_ALREADY_REVERSED"]);
    // o dinheiro saiu do caixa NOVO (o fechado não muda)
    expect((await caixa(l)).expectedBalanceCents).toBe(-4000);

    const outra = await loja();
    const alheio = await estornar(outra.owner, receiptId, { code: "VALOR_ERRADO" });
    expect([alheio.statusCode, json(alheio).code]).toEqual([404, "RECEIPT_NOT_FOUND"]);
  });
});
