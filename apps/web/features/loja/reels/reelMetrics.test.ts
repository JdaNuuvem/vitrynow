import { beforeEach, expect, it, vi } from "vitest";
import { resetReelMetrics, trackReelEvent } from "./reelMetrics";

const apiFetch = vi.hoisted(() => vi.fn(async () => new Response(null, { status: 202 })));
vi.mock("@/lib/api", () => ({ apiFetch }));

beforeEach(() => {
  apiFetch.mockClear();
  resetReelMetrics();
  sessionStorage.clear();
});

it("manda cada tipo uma vez por vídeo e origem nesta aba, sem dado de quem assistiu", () => {
  trackReelEvent("ramenku", "r1", "view", "MENU");
  trackReelEvent("ramenku", "r1", "view", "MENU");
  trackReelEvent("ramenku", "r1", "view", "TABLE");
  trackReelEvent("ramenku", "r1", "complete", "MENU");
  expect(apiFetch).toHaveBeenCalledTimes(3);
  expect(apiFetch).toHaveBeenCalledWith("/stores/ramenku/reels/r1/events", { method: "POST", body: JSON.stringify({ type: "view", source: "MENU" }), keepalive: true });

  resetReelMetrics(); // recarregar a página: o sessionStorage ainda lembra
  trackReelEvent("ramenku", "r1", "view", "MENU");
  expect(apiFetch).toHaveBeenCalledTimes(3);
});

it("falha da métrica nunca quebra o vídeo", async () => {
  apiFetch.mockRejectedValueOnce(new Error("offline"));
  expect(() => trackReelEvent("ramenku", "r2", "add", "MENU")).not.toThrow();
  await Promise.resolve();
});
