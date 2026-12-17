import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ServeOrderView, WaiterBoardView, WaiterCallView } from "@meucardapio/shared-types";
import { GarcomPage } from "./GarcomPage";
import { arrivalMessages, callKey } from "./waiter";

const router = { push: vi.fn(), replace: vi.fn(), back: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

let board: WaiterBoardView;
let status = 200;
const apiFetch = vi.fn(async () => new Response(JSON.stringify(board), { status }));
vi.mock("@/lib/api", () => ({ apiFetch: (...args: unknown[]) => apiFetch(...(args as [])) }));

const transition = vi.fn();
let listener: ((event?: { type: string }) => void) | null = null;
const services = { orders: { transition }, realtime: { subscribe: (fn: (event?: { type: string }) => void) => ((listener = fn), () => (listener = null)) } };
vi.mock("@/core/services/PanelServices", () => ({ usePanelServices: () => services }));

// A lista de mesas tem os próprios testes (GarcomTables.test.tsx).
vi.mock("./GarcomTables", () => ({ GarcomTables: () => null }));

const clearAlert = vi.fn();
vi.mock("@/features/salao/useSalao", () => ({ clearAlert: (...args: unknown[]) => clearAlert(...args) }));

const playChime = vi.fn();
vi.mock("@/features/pedidos/cozinha/chime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/pedidos/cozinha/chime")>()),
  playChime: () => playChime(),
  unlockChime: () => undefined,
}));

let permission: "unsupported" | "default" | "granted" | "denied" = "granted";
const vibrate = vi.fn();
const showWaiterNotifications = vi.fn(async () => undefined);
const askNotifyPermission = vi.fn(async () => "granted" as const);
vi.mock("./notify", () => ({
  notifyPermission: () => permission,
  registerWaiterWorker: async () => null,
  askNotifyPermission: () => askNotifyPermission(),
  vibrate: () => vibrate(),
  showWaiterNotifications: (...args: unknown[]) => showWaiterNotifications(...(args as [])),
}));

const now = Date.now();
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
const order = (id: string, extra: Partial<ServeOrderView> = {}): ServeOrderView => ({
  id,
  code: id.padStart(4, "0"),
  tableId: `t-${id}`,
  tableLabel: "Mesa 7",
  waiterName: "Ana",
  mine: false,
  customerName: "Bia",
  readySince: ago(3.5),
  items: [{ id: `${id}-i`, quantity: 2, name: "Risoto" }],
  serve: { to: "CONCLUIDO", label: "Entregue na mesa" },
  ...extra,
});
const call = (tableLabel: string, extra: Partial<WaiterCallView> = {}): WaiterCallView => ({
  tableId: `t-${tableLabel}`,
  tableLabel,
  kind: "CALL_WAITER",
  since: ago(2.5),
  waiterName: null,
  mine: false,
  ...extra,
});

let visibility: DocumentVisibilityState = "visible";
beforeEach(() => {
  board = { orders: [], calls: [], serverNow: new Date(now).toISOString() };
  status = 200;
  permission = "granted";
  visibility = "visible";
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
  apiFetch.mockClear();
  transition.mockReset();
  clearAlert.mockReset();
  playChime.mockReset();
  vibrate.mockReset();
  showWaiterNotifications.mockClear();
  askNotifyPermission.mockClear();
  window.localStorage.clear();
});
afterEach(() => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
});

describe("Modo garçom", () => {
  it("mostra as mesas chamando e os pratos prontos, as do garçom marcadas como 'Sua mesa'", async () => {
    board.calls = [call("Mesa 4", { mine: true }), call("Mesa 9", { kind: "ASK_BILL", waiterName: "Ana" })];
    board.orders = [order("12")];
    render(<GarcomPage />);
    const chamou = await screen.findByRole("listitem", { name: "Mesa 4 chamou o garçom" });
    expect(apiFetch).toHaveBeenCalledWith("/api/orders/waiter");
    expect(within(chamou).getByText("Sua mesa")).toBeInTheDocument();
    expect(within(chamou).getByText("há 2 min")).toBeInTheDocument();
    expect(within(screen.getByRole("listitem", { name: "Mesa 9 pediu a conta" })).getByText("Garçom: Ana")).toBeInTheDocument();
    const prato = screen.getByRole("listitem", { name: "Mesa 7, pedido 0012" });
    expect(within(prato).getByText("2× Risoto")).toBeInTheDocument();
    expect(within(prato).getByText("pronto há 3 min")).toBeInTheDocument();
  });

  it("'Atendido' limpa o chamado pela rota do Salão e a lista recarrega", async () => {
    board.calls = [call("Mesa 4")];
    clearAlert.mockImplementation(async () => {
      board.calls = [];
      return { ok: true, data: { ok: true } };
    });
    render(<GarcomPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Atendido" }));
    expect(clearAlert).toHaveBeenCalledWith("t-Mesa 4", "CALL_WAITER");
    expect(await screen.findByText("Tudo em dia.")).toBeInTheDocument();
  });

  it("'Entregue na mesa' anda o pedido pela rota do quadro", async () => {
    board.orders = [order("12")];
    transition.mockImplementation(async () => {
      board.orders = [];
      return { ok: true, data: { order: {} } };
    });
    render(<GarcomPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Entregue na mesa" }));
    expect(transition).toHaveBeenCalledWith("12", "CONCLUIDO");
    expect(await screen.findByText("Tudo em dia.")).toBeInTheDocument();
  });

  it("aviso novo com a tela aberta: apita e vibra, sem notificação (a tela já está à vista)", async () => {
    board.orders = [order("12")];
    render(<GarcomPage />);
    await screen.findByRole("listitem", { name: "Mesa 7, pedido 0012" });
    expect(playChime).not.toHaveBeenCalled(); // abrir a tela não apita
    board.calls = [call("Mesa 4")];
    listener?.({ type: "table.alert" });
    await screen.findByRole("listitem", { name: "Mesa 4 chamou o garçom" });
    expect(playChime).toHaveBeenCalledTimes(1);
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(showWaiterNotifications).not.toHaveBeenCalled();
  });

  it("aviso novo com o garçom fora da tela: mostra a notificação do navegador", async () => {
    render(<GarcomPage />);
    await screen.findByText("Tudo em dia.");
    visibility = "hidden";
    board.orders = [order("14", { tableLabel: "Mesa 2" })];
    listener?.({ type: "order.updated" });
    await waitFor(() => expect(showWaiterNotifications).toHaveBeenCalledTimes(1));
    expect(showWaiterNotifications).toHaveBeenCalledWith([{ tag: "14", title: "Mesa 2: prato pronto", body: "2× Risoto" }]);
  });

  it("notificações desligadas pelo garçom: só som e vibração; a escolha fica guardada no aparelho", async () => {
    render(<GarcomPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Notificações ligadas" }));
    expect(window.localStorage.getItem("vitrynow.garcom.notificacao")).toBe("off");
    visibility = "hidden";
    board.orders = [order("14")];
    listener?.({ type: "order.updated" });
    await screen.findByRole("listitem", { name: "Mesa 7, pedido 0014" });
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(showWaiterNotifications).not.toHaveBeenCalled();
  });

  it("sem permissão ainda: 'Ativar notificações' pede ao navegador", async () => {
    permission = "default";
    render(<GarcomPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Ativar notificações" }));
    expect(askNotifyPermission).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("button", { name: "Notificações ligadas" })).toHaveAttribute("aria-pressed", "true");
  });

  it("navegador sem notificação (iPhone fora da tela inicial): explica e não mostra o botão", async () => {
    permission = "unsupported";
    render(<GarcomPage />);
    expect(await screen.findByText(/Este navegador não mostra notificação fora da tela/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /notificaç/i })).not.toBeInTheDocument();
  });

  it("'Só as minhas' esconde as outras mesas, diz quantas ficaram de fora e fica guardado", async () => {
    board.calls = [call("Mesa 4")];
    render(<GarcomPage />);
    await screen.findByRole("listitem", { name: "Mesa 4 chamou o garçom" });
    await userEvent.click(screen.getByRole("button", { name: "Só as minhas" }));
    expect(screen.queryByRole("listitem", { name: "Mesa 4 chamou o garçom" })).not.toBeInTheDocument();
    expect(screen.getByText("Nenhum aviso das suas mesas.")).toBeInTheDocument();
    expect(screen.getByText("Há 1 aviso de outras mesas.")).toBeInTheDocument();
    expect(window.localStorage.getItem("vitrynow.garcom.filtro")).toBe("mine");
    await userEvent.click(screen.getByRole("button", { name: "Ver todas as mesas" }));
    expect(await screen.findByRole("listitem", { name: "Mesa 4 chamou o garçom" })).toBeInTheDocument();
  });

  it("falha de carga: aviso claro e 'Tentar de novo'", async () => {
    status = 500;
    render(<GarcomPage />);
    expect(await screen.findByText("Não foi possível carregar os avisos.")).toBeInTheDocument();
    status = 200;
    await userEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByText("Tudo em dia.")).toBeInTheDocument();
  });
});

describe("texto das notificações", () => {
  const view = { calls: [call("Mesa 4", { kind: "ASK_BILL" })], orders: [order("12")] };

  it("só mesa e itens: sem o nome do cliente", () => {
    const messages = arrivalMessages(view, [callKey(view.calls[0]!), "12"]);
    expect(messages).toEqual([
      { tag: callKey(view.calls[0]!), title: "Mesa 4 pediu a conta", body: "Toque para abrir o Modo garçom." },
      { tag: "12", title: "Mesa 7: prato pronto", body: "2× Risoto" },
    ]);
    expect(JSON.stringify(messages)).not.toContain("Bia");
  });

  it("muitas chegadas juntas viram uma notificação só", () => {
    const many = { calls: [], orders: ["1", "2", "3", "4"].map((id) => order(id)) };
    expect(arrivalMessages(many, ["1", "2", "3", "4"])).toEqual([{ tag: "garcom-varios", title: "4 avisos novos", body: "Toque para abrir o Modo garçom." }]);
  });
});
