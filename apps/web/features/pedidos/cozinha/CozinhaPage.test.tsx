import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { KitchenBoardView, KitchenCanceledView, KitchenOrderView } from "@meucardapio/shared-types";
import { CozinhaPage } from "./CozinhaPage";
import { canceledReasonText, kitchenLevel, kitchenWho, waitingAcceptText } from "./kitchen";
import { newArrivals } from "./chime";

const playChime = vi.fn();
vi.mock("./chime", async (importOriginal) => ({ ...(await importOriginal<typeof import("./chime")>()), playChime: () => playChime(), unlockChime: () => undefined }));

const router = { push: vi.fn(), replace: vi.fn(), back: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

let board: KitchenBoardView;
const apiFetch = vi.fn(async () => new Response(JSON.stringify(board), { status: 200 }));
vi.mock("@/lib/api", () => ({ apiFetch: (...args: unknown[]) => apiFetch(...(args as [])) }));

const transition = vi.fn();
const undo = vi.fn();
const answerCancelRequest = vi.fn();
let listener: ((event?: { type: string }) => void) | null = null;
const services = {
  orders: { transition, undo, answerCancelRequest },
  realtime: { subscribe: (fn: (event?: { type: string }) => void) => ((listener = fn), () => (listener = null)) },
};
vi.mock("@/core/services/PanelServices", () => ({ usePanelServices: () => services }));

// P13: a saúde da impressão vem de outra rota; aqui o teste decide o que ela diz.
let printHealth: import("@/features/impressoras/printHealth").PrintHealth | null = null;
const onPrintEvent = vi.fn();
vi.mock("@/features/impressoras/hooks/usePrintHealth", () => ({ usePrintHealth: () => ({ health: printHealth, reload: vi.fn(), onRealtime: onPrintEvent }) }));

const now = new Date("2026-12-15T12:00:00Z");
const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000).toISOString();
const order = (id: string, status: KitchenOrderView["status"], extra: Partial<KitchenOrderView> = {}): KitchenOrderView => ({
  id,
  code: id.padStart(4, "0"),
  type: "BALCAO",
  status,
  cancelRequest: null,
  tableLabel: null,
  customerName: "Bia",
  notes: null,
  createdAt: minutesAgo(30),
  statusChangedAt: minutesAgo(2),
  items: [{ id: `${id}-i`, quantity: 2, name: "Hambúrguer", notes: "Sem cebola", extras: ["Bacon", "Ponto: Mal passado"] }],
  allowedTransitions:
    status === "CONFIRMADO" ? [{ to: "EM_PREPARO", label: "Iniciar preparo", kind: "ADVANCE", primary: true }] : [{ to: "PRONTO", label: "Pronto", kind: "ADVANCE", primary: true }],
  ...extra,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  board = { orders: [], waitingAccept: 0, capped: false, serverNow: now.toISOString() };
  apiFetch.mockClear();
  playChime.mockReset();
  printHealth = null;
  onPrintEvent.mockReset();
  window.localStorage.clear();
  transition.mockReset();
  undo.mockReset();
  answerCancelRequest.mockReset();
  Object.values(router).forEach((fn) => fn.mockReset());
});

describe("modo cozinha", () => {
  it("P6: item cancelado com o pedido em andamento fica no cartão, riscado e com 'Não preparar'; os outros seguem normais", async () => {
    board.orders = [
      order("21", "EM_PREPARO", {
        items: [
          { id: "a", quantity: 2, name: "Hambúrguer", notes: null, extras: [] },
          { id: "b", quantity: 1, name: "Batata", notes: "Sem sal", extras: ["Cheddar"], canceled: true },
        ],
      }),
    ];
    render(<CozinhaPage />);
    const card = await screen.findByRole("article", { name: "Pedido 0021" });
    const batata = within(card).getByText("Batata").closest("li")!;
    expect(batata.querySelector("s")).not.toBeNull();
    expect(within(batata).getByText("Cancelado. Não preparar.")).toBeInTheDocument();
    expect(within(batata).queryByText(/Sem sal/)).toBeNull();
    const burger = within(card).getByText("Hambúrguer").closest("li")!;
    expect(burger.querySelector("s")).toBeNull();
    expect(within(burger).queryByText(/Não preparar/)).toBeNull();
  });

  it("separa A preparar e Em preparo, mostra mesa, itens, opções e observações em destaque; novos só como aviso", async () => {
    board.orders = [
      order("12", "EM_PREPARO", { statusChangedAt: minutesAgo(25), notes: "Alergia a amendoim", type: "DELIVERY" }),
      order("13", "CONFIRMADO", { type: "MESA", tableLabel: "Mesa 7" }),
    ];
    board.waitingAccept = 2;
    render(<CozinhaPage />);

    const fila = await screen.findByRole("region", { name: "A preparar" });
    const preparo = screen.getByRole("region", { name: "Em preparo" });
    const mesa = within(fila).getByRole("article", { name: "Pedido 0013" });
    expect(within(mesa).getByText("Mesa 7")).toBeInTheDocument();
    expect(within(mesa).getByText("Bacon")).toBeInTheDocument();
    expect(within(mesa).getByText("Ponto: Mal passado")).toBeInTheDocument();
    expect(within(mesa).getByText("Obs.: Sem cebola")).toBeInTheDocument();
    expect(within(mesa).getByRole("button", { name: "Iniciar preparo" })).toBeInTheDocument();

    const atrasado = within(preparo).getByRole("article", { name: "Pedido 0012" });
    expect(atrasado).toHaveAttribute("data-urgency", "danger");
    expect(within(atrasado).getByText("há 25 min")).toBeInTheDocument();
    expect(within(atrasado).getByText("Alergia a amendoim")).toBeInTheDocument();
    expect(within(atrasado).getByText("Entrega · Bia")).toBeInTheDocument();
    expect(within(atrasado).getByRole("button", { name: "Pronto" })).toBeInTheDocument();

    expect(screen.getByText("2 pedidos novos esperando o aceite no balcão")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Voltar para Pedidos" })).toHaveAttribute("href", "/dashboard/pedidos");
    expect(apiFetch).toHaveBeenCalledWith("/api/orders/kitchen");
  });

  it("P10: prato mandado refazer: o cartão mostra REFAZER com os pratos; sem isso, nada aparece", async () => {
    board.orders = [order("12", "EM_PREPARO", { remake: "1× Pastel, 2× Suco" }), order("13", "EM_PREPARO", { remake: null })];
    render(<CozinhaPage />);
    const card = await screen.findByRole("article", { name: "Pedido 0012" });
    expect(within(card).getByText("REFAZER:").parentElement).toHaveTextContent("REFAZER: 1× Pastel, 2× Suco");
    expect(within(screen.getByRole("article", { name: "Pedido 0013" })).queryByText("REFAZER:")).toBeNull();
  });

  it("P7: pediram o cancelamento; o cartão avisa com o motivo e a cozinha responde se já preparou", async () => {
    const request = { id: "r1", at: minutesAgo(1), by: "Ana", reasonCode: "CLIENTE_DESISTIU", reasonText: null, kitchenAnswer: null, kitchenAnsweredAt: null };
    board.orders = [order("12", "EM_PREPARO", { cancelRequest: request })];
    answerCancelRequest.mockImplementation(async () => {
      board.orders = [order("12", "EM_PREPARO", { cancelRequest: { ...request, kitchenAnswer: "PREPARADO", kitchenAnsweredAt: now.toISOString() } })];
      return { ok: true, data: { order: {} } };
    });
    render(<CozinhaPage />);
    const card = await screen.findByRole("article", { name: "Pedido 0012" });
    expect(within(card).getByText(/Motivo: Cliente desistiu\. Segure o preparo/)).toBeInTheDocument();
    await userEvent.click(within(card).getByRole("button", { name: "Já preparado" }));
    expect(answerCancelRequest).toHaveBeenCalledWith("12", "PREPARADO");
    await waitFor(() => expect(within(screen.getByRole("article", { name: "Pedido 0012" })).getByRole("button", { name: "Já preparado" })).toHaveAttribute("aria-pressed", "true"));
  });

  it("o botão grande anda o pedido pela rota do quadro, recarrega e oferece desfazer", async () => {
    board.orders = [order("13", "CONFIRMADO")];
    transition.mockImplementation(async () => {
      board.orders = [order("13", "EM_PREPARO", { statusChangedAt: now.toISOString() })];
      return { ok: true, data: { order: { canUndo: true } } };
    });
    render(<CozinhaPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Iniciar preparo" }));

    expect(transition).toHaveBeenCalledWith("13", "EM_PREPARO");
    const preparo = screen.getByRole("region", { name: "Em preparo" });
    await waitFor(() => expect(within(preparo).getByRole("article", { name: "Pedido 0013" })).toBeInTheDocument());
    expect(screen.getByText(/Pedido #0013 · Em preparo/)).toBeInTheDocument();
  });

  it("pedido que já mudou em outro aparelho: aviso claro e a tela recarrega", async () => {
    board.orders = [order("13", "CONFIRMADO")];
    transition.mockResolvedValue({ ok: false, status: 409, error: "x", code: "ORDER_STATE_CHANGED" });
    render(<CozinhaPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Iniciar preparo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Este pedido já mudou. A tela foi atualizada.");
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(2));
  });

  it("evento de pedido em tempo real recarrega; evento que não muda pedido não", async () => {
    vi.useRealTimers();
    render(<CozinhaPage />);
    await screen.findByRole("region", { name: "A preparar" });
    listener?.({ type: "stock.alert" });
    listener?.({ type: "order.created" });
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(2));
  });

  it("P13: tíquete que não saiu aparece na faixa com o link da fila; eventos de impressão vão para a faixa", async () => {
    vi.useRealTimers();
    printHealth = { mode: "QUEUE", printers: 1, printersOnline: 1, failed: 1, stale: 0, waiting: 0, problemOrderIds: ["a"], status: "FAILING" };
    render(<CozinhaPage />);
    await screen.findByRole("region", { name: "A preparar" });
    expect(screen.getByText("1 pedido não foi impresso. Confira na fila de impressão.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver fila de impressão" })).toHaveAttribute("href", "/dashboard/impressoras/fila");
    listener?.({ type: "print.job_failed" });
    expect(onPrintEvent).toHaveBeenCalledWith({ type: "print.job_failed" });
  });

  // P4 (auditoria de exceções): cancelado enquanto a cozinha fazia não some calado.
  it("pedido cancelado fica riscado na coluna onde estava, com o motivo, até tocar em Ok, vi", async () => {
    const canceled = (id: string, wasStatus: KitchenCanceledView["wasStatus"], reasonCode: string | null): KitchenCanceledView => ({
      id, code: id.padStart(4, "0"), type: "MESA", tableLabel: "Mesa 4", customerName: null, canceledAt: minutesAgo(3), wasStatus, reasonCode,
      items: [{ id: `${id}-i`, quantity: 1, name: "Pizza", notes: null, extras: ["Borda recheada"] }],
    });
    board.orders = [order("13", "CONFIRMADO")];
    board.canceled = [canceled("20", "EM_PREPARO", "ITEM_EM_FALTA"), canceled("21", "CONFIRMADO", "PAGAMENTO_NAO_APROVADO")];
    render(<CozinhaPage />);

    const preparo = await screen.findByRole("region", { name: "Em preparo" });
    const card = within(preparo).getByRole("article", { name: "Pedido 0020 cancelado" });
    expect(within(card).getByText("Cancelado. Pare o preparo.")).toBeInTheDocument();
    expect(within(card).getByRole("status")).toHaveTextContent("Motivo: Item em falta.");
    expect(within(card).getByText("Pizza").closest("s")).not.toBeNull();
    expect(within(card).getByText("há 3 min")).toBeInTheDocument();
    expect(within(preparo).queryByText("Nenhum pedido aqui.")).not.toBeInTheDocument();
    // O contador da coluna é só de pedidos ativos.
    expect(within(preparo).getByRole("heading")).toHaveTextContent("Em preparo 0");

    const fila = screen.getByRole("region", { name: "A preparar" });
    const semMotivo = within(fila).getByRole("article", { name: "Pedido 0021 cancelado" });
    expect(within(semMotivo).getByRole("status")).toHaveTextContent(/^Cancelado\. Pare o preparo\.$/); // código do sistema: sem motivo

    await userEvent.click(within(card).getByRole("button", { name: "Ok, vi" }));
    expect(within(preparo).queryByRole("article", { name: "Pedido 0020 cancelado" })).not.toBeInTheDocument();
    expect(within(preparo).getByText("Nenhum pedido aqui.")).toBeInTheDocument();
    expect(within(fila).getByRole("article", { name: "Pedido 0021 cancelado" })).toBeInTheDocument();
  });

  it("API antiga sem `canceled`: a tela funciona igual", async () => {
    board.orders = [order("13", "CONFIRMADO")];
    delete board.canceled;
    render(<CozinhaPage />);
    expect(await screen.findByRole("article", { name: "Pedido 0013" })).toBeInTheDocument();
    expect(canceledReasonText(null)).toBeNull();
    expect(canceledReasonText("CLIENTE_DESISTIU")).toBe("Cliente desistiu");
  });

  it("falha na 1ª carga mostra erro com tentar de novo", async () => {
    apiFetch.mockResolvedValueOnce(new Response("{}", { status: 500 }));
    render(<CozinhaPage />);
    expect(await screen.findByText("Não foi possível carregar os pedidos. Verifique sua internet.")).toBeInTheDocument();
  });
});

describe("aviso sonoro", () => {
  it("abrir a tela não apita; pedido novo que chega apita uma vez; som desligado não apita e fica guardado no aparelho", async () => {
    vi.useRealTimers();
    board.orders = [order("13", "CONFIRMADO")];
    render(<CozinhaPage />);
    await screen.findByRole("article", { name: "Pedido 0013" });
    expect(playChime).not.toHaveBeenCalled();

    board.orders = [order("13", "CONFIRMADO"), order("14", "CONFIRMADO")];
    listener?.({ type: "order.updated" });
    await screen.findByRole("article", { name: "Pedido 0014" });
    expect(playChime).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole("button", { name: "Som ligado" }));
    expect(screen.getByRole("button", { name: "Som desligado" })).toHaveAttribute("aria-pressed", "false");
    expect(window.localStorage.getItem("vitrynow.cozinha.som")).toBe("off");
    board.orders = [...board.orders, order("15", "CONFIRMADO")];
    listener?.({ type: "order.created" });
    await screen.findByRole("article", { name: "Pedido 0015" });
    expect(playChime).toHaveBeenCalledTimes(1);
  });

  it("pedido da cozinha que é cancelado também apita", async () => {
    vi.useRealTimers();
    board.orders = [order("13", "CONFIRMADO")];
    render(<CozinhaPage />);
    await screen.findByRole("article", { name: "Pedido 0013" });
    board.orders = [];
    board.canceled = [{ id: "13", code: "0013", type: "BALCAO", tableLabel: null, customerName: "Bia", canceledAt: new Date().toISOString(), wasStatus: "CONFIRMADO", reasonCode: null, items: [] }];
    listener?.({ type: "order.canceled" });
    await screen.findByRole("article", { name: "Pedido 0013 cancelado" });
    expect(playChime).toHaveBeenCalledTimes(1);
  });

  it("pedido que sai e volta (desfazer) não é pedido novo", () => {
    let state = newArrivals(null, ["a"]);
    expect(state.arrived).toEqual([]);
    state = newArrivals(state.known, ["b"]);
    expect(state.arrived).toEqual(["b"]);
    expect(newArrivals(state.known, ["a", "b"]).arrived).toEqual([]);
  });
});

describe("regras do modo cozinha", () => {
  it("atraso: 10 min aviso, 20 min alerta; quem é: mesa ou tipo e nome", () => {
    expect([kitchenLevel(null), kitchenLevel(9), kitchenLevel(10), kitchenLevel(20)]).toEqual(["ok", "ok", "warn", "danger"]);
    expect(kitchenWho({ type: "MESA", tableLabel: "Mesa 3", customerName: "Bia" })).toBe("Mesa 3");
    expect(kitchenWho({ type: "BALCAO", tableLabel: null, customerName: null })).toBe("Retirada");
    expect(waitingAcceptText(1)).toBe("1 pedido novo esperando o aceite no balcão");
  });
});
