import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ManualOrderPage } from "./ManualOrderPage";

// P6 (auditoria de exceções, D6): "Acrescentar item" num pedido já feito reaproveita a tela do pedido manual, sem os dados do pedido.
const OID = "c" + "0".repeat(23) + "9";
// Valores ESTÁVEIS entre renders, como os contextos reais (um objeto novo por render reabriria o pedido sem parar).
const { get, addItems, createManual, services, store, actions, catalog } = vi.hoisted(() => {
  const product = { id: "p1", name: "Coca", description: null, imageUrl: null, priceCents: 500, active: true, featured: false, additionals: [] };
  const get = vi.fn();
  const addItems = vi.fn();
  const createManual = vi.fn();
  return {
    get, addItems, createManual,
    services: { orders: { get, addItems, createManual } },
    store: { id: "s1", deliveryFeeCents: 700 },
    actions: { refreshCatalog: vi.fn() },
    catalog: { error: null, categories: [{ id: "c", name: "Bebidas", icon: null, products: [product] }] },
  };
});
vi.mock("@/features/shell/StoreProvider", () => ({ useStore: () => store, useStoreActions: () => actions, useStoreCatalog: () => catalog }));
vi.mock("@/core/session/useCurrentRole", () => ({ useCurrentRole: () => "STAFF" }));
vi.mock("@/core/services/PanelServices", () => ({ usePanelServices: () => services }));

beforeEach(() => {
  get.mockReset().mockResolvedValue({ ok: true, data: { order: { id: OID, code: "0042", totalCents: 3000 } } });
  addItems.mockReset();
  createManual.mockReset();
});

describe("acrescentar itens a um pedido (P6)", () => {
  it("sem dados do cliente nem taxa; manda só os itens para o pedido certo e mostra o sucesso com o link do pedido", async () => {
    addItems.mockResolvedValue({ ok: true, data: { order: { id: OID } } });
    render(<ManualOrderPage addTo={OID} />);
    expect(await screen.findByRole("heading", { level: 1, name: "Acrescentar ao pedido #0042" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "← Voltar ao pedido" })).toHaveAttribute("href", expect.stringContaining(OID));
    expect(screen.queryByRole("group", { name: "Dados do pedido" })).toBeNull();
    expect(screen.queryByText("Taxa de entrega")).toBeNull();
    expect(screen.getByRole("heading", { level: 2, name: "Itens a acrescentar" })).toBeInTheDocument();

    await userEvent.click(within(screen.getByRole("group", { name: "Produtos" })).getByRole("button", { name: /Coca/ }));
    await userEvent.click(within(screen.getByRole("group", { name: "Produtos" })).getByRole("button", { name: /Coca/ }));
    await userEvent.click(screen.getByRole("button", { name: "Acrescentar ao pedido" }));
    await waitFor(() => expect(addItems).toHaveBeenCalledTimes(1));
    expect(addItems.mock.calls[0][0]).toBe(OID);
    expect(addItems.mock.calls[0][1]).toEqual([expect.objectContaining({ productId: "p1", quantity: 2 })]);
    expect(createManual).not.toHaveBeenCalled();
    expect(await screen.findByRole("heading", { level: 2, name: "Itens acrescentados ao pedido #0042" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Abrir pedido" })).toHaveAttribute("href", expect.stringContaining(OID));
  });

  it("recusado (pedido já pago etc.): mostra o texto do servidor e não some com os itens", async () => {
    addItems.mockResolvedValue({ ok: false, status: 409, error: "Este pedido já foi pago.", code: "ITEM_EDIT_PAID" });
    render(<ManualOrderPage addTo={OID} />);
    await screen.findByRole("heading", { level: 1, name: "Acrescentar ao pedido #0042" });
    await userEvent.click(within(screen.getByRole("group", { name: "Produtos" })).getByRole("button", { name: /Coca/ }));
    await userEvent.click(screen.getByRole("button", { name: "Acrescentar ao pedido" }));
    expect(await screen.findByText("Este pedido já foi pago.")).toBeInTheDocument();
    expect(screen.getByText("1 × Coca")).toBeInTheDocument();
  });

  it("P12: produto esgotado pede confirmação; com 'Lançar mesmo assim' marcado, reenvia confirmando", async () => {
    addItems
      .mockResolvedValueOnce({ ok: false, status: 409, error: "Produto esgotado.", code: "ITEM_SOLD_OUT", details: { items: [{ id: "p1", name: "Coca" }] } })
      .mockResolvedValueOnce({ ok: true, data: { order: { id: OID } } });
    render(<ManualOrderPage addTo={OID} />);
    await screen.findByRole("heading", { level: 1, name: "Acrescentar ao pedido #0042" });
    await userEvent.click(within(screen.getByRole("group", { name: "Produtos" })).getByRole("button", { name: /Coca/ }));
    await userEvent.click(screen.getByRole("button", { name: "Acrescentar ao pedido" }));
    const confirm = await screen.findByRole("checkbox", { name: "Lançar mesmo assim (esgotado: Coca)" });
    expect(addItems.mock.calls[0][2]).toBe(false);
    await userEvent.click(confirm);
    await userEvent.click(screen.getByRole("button", { name: "Acrescentar ao pedido" }));
    await waitFor(() => expect(addItems).toHaveBeenCalledTimes(2));
    expect(addItems.mock.calls[1][2]).toBe(true);
    expect(await screen.findByRole("heading", { level: 2, name: "Itens acrescentados ao pedido #0042" })).toBeInTheDocument();
  });

  it("pedido que não abre: avisa e não deixa enviar", async () => {
    get.mockResolvedValue({ ok: false, status: 404, error: "Pedido não encontrado." });
    render(<ManualOrderPage addTo={OID} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Pedido não encontrado.");
    expect(screen.getByRole("heading", { level: 1, name: "Acrescentar ao pedido" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Produtos" })).toBeDisabled();
  });
});
