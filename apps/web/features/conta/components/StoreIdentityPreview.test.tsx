import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoreSettings } from "@/core/domain/store";
import { useStoreCatalog } from "@/features/shell/StoreProvider";
import { StoreIdentityPreview } from "./StoreIdentityPreview";

vi.mock("@/features/shell/StoreProvider", () => ({ useStoreCatalog: vi.fn() }));

// A prévia da Aparência acompanha o modelo escolhido: clássico (cabeçalho + categorias) ou Reels (o feed do cardápio).
const store = { id: "s1", name: "Ramenku", slug: "ramenku", logoUrl: null, coverImageUrl: null, menuLayout: "CLASSIC" } as unknown as StoreSettings;
const draft = { url: "", file: null };
const props = { store, primaryColor: "#c0392b", logo: draft, cover: draft };

describe("prévia da Aparência", () => {
  beforeEach(() => {
    vi.mocked(useStoreCatalog).mockReturnValue({ categories: [], error: null });
  });
  afterEach(() => { vi.useRealTimers(); });
  it("modelo clássico mostra a amostra da lista", () => {
    render(<StoreIdentityPreview store={store} primaryColor="#c0392b" logo={draft} cover={draft} />);
    expect(screen.getByText(/Prévia ilustrativa/)).toBeInTheDocument();
    expect(document.querySelectorAll(".loja__item")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Bebidas" }));
    expect(screen.getByText("Chá verde")).toBeInTheDocument();
    expect(screen.getByText("Ver carrinho")).toBeInTheDocument();
    expect(document.querySelector(".reels-menu")).toBeNull();
  });
  it("usa só produtos publicados e aplica a preferência de ocultar esgotados", () => {
    const product = { id: "1", name: "Suco", description: null, imageUrl: null, priceCents: 720, active: true, featured: false, additionals: [] };
    vi.mocked(useStoreCatalog).mockReturnValue({ error: null, categories: [
      { id: "c", name: "Sucos", icon: null, products: [
        product,
        { ...product, id: "2", name: "Inativo", active: false },
        { ...product, id: "3", name: "Sem estoque", soldOut: true },
        { ...product, id: "4", name: "Adicional", sellAlone: false, featured: true },
      ] },
    ] });
    render(<StoreIdentityPreview {...props} store={{ ...store, hideSoldOutProducts: true }} />);
    expect(screen.getByText("Suco")).toBeInTheDocument();
    expect(screen.queryByText(/Inativo|Sem estoque|Adicional|Prévia ilustrativa/)).toBeNull();
    expect(document.querySelector(".loja__cover img")).toBeNull();
    expect(document.querySelector(".menu-opening .loja__cover--empty")).not.toBeNull();
    expect(screen.queryByText("Ver carrinho")).toBeNull();
  });
  it("acompanha a reposição do estoque e o início e o fim de uma promoção sem recarregar", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T10:00:00Z"));
    const product = { id: "1", name: "Café", description: null, imageUrl: null, priceCents: 800, active: true, featured: false, additionals: [] };
    vi.mocked(useStoreCatalog).mockReturnValue({ error: null, categories: [
      { id: "c", name: "Cafeteria", icon: null, products: [
        { ...product, soldOut: true, soldOutUntil: "2026-12-15T10:00:00Z", promoCents: 550,
          promoStartsAt: "2026-12-15T10:00:01Z", promoEndsAt: "2026-12-15T10:00:02Z" },
        { ...product, id: "2", name: "Chá", priceCents: 400, soldOut: true, soldOutUntil: "2026-12-15T10:00:01Z" },
      ] },
    ] });
    render(<StoreIdentityPreview {...props} store={{ ...store, hideSoldOutProducts: true }} />);
    expect(screen.getByText("Café")).toBeInTheDocument();
    expect(screen.getByText("R$ 8,00")).toBeInTheDocument();
    expect(screen.queryByText("Chá")).toBeNull();
    act(() => { vi.advanceTimersByTime(1000); });
    expect(screen.getByText("Chá")).toBeInTheDocument();
    expect(screen.getByText("R$ 5,50")).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(1000); });
    expect(screen.queryByText("R$ 5,50")).toBeNull();
    expect(screen.getByText("R$ 8,00")).toBeInTheDocument();
  });
  it("mantém todos os produtos da categoria acessíveis após o sexto item no celular e no desktop", () => {
    const products = Array.from({ length: 8 }, (_, i) => ({
      id: String(i), name: `Prato ${i + 1}`, description: null, imageUrl: null, priceCents: 1790, active: true, featured: false, additionals: [],
    }));
    vi.mocked(useStoreCatalog).mockReturnValue({ error: null, categories: [
      { id: "c", name: "Almoço", icon: null, products },
    ] });
    render(<StoreIdentityPreview {...props} />);
    for (const name of ["Celular", "Desktop"]) {
      fireEvent.click(screen.getByRole("button", { name }));
      expect(screen.getByText("8 itens")).toBeInTheDocument();
      expect(screen.getAllByRole("article")).toHaveLength(8);
      expect(screen.getByRole("button", { name: "Prato 8" })).toBeDisabled();
    }
  });
  it.each(["https://exemplo.com/media", "/media"])("preserva o logotipo e o banner enviados pela API em %s", (base) => {
    const logoUrl = `${base}/stores/s1/11111111-1111-4111-8111-111111111111-256.webp`;
    const coverImageUrl = `${base}/stores/s1/22222222-2222-4222-8222-222222222222-1920.webp`;
    const { container } = render(<StoreIdentityPreview {...props} store={{ ...store, logoUrl, coverImageUrl }}
      logo={{ url: logoUrl, file: null }} cover={{ url: coverImageUrl, file: null }} />);
    expect(container.querySelector(".store-wordmark__logo")).toHaveAttribute("src", logoUrl);
    expect(container.querySelector(".dish-orbit__backdrop--cover img")).toHaveAttribute("src", coverImageUrl);
  });
  it("isola falhas do logotipo e da capa e limpa o aviso quando o rascunho muda", () => {
    const logo = { url: "https://exemplo.com/logo.png", file: null };
    const cover = { url: "https://exemplo.com/capa.png", file: null };
    const { container, rerender } = render(<StoreIdentityPreview {...props} logo={logo} cover={cover} />);
    fireEvent.error(container.querySelector(".loja__item-media img")!);
    expect(screen.queryByText(/não carregou/)).toBeNull();
    fireEvent.error(container.querySelector(".store-wordmark__logo")!);
    expect(screen.getByText(/logotipo não carregou/)).toBeInTheDocument();
    expect(container.querySelector(".store-wordmark__initial")).toHaveTextContent("R");
    fireEvent.error(container.querySelector(".dish-orbit__backdrop--cover img")!);
    expect(screen.getByText(/banner não carregou/)).toBeInTheDocument();
    expect(container.querySelector(".dish-orbit__backdrop--cover")).toBeNull();
    rerender(<StoreIdentityPreview {...props} />);
    expect(screen.queryByText(/não carregou/)).toBeNull();
  });
  it("alterna o enquadramento e o feed sem mudar o modelo salvo", () => {
    const { container } = render(<StoreIdentityPreview {...props} store={{ ...store, acceptingOrders: true }} />);
    expect(screen.getByRole("button", { name: "Adicionar Lámen tonkotsu" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Desktop" }));
    expect(container.querySelector(".appearance-preview__frame--wide .menu-dishes--photographic")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Celular" }));
    expect(container.querySelector(".appearance-preview__frame--wide")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reels" }));
    expect(container.querySelector(".appearance-preview__reels .reels-menu")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Detalhes" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Adicionar Lámen tonkotsu" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Ver em lista" }));
    expect(container.querySelector(".appearance-preview__reels")).toBeNull();
    expect(store.menuLayout).toBe("CLASSIC");
  });
  it("modelo Reels mostra o feed do cardápio dentro da prévia", () => {
    render(<StoreIdentityPreview store={store} primaryColor="#c0392b" logo={draft} cover={draft} layout="REELS" />);
    expect(document.querySelector(".appearance-preview__reels .reels-menu")).not.toBeNull();
    expect(screen.queryByText("Ver carrinho")).toBeNull();
    expect(screen.getByText(/vídeos publicados em Reels/)).toBeInTheDocument();
  });
});
