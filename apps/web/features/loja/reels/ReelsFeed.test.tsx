import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReelsStrip, ReelsViewer } from "./ReelsFeed";
import type { PublicReel } from "./useReels";

const reels: PublicReel[] = ["Shoyu", "Tonkotsu"].map((name, index) => ({
  id: `reel-${index}`, videoUrl: `/clip-${index}.mp4`, posterUrl: `/poster-${index}.webp`, durationMs: 10_000,
  product: { id: `p${index}`, name, description: null, imageUrl: `/photo-${index}.webp`, priceCents: 4000, promoCents: index ? 3000 : null, soldOut: false },
}));

let reduceMotion = false;
beforeEach(() => {
  reduceMotion = false;
  vi.stubGlobal("matchMedia", () => ({ matches: reduceMotion, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
    Object.defineProperty(this, "paused", { configurable: true, value: false });
    this.dispatchEvent(new Event("playing"));
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement) {
    Object.defineProperty(this, "paused", { configurable: true, value: true });
    this.dispatchEvent(new Event("pause"));
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function setup(startIndex = 0, closed = false, items: (PublicReel & { fromPriceCents?: number | null })[] = reels) {
  const onOrder = vi.fn();
  const view = render(<ReelsViewer reels={items} startIndex={startIndex} closed={closed} storeSlug="ramenku" onClose={vi.fn()} onOrder={onOrder} />);
  return { ...view, onOrder, dialog: screen.getByRole("dialog", { name: "Pratos em vídeo" }) };
}

describe("visualizador dos pratos", () => {
  it("abre no prato escolhido, troca um único vídeo pelas setas e pede o produto atual", () => {
    const { container, dialog, onOrder } = setup(1);
    expect(screen.getByRole("heading", { name: "Tonkotsu" })).toBeInTheDocument();
    expect(screen.getByText("R$ 30,00")).toBeInTheDocument();
    expect(container.querySelectorAll("video")).toHaveLength(1);
    const initial = container.querySelector("video")!;
    expect(initial).toHaveAttribute("src", "/clip-1.mp4");
    Object.defineProperty(initial, "duration", { value: 10 });
    initial.currentTime = 4;
    fireEvent.timeUpdate(initial);
    const progress = container.querySelector(".reels-viewer__progress span") as HTMLSpanElement;
    expect(progress.style.transform).toBe("scaleX(0.4)");
    fireEvent.keyDown(dialog, { key: "ArrowUp" });
    expect(initial.isConnected).toBe(false);
    expect(progress.style.transform).toBe("scaleX(0)");
    expect(container.querySelectorAll("video")).toHaveLength(1);
    expect(container.querySelector("video")).toHaveAttribute("src", "/clip-0.mp4");
    fireEvent.click(screen.getByRole("button", { name: "Pedir" }));
    expect(onOrder).toHaveBeenCalledWith("p0");
    fireEvent.click(screen.getByRole("button", { name: "Próximo prato" }));
    expect(screen.getByRole("heading", { name: "Tonkotsu" })).toBeInTheDocument();
  });

  it("usa o preço inicial do cardápio quando o prato possui variações de base", () => {
    setup(0, false, [{ ...reels[0], fromPriceCents: 2900 }]);
    expect(screen.getByText("A partir de R$ 29,00")).toBeInTheDocument();
  });

  it("avança com a rolagem e mantém só o vídeo visível em reprodução", () => {
    const { container } = setup();
    const scroller = container.querySelector(".reels-viewer__scroller")!;
    Object.defineProperty(scroller, "clientHeight", { value: 640 });
    scroller.scrollTop = 640;
    fireEvent.scroll(scroller);
    expect(screen.getByRole("heading", { name: "Tonkotsu" })).toBeInTheDocument();
    expect(container.querySelectorAll("video")).toHaveLength(1);
    expect(container.querySelector("video")).toHaveAttribute("src", "/clip-1.mp4");
  });

  it("respeita movimento reduzido, permite reproduzir, pausar e ligar o som", () => {
    reduceMotion = true;
    const { container } = setup();
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Reproduzir vídeo" }));
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Pausar vídeo" }));
    expect(screen.getByRole("button", { name: "Reproduzir vídeo" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ligar o som" }));
    expect(container.querySelector("video")?.muted).toBe(false);
    expect(screen.getByRole("button", { name: "Desligar o som" })).toBeInTheDocument();
  });

  it("falhas do filme e da capa preservam foto, preço e ação de pedir", () => {
    const { container, onOrder } = setup();
    fireEvent.error(container.querySelector("video")!);
    expect(screen.getByRole("status")).toHaveTextContent("Vídeo indisponível");
    const page = container.querySelector(".reels-viewer__page")!;
    fireEvent.error(page.querySelector("img")!);
    expect(page.querySelector("img")).toHaveAttribute("src", "/photo-0.webp");
    fireEvent.error(page.querySelector("img")!);
    expect(page.querySelector(".reel-artwork--empty")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Pedir" }));
    expect(onOrder).toHaveBeenCalledWith("p0");
  });

  it.each([["Esgotado", true, false], ["Loja fechada", false, true]] as const)("bloqueia pedido em %s", (label, soldOut, closed) => {
    const items = [{ ...reels[0], product: { ...reels[0].product, soldOut } }];
    const { onOrder } = setup(0, closed, items);
    const button = screen.getByRole("button", { name: label });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(onOrder).not.toHaveBeenCalled();
  });

  it("prende o foco no visualizador e devolve à capa selecionada ao fechar", async () => {
    function StripWithViewer() {
      const [index, setIndex] = useState<number | null>(null);
      return <><ReelsStrip reels={reels} onOpen={setIndex} />{index !== null &&
        <ReelsViewer reels={reels} startIndex={index} closed={false} storeSlug="ramenku" onClose={() => setIndex(null)} onOrder={vi.fn()} />}</>;
    }
    render(<StripWithViewer />);
    const user = userEvent.setup();
    const trigger = screen.getByRole("button", { name: "Ver vídeo: Tonkotsu" });
    await user.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "Pratos em vídeo" });
    expect(dialog).toHaveFocus();
    await user.tab({ shift: true });
    expect(within(dialog).getByRole("button", { name: "Próximo prato" })).toHaveFocus();
    await user.tab();
    expect(within(dialog).getByRole("button", { name: "Voltar ao cardápio" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});
