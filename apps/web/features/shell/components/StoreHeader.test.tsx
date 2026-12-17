import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StaffFunctionProvider } from "@/core/session/staffFunction";
import type { StoreSettings } from "@/core/domain/store";

const setAcceptingOrders = vi.fn();
vi.mock("../StoreProvider", () => ({ useStoreActions: () => ({ setAcceptingOrders }) }));
const { StoreAvatar, StoreHeader } = await import("./StoreHeader");

const store = {
  id: "s", name: "Lanchonete da Ana", slug: "ana", code: "ANA", logoUrl: null, coverImageUrl: null, primaryColor: null, customDomain: null,
  address: null, whatsapp: null, instagramUrl: null, facebookUrl: null, tiktokUrl: null, websiteUrl: null, openingHours: null,
  minOrderCents: null, deliveryEnabled: true, pickupEnabled: true, acceptingOrders: true, deliveryFeeCents: 0,
} satisfies StoreSettings;

describe("StoreHeader (Início): link do cardápio e parar pedidos (FACIL)", () => {
  it("mostra iniciais quando a imagem falha e tenta outra vez quando o endereço muda", () => {
    const { container, rerender } = render(<StoreAvatar store={{ ...store, logoUrl: "/antiga.jpg" }} />);
    fireEvent.error(container.querySelector("img")!);
    expect(screen.getByText("LD")).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
    rerender(<StoreAvatar store={{ ...store, logoUrl: "/nova.jpg" }} />);
    expect(container.querySelector("img")).toHaveAttribute("src", "/nova.jpg");
  });
  beforeEach(() => setAcceptingOrders.mockReset().mockResolvedValue(null));

  it("mostra o link do cardápio e oferece mandar no WhatsApp", () => {
    render(<StoreHeader store={store} collapsed={false} />);
    expect(screen.getByText(/\/ana$/)).toBeInTheDocument();
    expect(screen.queryByText(/\/loja\//)).toBeNull(); // cardápio na raiz do site
    const share = screen.getByRole("link", { name: /Enviar no WhatsApp/ });
    expect(share.getAttribute("href")).toMatch(/^https:\/\/wa\.me\/\?text=.*%2Fana(%|$)/);
    expect(share.getAttribute("href")).not.toMatch(/loja%2F/);
  });

  it("desligar 'Receber pedidos' pede confirmação; 'Continuar recebendo' não muda nada", async () => {
    render(<StoreHeader store={store} collapsed={false} />);
    await userEvent.click(screen.getByRole("switch", { name: "Receber pedidos" }));
    expect(screen.getByText("Parar de receber pedidos?")).toBeInTheDocument();
    expect(setAcceptingOrders).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Continuar recebendo" }));
    expect(setAcceptingOrders).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("switch", { name: "Receber pedidos" }));
    await userEvent.click(screen.getByRole("button", { name: "Parar pedidos" }));
    expect(setAcceptingOrders).toHaveBeenCalledWith(false);
  });

  it("BUG-060: o garçom vê o estado da loja, mas não tem o botão de parar os pedidos", () => {
    render(<StaffFunctionProvider value="GARCOM"><StoreHeader store={store} collapsed={false} /></StaffFunctionProvider>);
    expect(screen.getByText("Recebendo pedidos")).toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "Receber pedidos" })).toBeNull();
  });

  it("religar não pergunta nada", async () => {
    render(<StoreHeader store={{ ...store, acceptingOrders: false }} collapsed={false} />);
    expect(screen.getByText("Pedidos parados")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("switch", { name: "Receber pedidos" }));
    expect(setAcceptingOrders).toHaveBeenCalledWith(true);
  });
});
