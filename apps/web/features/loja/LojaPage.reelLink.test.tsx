import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Menu } from "@/core/domain/storefront";
import { LojaRoot } from "./LojaRoot";

const products = ["Shoyu", "Tonkotsu"].map((name) => ({
  id: name.toLowerCase(), name, description: null, imageUrl: null, priceCents: 4000, additionals: [],
}));
const reels = products.map((product) => ({
  id: "video-" + product.id, videoUrl: "/" + product.id + ".mp4", posterUrl: "/poster.webp", durationMs: 8000,
  product: { ...product, promoCents: null, soldOut: false },
}));

function visit(query: string, layout: "CLASSIC" | "REELS", hasReels: boolean) {
  window.history.replaceState(null, "", "/loja/ramenku" + query);
  const menu: Menu = {
    store: { name: "Ramenku", slug: "ramenku", logoUrl: null, coverImageUrl: null, primaryColor: null,
      address: null, whatsapp: null, openingHours: null, minOrderCents: null, deliveryEnabled: true,
      pickupEnabled: true, acceptingOrders: true, deliveryFeeCents: 0, menuLayout: layout, hasReels },
    categories: [{ id: "ramens", name: "Ramens", icon: null, products }],
  };
  render(<LojaRoot slug="ramenku" initialMenu={menu} />);
}

beforeEach(() => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("links públicos de Reels", () => {
  it("abre o feed de fotos na lista clássica e mantém a posição ao alternar de visualização", async () => {
    visit("", "CLASSIC", false);
    const open = () => fireEvent.click(screen.getByRole("button", { name: "Ver em Reels" }));
    open();
    fireEvent.click(screen.getByRole("button", { name: "Próximo produto" }));
    expect(screen.getByLabelText("Produto 2 de 2")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Ver em lista" }));
    expect(screen.getByRole("button", { name: "Ver em Reels" })).toBeVisible();
    open();
    expect(screen.getByLabelText("Produto 2 de 2")).toBeVisible();
  });

  it.each(["CLASSIC", "REELS"] as const)("abre o vídeo do prato no modelo %s uma única vez, mesmo com o catálogo em cache", async (layout) => {
    let complete!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => { complete = resolve; });
    const fetcher = vi.fn().mockReturnValue(pending);
    vi.stubGlobal("fetch", fetcher);
    visit("?reels=1&reel=tonkotsu", layout, false);
    expect(fetcher).toHaveBeenCalledWith(expect.stringContaining("/stores/ramenku/reels"), expect.anything());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Voltar ao cardápio" })).not.toBeInTheDocument();
    await act(async () => complete(Response.json({ reels })));
    const viewer = await screen.findByRole("dialog", { name: "Pratos em vídeo" });
    expect(within(viewer).getByRole("heading", { name: "Tonkotsu" })).toBeVisible();
    expect(viewer.querySelector("video")).toHaveAttribute("src", "/tonkotsu.mp4");
    fireEvent.click(within(viewer).getByRole("button", { name: "Voltar ao cardápio" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Ramenku" })).toBeVisible();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["sem vídeo publicado para este prato", () => Promise.resolve(Response.json({ reels: [reels[0]] }))],
    ["com a consulta de vídeos indisponível", () => Promise.reject(new Error("offline"))],
  ] as const)("abre o detalhe do próprio prato %s", async (_scenario, fetcher) => {
    vi.stubGlobal("fetch", vi.fn(fetcher));
    visit("?reel=tonkotsu", "CLASSIC", true);
    const back = await screen.findByRole("button", { name: "Voltar ao cardápio" });
    expect(screen.getByRole("heading", { name: "Tonkotsu" })).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(back);
    expect(screen.getByRole("button", { name: "Tonkotsu" })).toBeVisible();
  });

  it("mostra a lista se o produto foi retirado, sem abrir outro vídeo", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ reels })));
    visit("?reel=retirado", "REELS", true);
    expect(await screen.findByRole("button", { name: "Ver em Reels" })).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("permite voltar ao modelo Reels após consultar um prato cujo vídeo foi removido", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ reels: [] })));
    visit("?reel=tonkotsu", "REELS", true);
    const back = await screen.findByRole("button", { name: "Voltar ao cardápio" });
    expect(screen.getByRole("heading", { name: "Tonkotsu" })).toBeVisible();
    fireEvent.click(back);
    expect(screen.getByRole("button", { name: "Ver em lista" })).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("preserva o acesso genérico ao primeiro Reel publicado", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ reels })));
    visit("?reels=1", "CLASSIC", true);
    const viewer = await screen.findByRole("dialog", { name: "Pratos em vídeo" });
    expect(within(viewer).getByRole("heading", { name: "Shoyu" })).toBeVisible();
  });
});
