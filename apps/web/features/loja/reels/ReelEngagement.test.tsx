import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReelSocialActions } from "./ReelEngagement";

const product = { productId: "misô + 1", productName: "Ramen de misô", storeSlug: "ramenku" };
const link = new URL("/loja/ramenku", window.location.origin);
link.searchParams.set("reel", product.productId);
const share = vi.fn();
const copy = vi.fn();

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("navigator", Object.create(window.navigator, {
    share: { value: share },
    clipboard: { value: { writeText: copy } },
  }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.resetAllMocks(); });

const likeButton = () => screen.getByRole("button", { name: /Curtir / });
const shareButton = () => screen.getByRole("button", { name: /Compartilhar / });

describe("ações sociais dos pratos em vídeo", () => {
  it("lembra a curtida no navegador por loja e prato e permite desfazer", () => {
    const first = render(<ReelSocialActions {...product} />);
    fireEvent.click(likeButton());
    expect(likeButton()).toHaveAttribute("aria-pressed", "true");
    first.unmount();
    const next = render(<ReelSocialActions {...product} storeSlug="outra-loja" />);
    expect(likeButton()).toHaveAttribute("aria-pressed", "false");
    next.rerender(<ReelSocialActions {...product} productId="outro-prato" />);
    expect(likeButton()).toHaveAttribute("aria-pressed", "false");
    next.rerender(<ReelSocialActions {...product} />);
    expect(likeButton()).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(likeButton());
    expect(likeButton()).toHaveAttribute("aria-pressed", "false");
  });

  it("compartilha o endereço público do prato pelo recurso do aparelho", async () => {
    share.mockResolvedValue(undefined);
    render(<ReelSocialActions {...product} />);
    fireEvent.click(shareButton());
    expect(share).toHaveBeenCalledWith({ title: product.productName, url: link.href });
    expect(copy).not.toHaveBeenCalled();
  });

  it("respeita o cancelamento do compartilhamento nativo", async () => {
    share.mockRejectedValue(new DOMException("Cancelado", "AbortError"));
    render(<ReelSocialActions {...product} />);
    fireEvent.click(shareButton());
    await Promise.resolve();
    expect(copy).not.toHaveBeenCalled();
  });

  it("copia o endereço do prato quando o compartilhamento não está disponível", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: copy.mockResolvedValue(undefined) } });
    render(<ReelSocialActions {...product} />);
    fireEvent.click(shareButton());
    expect(copy).toHaveBeenCalledWith(link.href);
    expect(await screen.findByRole("status")).toHaveTextContent("Link copiado");
  });

  it("oferece o link selecionável quando o navegador bloqueia a cópia", async () => {
    share.mockRejectedValue(new Error("Indisponível"));
    copy.mockRejectedValue(new Error("Acesso à área de transferência bloqueado"));
    render(<ReelSocialActions {...product} />);
    fireEvent.click(shareButton());
    const input = await screen.findByRole("textbox", { name: "Copie o link do prato" });
    expect(input).toHaveValue(link.href);
    expect(input).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Fechar link" }));
    expect(shareButton()).toHaveFocus();
  });
});
