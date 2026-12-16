import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServeBoardView, ServeOrderView } from "@meucardapio/shared-types";
import { ServeAlert } from "./ServeAlert";

const router = { push: vi.fn(), replace: vi.fn(), back: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

let board: ServeBoardView;
const apiFetch = vi.fn(async () => new Response(JSON.stringify(board), { status: 200 }));
vi.mock("@/lib/api", () => ({ apiFetch: (...args: unknown[]) => apiFetch(...(args as [])) }));

const transition = vi.fn();
let listener: ((event?: { type: string }) => void) | null = null;
const services = { orders: { transition }, realtime: { subscribe: (fn: (event?: { type: string }) => void) => ((listener = fn), () => (listener = null)) } };
vi.mock("@/core/services/PanelServices", () => ({ usePanelServices: () => services }));

const playChime = vi.fn();
vi.mock("@/features/pedidos/cozinha/chime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/pedidos/cozinha/chime")>()),
  playChime: () => playChime(),
  unlockChime: () => undefined,
}));

const now = Date.now();
const order = (id: string, extra: Partial<ServeOrderView> = {}): ServeOrderView => ({
  id,
  code: id.padStart(4, "0"),
  tableId: `t-${id}`,
  tableLabel: "Mesa 7",
  waiterName: "Ana",
  mine: false,
  customerName: "Bia",
  readySince: new Date(now - 3.5 * 60_000).toISOString(), // meio minuto de folga: o desvio do relógio (serverNow) é de milissegundos
  items: [{ id: `${id}-i`, quantity: 2, name: "Risoto" }],
  serve: { to: "CONCLUIDO", label: "Entregue na mesa" },
  ...extra,
});

beforeEach(() => {
  board = { orders: [], serverNow: new Date(now).toISOString() };
  apiFetch.mockClear();
  transition.mockReset();
  playChime.mockReset();
  window.localStorage.clear();
});

describe("aviso ao garçom (prato pronto)", () => {
  it("sem prato pronto não ocupa a tela", async () => {
    const { container } = render(<ServeAlert />);
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/api/orders/ready-to-serve"));
    expect(container).toBeEmptyDOMElement();
  });

  it("mostra mesa, itens, de quem é a mesa e há quanto tempo está pronto", async () => {
    board.orders = [order("12", { mine: true, tableLabel: "Mesa 3" }), order("13")];
    render(<ServeAlert />);
    const sua = await screen.findByRole("listitem", { name: "Mesa 3, pedido 0012" });
    expect(sua).toHaveAttribute("data-mine", "true");
    expect(within(sua).getByText(/Sua mesa/)).toBeInTheDocument();
    expect(within(sua).getByText("2× Risoto")).toBeInTheDocument();
    expect(within(sua).getByText("pronto há 3 min")).toBeInTheDocument();
    expect(within(screen.getByRole("listitem", { name: "Mesa 7, pedido 0013" })).getByText(/Garçom: Ana/)).toBeInTheDocument();
    expect(screen.getByText("2 pratos prontos para servir")).toBeInTheDocument();
  });

  it("'Entregue na mesa' anda o pedido pela rota do quadro e o prato sai do aviso", async () => {
    board.orders = [order("12")];
    transition.mockImplementation(async () => {
      board.orders = [];
      return { ok: true, data: { order: {} } };
    });
    const { container } = render(<ServeAlert />);
    await userEvent.click(await screen.findByRole("button", { name: "Entregue na mesa" }));
    expect(transition).toHaveBeenCalledWith("12", "CONCLUIDO");
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it("prato que fica pronto enquanto a tela está aberta apita; o som desliga e fica guardado no aparelho", async () => {
    board.orders = [order("12")];
    render(<ServeAlert />);
    await screen.findByRole("listitem", { name: "Mesa 7, pedido 0012" });
    expect(playChime).not.toHaveBeenCalled(); // abrir a tela não apita

    board.orders = [order("12"), order("14")];
    listener?.({ type: "order.updated" });
    await screen.findByRole("listitem", { name: "Mesa 7, pedido 0014" });
    expect(playChime).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole("button", { name: "Som ligado" }));
    expect(window.localStorage.getItem("vitrynow.garcom.som")).toBe("off");
  });

  it("outro aparelho já entregou: aviso claro e a lista recarrega", async () => {
    board.orders = [order("12")];
    transition.mockResolvedValue({ ok: false, status: 409, error: "x", code: "ORDER_STATE_CHANGED" });
    render(<ServeAlert />);
    await userEvent.click(await screen.findByRole("button", { name: "Entregue na mesa" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Este pedido já mudou. A tela foi atualizada.");
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(2));
  });
});
