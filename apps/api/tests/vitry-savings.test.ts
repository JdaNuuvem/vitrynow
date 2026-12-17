// "Quanto você economizou ao usar a Vitry" (16/12/2026): GET /api/reports/savings = 25% do faturamento das vendas de entrega e retirada
// fora do iFood, desde sempre e no mês corrente. Mesma definição de venda do relatório (API-21). Só o dono.
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { IFOOD_COMMISSION_PERCENT, savedCentsFor } from "@meucardapio/shared-types";
import { resetLimits } from "../src/lib/slidingLimit";
import { makeApp, registerStore, resetDb } from "./helpers";

const DAY = 24 * 60 * 60 * 1000;

describe("economia ao usar a Vitry", () => {
  let app: ReturnType<typeof makeApp>;
  let seq = 0;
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
  const json = (r: { body: string }) => JSON.parse(r.body);

  async function loja() {
    const { cookie, response } = await registerStore(app);
    const store = json(response).store as { id: string };
    const email = `s-${Math.random().toString(36).slice(2, 8)}@t.com`;
    const password = `t-${randomUUID()}`; // gerada na hora: nenhuma senha escrita no arquivo
    await app.inject({ method: "POST", url: "/api/users", headers: { cookie: cookie! }, payload: { email, password } });
    const staff = ((await app.inject({ method: "POST", url: "/auth/login", payload: { email, password } })).headers["set-cookie"] as string).split(";")[0];
    return { owner: cookie!, staff, storeId: store.id };
  }

  type Mk = { type?: "DELIVERY" | "BALCAO" | "MESA"; status?: "PENDENTE" | "CONFIRMADO" | "CONCLUIDO" | "CANCELADO"; source?: "CLIENTE" | "PAINEL" | "QR_MESA" | "IFOOD"; total: number; tip?: number; ago?: number; awaiting?: boolean };
  async function pedido(storeId: string, o: Mk) {
    seq += 1;
    const createdAt = new Date(Date.now() - (o.ago ?? 0));
    await prisma.order.create({
      data: {
        storeId, code: `E${String(seq).padStart(4, "0")}`, type: o.type ?? "DELIVERY", status: o.status ?? "CONCLUIDO", source: o.source ?? "CLIENTE",
        totalCents: o.total, subtotalCents: o.total - (o.tip ?? 0), tipCents: o.tip ?? 0, awaitingPayment: o.awaiting ?? false, createdAt, updatedAt: createdAt,
      },
    });
  }
  const economia = (cookie?: string) => app.inject({ method: "GET", url: "/api/reports/savings", headers: cookie ? { cookie } : {} });

  it("regra única: 25% do faturamento, arredondado ao centavo", () => {
    expect(IFOOD_COMMISSION_PERCENT).toBe(25);
    expect([savedCentsFor(0), savedCentsFor(1), savedCentsFor(2), savedCentsFor(9999), savedCentsFor(16000)]).toEqual([0, 0, 1, 2500, 4000]);
  });

  it("soma 25% das vendas de entrega e retirada fora do iFood (cardápio e painel); deixa de fora mesa, iFood, cancelado, em aberto, Pix aguardando e outra loja", async () => {
    const a = await loja();
    const b = await loja();
    await pedido(a.storeId, { total: 10_000, tip: 1_000 }); // entrega pelo cardápio: conta 9.000 (gorjeta é do entregador)
    await pedido(a.storeId, { type: "BALCAO", status: "CONFIRMADO", total: 4_000 }); // retirada: conta
    await pedido(a.storeId, { source: "PAINEL", total: 2_000 }); // lançado no painel: conta
    await pedido(a.storeId, { total: 1_000, ago: 40 * DAY }); // mês passado: só no "desde sempre"
    await pedido(a.storeId, { type: "MESA", source: "QR_MESA", total: 5_000 }); // mesa: fora
    await pedido(a.storeId, { source: "IFOOD", total: 8_000 }); // veio pelo iFood: fora
    await pedido(a.storeId, { status: "CANCELADO", total: 3_000 }); // cancelado: fora
    await pedido(a.storeId, { status: "PENDENTE", total: 3_000 }); // em aberto: fora
    await pedido(a.storeId, { status: "CONFIRMADO", awaiting: true, total: 3_000 }); // Pix aguardando: fora
    await pedido(b.storeId, { total: 50_000 }); // outra loja: fora

    const r = await economia(a.owner);
    expect(r.statusCode, r.body).toBe(200);
    const body = json(r);
    expect(body).toMatchObject({
      commissionPercent: 25,
      allTime: { orderCount: 4, revenueCents: 16_000, savedCents: 4_000 },
      thisMonth: { orderCount: 3, revenueCents: 15_000, savedCents: 3_750 },
    });
    expect(body.thisMonth.from).toMatch(/^\d{4}-\d{2}-01$/);
    expect(new Date(body.allTime.since).getTime()).toBeLessThan(Date.now() - 39 * DAY);
  });

  it("loja sem vendas: tudo zero e `since` nulo", async () => {
    const a = await loja();
    expect(json(await economia(a.owner))).toMatchObject({
      allTime: { orderCount: 0, revenueCents: 0, savedCents: 0, since: null },
      thisMonth: { orderCount: 0, revenueCents: 0, savedCents: 0 },
    });
  });

  it("é dinheiro: só o dono vê (STAFF 403, sem sessão 401)", async () => {
    const a = await loja();
    expect((await economia(a.staff)).statusCode).toBe(403);
    expect((await economia()).statusCode).toBe(401);
  });
});
