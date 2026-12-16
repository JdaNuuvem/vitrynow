import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Menu } from "@/core/domain/storefront";
import { resetReelMetrics } from "@/features/loja/reels/reelMetrics";
import { MesaCardapioPage } from "./MesaCardapioPage";

// REELS NA MESA: o mesmo cardápio em vídeo de tela cheia da loja, mostrando a mesa; o carrinho é o da mesa e a métrica sai como TABLE.
const request = vi.hoisted(() => vi.fn());
const apiFetch = vi.hoisted(() => vi.fn());
vi.mock("./storeOperations", () => ({ operationRequest: request }));
vi.mock("@/lib/api", () => ({ apiFetch }));

const path = "/stores/ramenku/tables/teste";
const menu: Menu = {
  store: { name: "Ramenku", slug: "ramenku", logoUrl: null, coverImageUrl: null, primaryColor: null, address: null,
    whatsapp: null, openingHours: null, minOrderCents: null, deliveryEnabled: true, pickupEnabled: false,
    acceptingOrders: true, deliveryFeeCents: 0, hasReels: true },
  categories: [{ id: "ramen", name: "Ramen", icon: null, products: [
    { id: "shoyu", name: "Shoyu", description: null, imageUrl: null, priceCents: 4000, additionals: [] },
  ] }],
} as unknown as Menu;
const reel = { id: "r1", videoUrl: "/v.mp4", posterUrl: "/p.webp", durationMs: 8000, product: { id: "shoyu", name: "Shoyu", description: null, priceCents: 4000, promoCents: null, imageUrl: null, soldOut: false } };

beforeEach(() => {
  request.mockReset();
  apiFetch.mockReset();
  resetReelMetrics();
  sessionStorage.clear();
  localStorage.clear();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  request.mockImplementation(async (url: string) => {
    if (url === path + "/menu") return { ok: true, data: { ...menu, table: { label: "07" }, qr: { orderingEnabled: true, needsApproval: true } } };
    if (url === path + "/orders") return { ok: true, data: { code: "0001" } };
    return { ok: true, data: { orders: [] } };
  });
  apiFetch.mockImplementation(async (url: string) => url.endsWith("/reels")
    ? new Response(JSON.stringify({ reels: [reel] }), { status: 200 })
    : new Response(JSON.stringify({ counted: true }), { status: 202 }));
});
afterEach(() => { vi.restoreAllMocks(); });

it("abre o vídeo na mesa, mostra a mesa e o pedido do vídeo vai para a mesa (métrica TABLE)", async () => {
  render(<MesaCardapioPage slug="ramenku" token="teste" />);
  const services = await screen.findByRole("navigation", { name: "Serviços da mesa" });
  fireEvent.click(within(services).getByRole("button", { name: "Ver em vídeo" }));
  const reels = await screen.findByRole("region", { name: "Cardápio de Ramenku" });
  expect(within(reels).getByText("Mesa 07")).toBeVisible();
  await waitFor(() => expect(within(reels).getByRole("button", { name: "Ligar o som" })).toBeVisible()); // o vídeo chegou

  fireEvent.click(within(reels).getByRole("button", { name: "Adicionar Shoyu" }));
  expect(apiFetch).toHaveBeenCalledWith("/stores/ramenku/reels/r1/events", expect.objectContaining({ method: "POST", body: JSON.stringify({ type: "add", source: "TABLE" }) }));

  fireEvent.click(screen.getByRole("button", { name: /Ver carrinho/ }));
  fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
  const review = screen.getByRole("dialog", { name: "Revisar pedido da mesa" });
  fireEvent.click(within(review).getByRole("button", { name: /Enviar pedido/ }));
  await waitFor(() => expect(request).toHaveBeenCalledWith(path + "/orders", "POST",
    expect.objectContaining({ items: [expect.objectContaining({ productId: "shoyu", quantity: 1 })] }), { "x-device-token": expect.any(String), "idempotency-key": expect.stringMatching(/^mesa-[0-9a-f]{32}$/) }));

  fireEvent.click(within(screen.getByRole("region", { name: "Cardápio de Ramenku" })).getByRole("button", { name: /Ver em lista/ }));
  expect(screen.queryByRole("region", { name: "Cardápio de Ramenku" })).not.toBeInTheDocument();
});
