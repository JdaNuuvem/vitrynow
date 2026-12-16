// REELS: métricas do vídeo (começou a tocar, assistiu até o fim, pôs no carrinho), por origem (cardápio da loja ou da mesa).
// Só contadores; o excesso da mesma origem não conta; vídeo não publicado = 404; o painel vê os totais da própria loja.
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@meucardapio/db";
import { resetLimits } from "../src/lib/slidingLimit";
import { makeApp, registerStore, resetDb } from "./helpers";

describe("Reels: métricas de visualização", () => {
  let app: ReturnType<typeof makeApp>;
  beforeEach(async () => {
    resetLimits();
    process.env.REELS_ENABLED = "true";
    app = makeApp();
    await app.ready();
  });
  afterEach(async () => {
    await app.close();
    await resetDb();
    delete process.env.REELS_ENABLED;
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });
  const json = (r: { body: string }) => JSON.parse(r.body);

  async function lojaComVideo(status: "PUBLISHED" | "READY" = "PUBLISHED") {
    const { cookie, response } = await registerStore(app);
    const store = json(response).store as { id: string; slug: string };
    const productId = (await prisma.product.create({ data: { storeId: store.id, name: "Ramen", priceCents: 4500 } })).id;
    const reel = await prisma.reel.create({ data: { storeId: store.id, productId, status, keyBase: `stores/${store.id}/reels/x`, originalBytes: 10, publishedAt: status === "PUBLISHED" ? new Date() : null } });
    return { cookie: cookie!, store, reelId: reel.id };
  }
  const send = (slug: string, reelId: string, type: string, source: string, ip = "198.51.100.7") =>
    app.inject({ method: "POST", url: `/stores/${slug}/reels/${reelId}/events`, remoteAddress: ip, payload: { type, source } });

  it("conta por tipo e origem; repetição da mesma origem no minuto não conta; painel soma e separa a mesa", async () => {
    const l = await lojaComVideo();
    expect(json(await send(l.store.slug, l.reelId, "view", "MENU"))).toEqual({ counted: true });
    expect(json(await send(l.store.slug, l.reelId, "view", "MENU"))).toEqual({ counted: false });
    expect((await send(l.store.slug, l.reelId, "view", "TABLE", "198.51.100.8")).statusCode).toBe(202);
    await send(l.store.slug, l.reelId, "complete", "TABLE", "198.51.100.8");
    await send(l.store.slug, l.reelId, "add", "TABLE", "198.51.100.8");
    await send(l.store.slug, l.reelId, "view", "MENU", "198.51.100.9");

    const stats = json(await app.inject({ method: "GET", url: "/api/reels/stats", headers: { cookie: l.cookie } }));
    expect(stats).toEqual({ days: 30, stats: [{ reelId: l.reelId, views: 3, completions: 1, adds: 1, tableViews: 1, tableAdds: 1 }] });
  });

  it("vídeo não publicado, de outra loja ou corpo inválido não conta; outra loja não vê os números", async () => {
    const draft = await lojaComVideo("READY");
    expect((await send(draft.store.slug, draft.reelId, "view", "MENU")).statusCode).toBe(404);
    const l = await lojaComVideo();
    expect((await send(draft.store.slug, l.reelId, "view", "MENU", "198.51.100.20")).statusCode).toBe(404);
    expect((await send(l.store.slug, l.reelId, "like", "MENU")).statusCode).toBe(400);
    expect((await send(l.store.slug, l.reelId, "view", "ELSEWHERE")).statusCode).toBe(400);
    await send(l.store.slug, l.reelId, "view", "MENU", "198.51.100.21");
    expect(json(await app.inject({ method: "GET", url: "/api/reels/stats", headers: { cookie: draft.cookie } })).stats).toEqual([]);
    expect(await prisma.reelStat.count()).toBe(1);
  });
});
