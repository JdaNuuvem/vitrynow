import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { FeaturedDishHero, storeCover } from "./FeaturedDishHero";

const category = { id: "c1", name: "Ramen", products: [] } as never;
const product = { id: "p1", name: "Tonkotsu", description: null, priceCents: 4500, promoCents: null, fromPriceCents: null, imageUrl: null, featured: true } as never;

describe("FeaturedDishHero com capa da loja", () => {
  it("mostra a capa como primeiro slide e avança para o prato", () => {
    render(<FeaturedDishHero cover={storeCover({ name: "Ramenku", coverImageUrl: "/capa.webp" })} dishes={[{ product, category }]} />);
    expect(screen.getByLabelText("Destaque 1 de 2")).toBeTruthy();
    expect(screen.getAllByText("Ramenku").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /Ver destaques/ }));
    expect(screen.getByLabelText("Destaque 2 de 2")).toBeTruthy();
    expect(screen.getAllByText("Tonkotsu").length).toBeGreaterThan(0);
  });

  it("sem capa cadastrada, o carrossel fica só com os pratos", () => {
    expect(storeCover({ name: "X", coverImageUrl: null })).toBeNull();
  });
});
