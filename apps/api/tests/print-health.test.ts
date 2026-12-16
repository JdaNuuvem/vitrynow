// P13 — falha de impressão visível para quem opera: GET /api/print-jobs/health e "Imprimir de novo" para tíquete FAILED.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@meucardapio/db";
import { printHealthStatus } from "../src/lib/printJobs";
import { subscribe } from "../src/realtime/hub";
import { makeApp, registerStore, resetDb, useMockedProvider } from "./helpers";

vi.mock("../src/lib/mercadopago", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/mercadopago")>();
  return { ...original, createPixPayment: vi.fn(), getPayment: vi.fn(), cancelPayment: vi.fn(), refundPayment: vi.fn() };
});
import * as mp from "../src/lib/mercadopago";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

describe("P13 — regra pura do status", () => {
  it("sem chave ⇒ NO_PRINTER (nada de alarme); sem nenhuma online ⇒ OFFLINE; tíquete parado ⇒ FAILING; senão OK", () => {
    const base = { printers: 1, printersOnline: 1, failed: 0, stale: 0, waiting: 0 };
    expect(printHealthStatus({ ...base, printers: 0, printersOnline: 0, failed: 3 })).toBe("NO_PRINTER");
    expect(printHealthStatus({ ...base, printersOnline: 0, failed: 2 })).toBe("OFFLINE");
    expect(printHealthStatus({ ...base, failed: 1 })).toBe("FAILING");
    expect(printHealthStatus({ ...base, stale: 1 })).toBe("FAILING");
    expect(printHealthStatus({ ...base, waiting: 1 })).toBe("FAILING");
    expect(printHealthStatus(base)).toBe("OK");
  });
});

describe("P13 — saúde da impressão e \"Imprimir de novo\"", () => {
  let app: ReturnType<typeof makeApp>;
  beforeEach(async () => {
    useMockedProvider(mp);
    vi.clearAllMocks();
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

  const json = (r: { body: string }) => JSON.parse(r.body);

  async function setup(slug = "loja-saude", mode: "QUEUE" | "LEGACY" = "QUEUE", withPrinter = true) {
    const { cookie, response } = await registerStore(app, { slug, code: slug.replace(/[^a-z0-9]/g, "").slice(-8).toUpperCase() });
    const { id: storeId } = json(response).store;
    await prisma.store.update({ where: { id: storeId }, data: { printMode: mode } });
    const cat = json(await app.inject({ method: "POST", url: "/api/catalog/categories", headers: { cookie: cookie! }, payload: { name: "X" } })).category.id;
    const productId = json(await app.inject({ method: "POST", url: "/api/catalog/products", headers: { cookie: cookie! }, payload: { categoryId: cat, name: "P", priceCents: 1000 } }))
      .product.id as string;
    let token = "";
    let tokenId = "";
    if (withPrinter) {
      const created = json(await app.inject({ method: "POST", url: "/api/device-tokens", headers: { cookie: cookie! }, payload: { label: "Balcao" } })).token;
      token = created.token as string;
      tokenId = created.id as string;
    }
    return { owner: cookie!, storeId: storeId as string, slug, productId, token, tokenId };
  }
  type Ctx = Awaited<ReturnType<typeof setup>>;

  const order = async (ctx: Ctx) => {
    const res = await app.inject({ method: "POST", url: `/stores/${ctx.slug}/orders`, payload: { type: "BALCAO", items: [{ productId: ctx.productId, quantity: 1 }] } });
    expect(res.statusCode, res.body).toBe(201);
    return json(res).orderId as string;
  };
  const health = (cookie?: string) => app.inject({ method: "GET", url: "/api/print-jobs/health", headers: cookie ? { cookie } : {} });
  const printNow = (cookie: string, jobId: string) => app.inject({ method: "POST", url: `/api/print-jobs/${jobId}/print-now`, headers: { cookie } });
  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
  const claim = (token: string) => app.inject({ method: "POST", url: "/api/device/print-jobs/claim", headers: bearer(token), payload: {} });
  const ack = (token: string, jobId: string, body: Record<string, unknown>) => app.inject({ method: "POST", url: `/api/device/print-jobs/${jobId}/ack`, headers: bearer(token), payload: body });
  const kitchenJob = (orderId: string) => prisma.printJob.findFirstOrThrow({ where: { orderId, kind: "ORDER_KITCHEN" } });
  const seen = (ctx: Ctx, minutesAgo: number | null) =>
    prisma.deviceToken.update({ where: { id: ctx.tokenId }, data: { lastSeenAt: minutesAgo === null ? null : new Date(Date.now() - minutesAgo * MINUTE) } });
  const setJob = async (orderId: string, data: Parameters<typeof prisma.printJob.update>[0]["data"]) =>
    prisma.printJob.update({ where: { id: (await kitchenJob(orderId)).id }, data });
  async function staffCookie(ctx: Ctx, staffFunction: string) {
    const email = `staff-${Math.random().toString(36).slice(2, 8)}@t.com`;
    const invite = await app.inject({ method: "POST", url: "/api/users", headers: { cookie: ctx.owner }, payload: { email, password: "provisoria1", staffFunction } });
    expect(invite.statusCode, invite.body).toBe(201);
    const login = await app.inject({ method: "POST", url: "/auth/login", payload: { email, password: "provisoria1" } });
    return (login.headers["set-cookie"] as string).split(";")[0];
  }

  it("loja SEM impressora: NO_PRINTER, nada contado e nenhum pedido marcado (mesmo com tíquete velho na fila)", async () => {
    const ctx = await setup("loja-sem-impressora", "QUEUE", false);
    const id = await order(ctx);
    await setJob(id, { status: "FAILED", createdAt: new Date(Date.now() - HOUR) });
    const res = await health(ctx.owner);
    expect(res.statusCode).toBe(200);
    expect(json(res)).toEqual({ mode: "QUEUE", printers: 0, printersOnline: 0, failed: 0, stale: 0, waiting: 0, problemOrderIds: [], status: "NO_PRINTER" });
  });

  it("chave revogada não conta como impressora", async () => {
    const ctx = await setup("loja-revogada");
    await seen(ctx, 0);
    await prisma.deviceToken.update({ where: { id: ctx.tokenId }, data: { revokedAt: new Date() } });
    expect(json(await health(ctx.owner))).toMatchObject({ printers: 0, printersOnline: 0, status: "NO_PRINTER" });
  });

  it("impressora online e pedido recém-chegado na fila: OK (a espera só conta depois de QUEUE_WATCH_MINUTES)", async () => {
    const ctx = await setup("loja-ok");
    await order(ctx);
    await seen(ctx, 1);
    expect(json(await health(ctx.owner))).toEqual({ mode: "QUEUE", printers: 1, printersOnline: 1, failed: 0, stale: 0, waiting: 0, problemOrderIds: [], status: "OK" });
  });

  it("impressora sem sinal há mais de 3 min: OFFLINE, e o pedido parado entra na lista", async () => {
    const ctx = await setup("loja-offline");
    const id = await order(ctx);
    await setJob(id, { availableAt: new Date(Date.now() - 10 * MINUTE), createdAt: new Date(Date.now() - 10 * MINUTE) });
    await seen(ctx, 4);
    expect(json(await health(ctx.owner))).toEqual({ mode: "QUEUE", printers: 1, printersOnline: 0, failed: 0, stale: 0, waiting: 1, problemOrderIds: [id], status: "OFFLINE" });
    await seen(ctx, null); // nunca conectou
    expect(json(await health(ctx.owner)).status).toBe("OFFLINE");
  });

  it("FAILING: conta FAILED, STALE e espera longa só de pedido aberto, das últimas 24 h, que a cozinha não recebeu; a lista vem do mais antigo", async () => {
    const ctx = await setup("loja-falhando");
    const other = await setup("loja-vizinha");
    const ago = (minutes: number) => new Date(Date.now() - minutes * MINUTE);

    const falhou = await order(ctx);
    await setJob(falhou, { status: "FAILED", attempts: 3, lastErrorCode: "NO_PAPER", createdAt: ago(30) });
    const parado = await order(ctx);
    await setJob(parado, { status: "STALE", createdAt: ago(13 * 60) });
    const esperando = await order(ctx);
    await setJob(esperando, { availableAt: ago(10), createdAt: ago(10) });
    const leaseVencida = await order(ctx);
    await setJob(leaseVencida, { status: "CLAIMED", claimedAt: ago(9), leaseUntil: ago(7), createdAt: ago(9) });

    // Não contam:
    await order(ctx); // recém-chegado
    const emRecuo = await order(ctx);
    await setJob(emRecuo, { availableAt: new Date(Date.now() + MINUTE), createdAt: ago(10) }); // recuo depois de falha: ainda não liberado
    const concluido = await order(ctx);
    await setJob(concluido, { status: "FAILED", createdAt: ago(20) });
    await prisma.order.update({ where: { id: concluido }, data: { status: "CONCLUIDO" } });
    const velho = await order(ctx);
    await setJob(velho, { status: "FAILED", createdAt: ago(25 * 60) });
    const segundaViaSaiu = await order(ctx);
    await setJob(segundaViaSaiu, { status: "FAILED", createdAt: ago(40) });
    await prisma.printJob.create({ data: { storeId: ctx.storeId, orderId: segundaViaSaiu, kind: "ORDER_REPRINT", reprintNumber: 1, status: "PRINTED", printedAt: new Date() } });
    const legadoImprimiu = await order(ctx);
    await setJob(legadoImprimiu, { status: "FAILED", createdAt: ago(50) });
    await prisma.order.update({ where: { id: legadoImprimiu }, data: { printedAt: new Date() } });
    const daVizinha = await order(other);
    await setJob(daVizinha, { status: "FAILED", createdAt: ago(5) });

    await seen(ctx, 0);
    const res = await health(ctx.owner);
    expect(res.statusCode).toBe(200);
    expect(json(res)).toEqual({
      mode: "QUEUE",
      printers: 1,
      printersOnline: 1,
      failed: 1,
      stale: 1,
      waiting: 2,
      problemOrderIds: [parado, falhou, esperando, leaseVencida],
      status: "FAILING",
    });
    expect(Object.keys(json(res)).sort()).toEqual(["failed", "mode", "printers", "printersOnline", "problemOrderIds", "stale", "status", "waiting"]); // nada de dado pessoal
    expect(json(await health(other.owner))).toMatchObject({ failed: 1, problemOrderIds: [daVizinha] }); // cada loja vê só a sua
  });

  it("LEGACY: só impressoras contam (não há fila); tíquete falho não vira alarme", async () => {
    const ctx = await setup("loja-legado", "LEGACY");
    const id = await order(ctx);
    await setJob(id, { status: "FAILED" });
    await seen(ctx, 0);
    expect(json(await health(ctx.owner))).toEqual({ mode: "LEGACY", printers: 1, printersOnline: 1, failed: 0, stale: 0, waiting: 0, problemOrderIds: [], status: "OK" });
    await seen(ctx, 30);
    expect(json(await health(ctx.owner))).toMatchObject({ mode: "LEGACY", printersOnline: 0, status: "OFFLINE" });
  });

  it("acesso: sem sessão 401; funcionário da área Pedidos lê; funcionário sem a área Pedidos recebe 403", async () => {
    const ctx = await setup("loja-acesso");
    expect((await health()).statusCode).toBe(401);
    expect((await health(await staffCookie(ctx, "COZINHA"))).statusCode).toBe(200);
    const entregador = await health(await staffCookie(ctx, "ENTREGADOR"));
    expect(entregador.statusCode).toBe(403);
    expect(json(entregador).code).toBe("STAFF_AREA_FORBIDDEN");
  });

  it("\"Imprimir de novo\": FAILED volta à fila (tentativas zeradas, já disponível), é auditado com a origem, acorda a impressora e sai do aviso", async () => {
    const ctx = await setup("loja-de-novo");
    const id = await order(ctx);
    const original = await kitchenJob(id);
    await prisma.printJob.update({ where: { id: original.id }, data: { maxAttempts: 1 } });
    const got = json(await claim(ctx.token)).job;
    expect(got.id).toBe(original.id);
    expect((await ack(ctx.token, got.id, { status: "FAILED", code: "NO_PAPER" })).statusCode).toBe(200);
    expect((await kitchenJob(id)).status).toBe("FAILED");
    await prisma.printJob.update({ where: { id: original.id }, data: { createdAt: new Date(Date.now() - 13 * HOUR) } }); // falhou há 13 h
    await seen(ctx, 0);
    expect(json(await health(ctx.owner))).toMatchObject({ failed: 1, problemOrderIds: [id], status: "FAILING" });

    const device: string[] = [];
    subscribe(ctx.storeId, { readyState: 1, OPEN: 1, send: (m: string) => device.push(m), on: vi.fn() } as never, "DEVICE");
    const staff = await staffCookie(ctx, "COZINHA");
    const [a, b] = await Promise.all([printNow(staff, original.id), printNow(staff, original.id)]);
    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
    const back = await kitchenJob(id);
    expect(back).toMatchObject({ status: "PENDING", attempts: 0, lastErrorCode: null, claimedByTokenId: null, leaseUntil: null });
    expect(back.availableAt.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
    expect(back.resumedAt).not.toBeNull();
    expect(device.filter((m) => JSON.parse(m).type === "print.available")).toHaveLength(1); // 2 cliques = 1 efeito
    await vi.waitFor(
      async () => {
        const logs = await prisma.auditLog.findMany({ where: { storeId: ctx.storeId, action: "print.print_now", targetId: original.id } });
        expect(logs).toHaveLength(1);
        expect(logs[0].metadata).toMatchObject({ from: "FAILED", code: "NO_PAPER" });
      },
      { timeout: 10_000, interval: 100 },
    );
    expect(json(await health(ctx.owner))).toMatchObject({ failed: 0, problemOrderIds: [], status: "OK" });

    // A janela de 12 h recomeça no "Imprimir de novo": o tíquete criado há 13 h sai, não vira STALE.
    const again = json(await claim(ctx.token)).job;
    expect(again.id).toBe(original.id);
    expect(again.attempt).toBe(1);
    expect((await ack(ctx.token, again.id, { status: "PRINTED" })).statusCode).toBe(200);
    expect((await printNow(ctx.owner, original.id)).statusCode).toBe(200); // já impresso: idempotente
    expect((await kitchenJob(id)).status).toBe("PRINTED");
  });

  it("\"Imprimir de novo\" com o pedido cancelado: 409 ORDER_CANCELED e o tíquete continua FAILED", async () => {
    const ctx = await setup("loja-cancelado");
    const id = await order(ctx);
    const job = await setJob(id, { status: "FAILED", attempts: 3 });
    const canceled = await app.inject({ method: "POST", url: `/api/orders/${id}/cancel`, headers: { cookie: ctx.owner }, payload: { reason: { code: "ITEM_EM_FALTA" } } });
    expect(canceled.statusCode, canceled.body).toBeLessThan(300);
    const res = await printNow(ctx.owner, job.id);
    expect(res.statusCode).toBe(409);
    expect(json(res).code).toBe("ORDER_CANCELED");
    expect((await kitchenJob(id)).status).toBe("FAILED");
  });

  it("\"Imprimir de novo\": loja em LEGACY recusa; outra loja recebe 404 idêntico ao inexistente; CANCELED não volta", async () => {
    const legacy = await setup("loja-legado-falha", "LEGACY");
    const idL = await order(legacy);
    const jobL = await setJob(idL, { status: "FAILED" });
    const res = await printNow(legacy.owner, jobL.id);
    expect(res.statusCode).toBe(409);
    expect(json(res).code).toBe("PRINT_MODE_LEGACY");

    const a = await setup("loja-a-falha");
    const b = await setup("loja-b-falha");
    const idA = await order(a);
    const jobA = await setJob(idA, { status: "FAILED" });
    const cross = await printNow(b.owner, jobA.id);
    expect(cross.statusCode).toBe(404);
    expect(cross.body).toBe((await printNow(b.owner, "inexistente")).body);
    expect((await kitchenJob(idA)).status).toBe("FAILED");

    await setJob(idA, { status: "CANCELED" });
    const notBack = await printNow(a.owner, jobA.id);
    expect(notBack.statusCode).toBe(409);
    expect(json(notBack).code).toBe("PRINT_JOB_NOT_STALE");
  });
});
