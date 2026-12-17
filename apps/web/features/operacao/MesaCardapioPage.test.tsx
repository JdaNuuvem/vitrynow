import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Menu } from "@/core/domain/storefront";
import { MesaCardapioPage } from "./MesaCardapioPage";

const request = vi.hoisted(() => vi.fn());
vi.mock("./storeOperations", () => ({ operationRequest: request }));

const path = "/stores/ramenku/tables/teste";
const menu: Menu = {
  store: { name: "Ramenku", slug: "ramenku", logoUrl: null, coverImageUrl: null, primaryColor: null, address: null,
    whatsapp: null, openingHours: null, minOrderCents: null, deliveryEnabled: true, pickupEnabled: false,
    acceptingOrders: true, deliveryFeeCents: 0 },
  categories: [{ id: "ramen", name: "Ramen", icon: null, products: ["Shoyu", "Missô"].map((name) => ({
    id: name, name, description: null, imageUrl: "/pratos/" + name + ".webp", priceCents: 4000, featured: true, additionals: [],
  })) }],
};

function visit(orderingEnabled: boolean) {
  request.mockImplementation(async (url: string) => {
    if (url === path + "/menu") return { ok: true, data: { ...menu, table: { label: "07" }, qr: { orderingEnabled, needsApproval: true } } };
    if (url === path + "/orders") return { ok: true, data: { code: "0001" } };
    if (url === path + "/my-orders") return { ok: true, data: { orders: [] } };
    return { ok: true, data: { notified: true } };
  });
  render(<MesaCardapioPage slug="ramenku" token="teste" />);
}
beforeEach(() => {
  request.mockReset();
  localStorage.clear();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); });

it("mantém o prato em destaque ao voltar e envia o carrinho à mesa indicada pelo QR", async () => {
  visit(true);
  const hero = await screen.findByRole("region", { name: "Pratos em destaque" });
  fireEvent.click(within(hero).getByRole("button", { name: "Próximo destaque" }));
  fireEvent.click(within(hero).getByRole("button", { name: "Ver prato" }));
  expect(screen.getByRole("heading", { level: 1, name: "Missô" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Voltar ao cardápio" }));
  expect(screen.getByRole("button", { name: "Ver prato" })).toHaveFocus();
  expect(screen.getByRole("heading", { name: "Missô" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Adicionar Missô" }));
  fireEvent.click(screen.getByRole("button", { name: /Ver carrinho/ }));
  fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
  const review = screen.getByRole("dialog", { name: "Revisar pedido da mesa" });
  expect(review).toHaveTextContent("Mesa 07");
  expect(review).toHaveTextContent("aguarde a confirmação da equipe");
  fireEvent.click(within(review).getByRole("button", { name: /Enviar pedido/ }));
  await waitFor(() => expect(request).toHaveBeenCalledWith(path + "/orders", "POST",
    expect.objectContaining({ items: expect.arrayContaining([expect.objectContaining({ productId: "Missô", quantity: 1 })]) }),
    { "x-device-token": expect.any(String), "idempotency-key": expect.stringMatching(/^mesa-[0-9a-f]{32}$/) }));
});

it("P14: aparelho sem internet não tenta enviar o pedido da mesa e avisa", async () => {
  visit(true);
  fireEvent.click(await screen.findByRole("button", { name: "Adicionar Missô" }));
  fireEvent.click(screen.getByRole("button", { name: /Ver carrinho/ }));
  fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
  const review = screen.getByRole("dialog", { name: "Revisar pedido da mesa" });
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  fireEvent.click(within(review).getByRole("button", { name: /Enviar pedido/ }));
  expect(await screen.findByText(/Sem internet neste aparelho\. O pedido não foi enviado/)).toBeInTheDocument();
  expect(request).not.toHaveBeenCalledWith(path + "/orders", expect.anything(), expect.anything(), expect.anything());
});

it("telefone opcional para promoções: incompleto não envia; com DDD vai no pedido junto com o nome", async () => {
  visit(true);
  fireEvent.click(await screen.findByRole("button", { name: "Adicionar Missô" }));
  fireEvent.click(screen.getByRole("button", { name: /Ver carrinho/ }));
  fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
  const review = screen.getByRole("dialog", { name: "Revisar pedido da mesa" });
  expect(review).toHaveTextContent("Para receber promoções e cupons da loja");
  const phone = within(review).getByLabelText(/Seu telefone \(opcional\)/);
  fireEvent.change(phone, { target: { value: "123" } });
  fireEvent.click(within(review).getByRole("button", { name: /Enviar pedido/ }));
  expect(request).not.toHaveBeenCalledWith(path + "/orders", expect.anything(), expect.anything(), expect.anything());
  fireEvent.change(within(review).getByLabelText(/Seu nome \(opcional\)/), { target: { value: "Ana" } });
  fireEvent.change(phone, { target: { value: "11987654321" } });
  expect(phone).toHaveValue("(11) 98765-4321");
  fireEvent.click(within(review).getByRole("button", { name: /Enviar pedido/ }));
  await waitFor(() => expect(request).toHaveBeenCalledWith(path + "/orders", "POST",
    expect.objectContaining({ customerName: "Ana", customerPhone: "(11) 98765-4321" }), expect.anything()));
});

it("mantém os serviços na consulta sem habilitar a compra", async () => {
  visit(false);
  const services = await screen.findByRole("navigation", { name: "Serviços da mesa" });
  expect(within(services).getByRole("heading", { name: "Mesa 07" })).toBeVisible();
  expect(screen.queryByRole("button", { name: /Adicionar/ })).not.toBeInTheDocument();
  fireEvent.click(within(services).getByRole("button", { name: "Chamar atendente" }));
  expect(await screen.findByText("Equipe avisada.")).toBeVisible();
  fireEvent.click(within(services).getByRole("button", { name: "Pedir a conta" }));
  await waitFor(() => expect(request).toHaveBeenCalledWith(path + "/ask-bill", "POST"));
  expect(request).toHaveBeenCalledWith(path + "/call-waiter", "POST");
  await waitFor(() => expect(within(services).getByRole("button", { name: "Chamar atendente" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Ver prato" }));
  expect(screen.queryByRole("button", { name: /Adicionar/ })).not.toBeInTheDocument();
});

it("apresenta a recuperação de um QR inválido", async () => {
  request.mockResolvedValue({ ok: false, status: 404, error: "Indisponível" });
  render(<MesaCardapioPage slug="ramenku" token="teste" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("QR da mesa está indisponível");
  expect(screen.getByRole("button", { name: "Tentar novamente" })).toBeEnabled();
  expect(screen.queryByRole("navigation", { name: "Serviços da mesa" })).not.toBeInTheDocument();
});
