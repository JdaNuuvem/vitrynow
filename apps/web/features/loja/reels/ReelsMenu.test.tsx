import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Category } from "@/core/domain/storefront";
import { ReelsMenu } from "./ReelsMenu";
import type { PublicReel } from "./useReels";

// MODELO REELS: um prato por tela; vídeo quando há Reel; abas de categoria; "Adicionar" usa o carrinho da página.
const categories = [
  { id: "c1", name: "Ramen", icon: null, products: [
    { id: "p1", name: "Shoyu", description: "Caldo de soja", imageUrl: "/img/shoyu.webp", priceCents: 3990, additionals: [] },
    { id: "p2", name: "Tonkotsu", description: null, imageUrl: null, priceCents: 4290, additionals: [] },
  ] },
  { id: "c2", name: "Bebidas", icon: null, products: [{ id: "p3", name: "Chá gelado", description: null, imageUrl: null, priceCents: 990, soldOut: true, additionals: [] }] },
] as unknown as Category[];
const reels: PublicReel[] = [{ id: "r1", videoUrl: "/media/v.mp4", posterUrl: "/media/p.webp", durationMs: 8000, product: { id: "p2", name: "Tonkotsu", description: null, priceCents: 4290, promoCents: null, imageUrl: null, soldOut: false } }];

function setup(closed = false) {
  const onAdd = vi.fn();
  const onOpen = vi.fn();
  const onShowList = vi.fn();
  const view = render(<ReelsMenu storeName="Ramenku" storeSlug="ramenku" logoUrl={null} categories={categories} reels={reels} quantityByProduct={{ p1: 2 }} closed={closed} onAdd={onAdd} onOpen={onOpen} onShowList={onShowList} />);
  return { onAdd, onOpen, onShowList, ...view };
}

describe("cardápio no modelo Reels", () => {
  beforeEach(() => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("mantém nota e ações sociais no prato com vídeo e preserva a compra dos pratos com foto", async () => {
    const { container, onAdd } = setup();
    const videoDish = screen.getByRole("article", { name: "Tonkotsu" });
    const title = within(videoDish).getByRole("heading", { name: "Tonkotsu" });
    const rating = within(videoDish).getByRole("img", { name: /Avaliação ilustrativa/ });
    expect(title.nextElementSibling).toBe(rating);
    const social = within(videoDish).getByRole("group", { name: "Ações do prato" });
    fireEvent.click(within(social).getByRole("button", { name: "Compartilhar Tonkotsu" }));
    const link = await within(social).findByRole("textbox", { name: "Copie o link do prato" });
    expect(link).toHaveValue(`${window.location.origin}/loja/ramenku?reel=p2`);
    fireEvent.keyDown(link, { key: "ArrowDown" });
    expect(videoDish).toBeVisible();
    fireEvent.click(within(social).getByRole("button", { name: "Fechar link" }));
    expect(within(videoDish).getByRole("button", { name: "Ligar o som" })).toBeEnabled();
    expect(within(videoDish).getByRole("button", { name: "Adicionar Tonkotsu" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Próximo produto" }));
    expect(container.querySelector(".reel-social")).not.toBeInTheDocument();
    expect(container.querySelector(".reel-rating")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Adicionar Shoyu" }));
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ id: "p1" }));
  });

  it("prioriza os vídeos dentro da categoria e apresenta somente o produto atual aos leitores de tela", () => {
    const { container } = setup();
    const names = [...container.querySelectorAll(".reels-menu__slide h2")].map((heading) => heading.textContent);
    expect(names).toEqual(["Tonkotsu", "Shoyu", "Chá gelado"]);
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(container.querySelectorAll("video")).toHaveLength(1);
    const groups = within(screen.getByRole("navigation", { name: "Categorias" }));
    expect(groups.getAllByRole("button").map((button) => button.textContent)).toEqual(["Ramen", "Bebidas"]);
    expect(groups.getByRole("button", { name: "Ramen" })).toHaveAttribute("aria-current", "true");
  });

  it("abre o detalhe, avança, adiciona ao mesmo carrinho e desativa a compra do produto esgotado", () => {
    const { onAdd, onOpen } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Detalhes" }));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: "p2" }));
    fireEvent.click(screen.getByRole("button", { name: "Próximo produto" }));
    const add = screen.getByRole("button", { name: "Adicionar Shoyu" });
    fireEvent.click(add);
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ id: "p1" }));
    expect(add).toHaveTextContent("Adicionar (2)");
    fireEvent.click(screen.getByRole("button", { name: "Bebidas" }));
    expect(screen.getByRole("button", { name: "Esgotado Chá gelado" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Bebidas" })).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("button", { name: "Próximo produto" })).toBeDisabled();
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it("responde às setas e à rolagem do feed, sem mover o documento da loja", () => {
    setup();
    const feed = screen.getByRole("region", { name: "Produtos do cardápio" });
    fireEvent.keyDown(feed, { key: "ArrowDown" });
    expect(screen.getByRole("article", { name: "Shoyu" })).toBeVisible();
    fireEvent.keyDown(feed, { key: "ArrowUp" });
    expect(screen.getByRole("article", { name: "Tonkotsu" })).toBeVisible();
    Object.defineProperty(feed, "clientHeight", { value: 310 });
    fireEvent.scroll(feed, { target: { scrollTop: 620 } });
    expect(screen.getByRole("article", { name: "Chá gelado" })).toBeVisible();
  });

  it("oferece a lista quando a loja está fechada e mantém a compra desabilitada", () => {
    const { onAdd, onShowList } = setup(true);
    const add = screen.getByRole("button", { name: "Fechado Tonkotsu" });
    expect(add).toBeDisabled();
    fireEvent.click(add);
    expect(onAdd).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Ver em lista" }));
    expect(onShowList).toHaveBeenCalledOnce();
  });

  it("pausa um vídeo coberto por outro painel e preserva seu índice", () => {
    const props = { storeName: "Ramenku", logoUrl: null, categories, reels, quantityByProduct: {}, closed: false,
      onAdd: vi.fn(), onOpen: vi.fn(), onShowList: vi.fn() };
    const { container, rerender } = render(<ReelsMenu {...props} />);
    expect(container.querySelector("video")).not.toBeNull();
    rerender(<ReelsMenu {...props} covered />);
    expect(container.querySelector("video")).toBeNull();
    expect(screen.getByRole("article", { name: "Tonkotsu" })).toBeVisible();
  });

  it("mantém o prato selecionado se os vídeos chegarem depois e mudarem a ordem da categoria", () => {
    const props = { storeName: "Ramenku", logoUrl: null, categories, quantityByProduct: {}, closed: false,
      onAdd: vi.fn(), onOpen: vi.fn(), onShowList: vi.fn() };
    const { rerender } = render(<ReelsMenu {...props} reels={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Próximo produto" }));
    expect(screen.getByRole("article", { name: "Tonkotsu" })).toBeVisible();
    rerender(<ReelsMenu {...props} reels={reels} />);
    expect(screen.getByRole("article", { name: "Tonkotsu" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Produto anterior" })).toBeDisabled();
  });
});
