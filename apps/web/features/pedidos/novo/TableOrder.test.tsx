import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StaffFunctionProvider } from "@/core/session/staffFunction";
import { ManualOrderPage } from "./ManualOrderPage";

// O garçom escolhe a mesa no cardápio do pedido.
const { createManual, services, store, actions, catalog, operationRequest } = vi.hoisted(() => {
  const createManual = vi.fn();
  return {
    createManual,
    operationRequest: vi.fn(),
    services: { orders: { get: vi.fn().mockResolvedValue({ ok: false, status: 403, error: "x" }), createManual } },
    store: { id: "s1", deliveryFeeCents: 700 },
    actions: { refreshCatalog: vi.fn() },
    catalog: { error: null, categories: [{ id: "c", name: "Bebidas", icon: null, products: [{ id: "p1", name: "Coca", description: null, imageUrl: null, priceCents: 500, active: true, featured: false, additionals: [] }] }] },
  };
});
vi.mock("@/features/shell/StoreProvider", () => ({ useStore: () => store, useStoreActions: () => actions, useStoreCatalog: () => catalog }));
vi.mock("@/core/session/useCurrentRole", () => ({ useCurrentRole: () => "STAFF" }));
vi.mock("@/core/services/PanelServices", () => ({ usePanelServices: () => services }));
vi.mock("@/features/operacao/storeOperations", () => ({ operationRequest: (...args: unknown[]) => operationRequest(...args) }));

beforeEach(() => {
  sessionStorage.clear();
  createManual.mockReset().mockResolvedValue({ ok: true, data: { orderId: "o1", code: "0007" } });
  operationRequest.mockReset().mockResolvedValue({ ok: true, data: { settings: { tableEnabled: true }, tables: [{ id: "m1", label: "1", active: true, waiter: null }, { id: "m2", label: "2", active: true, waiter: { id: "b", name: "Beto" } }, { id: "m3", label: "3", active: false }] } });
});
const picker = () => screen.findByRole("combobox", { name: "Mesa que você está atendendo" });
const addCoca = () => userEvent.click(within(screen.getByRole("group", { name: "Produtos" })).getByRole("button", { name: /Coca/ }));

describe("pedido na mesa", () => {
  it("pelo Modo garçom: escolhe a mesa, lança e volta; sem cliente nem pagamento", async () => {
    render(<ManualOrderPage table="" />);
    await screen.findByRole("option", { name: "Mesa 2 (garçom: Beto)" });
    expect(screen.queryByRole("option", { name: "Mesa 3" })).toBeNull();
    expect(screen.queryByText("Pagamento e gorjeta")).toBeNull();
    expect(screen.queryByText("Nome do cliente")).toBeNull();
    await addCoca();
    await userEvent.click(screen.getByRole("button", { name: "Enviar para a cozinha" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Escolha a mesa.");
    expect(createManual).not.toHaveBeenCalled();
    await userEvent.selectOptions(await picker(), "m2");
    await userEvent.click(screen.getByRole("button", { name: "Enviar para a cozinha · Mesa 2" }));
    await waitFor(() => expect(createManual).toHaveBeenCalledTimes(1));
    expect(createManual.mock.calls[0][0]).toMatchObject({ type: "MESA", tableId: "m2", items: [{ productId: "p1", quantity: 1 }] });
    expect(await screen.findByRole("heading", { name: "Pedido 0007 lançado na Mesa 2" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Voltar ao Modo garçom" })).toHaveAttribute("href", "/dashboard/mesas/garcom");
    await userEvent.click(screen.getByRole("button", { name: "Novo pedido" }));
    expect(await picker()).toHaveValue("m2"); // segue na mesma mesa
  });

  it("com a mesa já escolhida no Modo garçom, ela vem marcada", async () => {
    render(<ManualOrderPage table="m1" />);
    await screen.findByRole("option", { name: "Mesa 1" });
    expect(await picker()).toHaveValue("m1");
  });

  it("no Novo pedido do painel, o garçom já abre em 'Na mesa' e pode trocar", async () => {
    render(<StaffFunctionProvider value="GARCOM"><ManualOrderPage /></StaffFunctionProvider>);
    await picker();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Como o cliente vai receber?" }), "BALCAO");
    expect(screen.queryByRole("combobox", { name: "Mesa que você está atendendo" })).toBeNull();
    expect(screen.getByText("Pagamento e gorjeta")).toBeInTheDocument();
  });

  it("os outros seguem no balcão, com 'Na mesa' entre as opções; sem acesso a mesas a opção some", async () => {
    const { unmount } = render(<ManualOrderPage />);
    expect(await screen.findByRole("option", { name: "Na mesa" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Como o cliente vai receber?" })).toHaveValue("BALCAO");
    unmount();
    operationRequest.mockResolvedValue({ ok: false, status: 403, error: "Sem acesso" });
    render(<ManualOrderPage />);
    await waitFor(() => expect(operationRequest).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("option", { name: "Na mesa" })).toBeNull();
  });
});
