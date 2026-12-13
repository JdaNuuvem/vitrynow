// Auditoria de pedidos (click-path): C4 entregador recusado, C5 caixa fechado, C6 versão do quadro, C7 recargas fora de ordem e eventos, C8 botão ocupado.
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Order } from "@/core/domain/orders";
import type { HttpResult } from "@/core/http/HttpClient";
import { RESYNC_EVENT, type RealtimeEvent } from "@/core/gateways/RealtimeGateway";
import { PanelServicesProvider, type PanelServices } from "@/core/services/PanelServices";
import type { CardAction } from "../orderActions";
import { RELOAD_DEBOUNCE_MS, affectsBoard, usePedidos } from "./usePedidos";

const router = { push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const runProtected = vi.fn(async (_purpose: string, action: (options?: unknown) => Promise<HttpResult<unknown>>) => action());
vi.mock("@/features/seguranca/SecurityConfirmProvider", () => ({ useSecurityConfirm: () => ({ runProtected }) }));

const ok = <T,>(data: T): HttpResult<T> => ({ ok: true, data });
const fail = (status: number, error: string, code?: string): HttpResult<never> => ({ ok: false, status, error, code });
const order = (over: Partial<Order> = {}): Order =>
  ({ id: "o1", code: "0123", type: "DELIVERY", status: "PENDENTE", customerName: "Ana", totalCents: 6900, items: [], delivererId: null, payment: null, ...over }) as Order;
const action: CardAction = { to: "CONFIRMADO", label: "Aceitar", kind: "ADVANCE", primary: true, requiresReason: false, refund: false, disabledReason: null };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

function setup(gateway: Record<string, unknown> = {}) {
  let listener: ((event?: RealtimeEvent) => void) | null = null;
  const orders = {
    list: vi.fn().mockResolvedValue(ok({ orders: [order()] })),
    transition: vi.fn(),
    cancel: vi.fn(),
    undo: vi.fn(),
    retryRefund: vi.fn(),
    assignDeliverer: vi.fn().mockResolvedValue(ok({})),
    ...gateway,
  };
  const deliverers = { list: vi.fn().mockResolvedValue(ok({ deliverers: [] })) };
  const services = {
    orders,
    deliverers,
    realtime: { subscribe: vi.fn((fn: (event?: RealtimeEvent) => void) => ((listener = fn), () => (listener = null))) },
  } as unknown as PanelServices;
  const wrapper = ({ children }: { children: ReactNode }) => <PanelServicesProvider services={services}>{children}</PanelServicesProvider>;
  const hook = renderHook(() => usePedidos(), { wrapper });
  return { ...hook, orders, deliverers, emit: (event?: RealtimeEvent) => listener?.(event) };
}

describe("usePedidos: eventos em tempo real (C7)", () => {
  it("só o que muda o quadro recarrega", () => {
    for (const type of ["order.created", "order.updated", "payment.refund_done", "table.updated", "print.printed", "realtime.resync"]) expect(affectsBoard({ type }), type).toBe(true);
    expect(affectsBoard(undefined)).toBe(true);
    for (const type of ["print.claimed", "print.available", "stock.low", "cashier.difference_over_tolerance", "device.alert", "ping"]) expect(affectsBoard({ type }), type).toBe(false);
  });

  it("rajada de eventos vira UMA recarga; evento sem efeito no quadro não recarrega", async () => {
    const t = setup();
    await waitFor(() => expect(t.result.current.loadState).toBe("ready"));
    t.orders.list.mockClear();
    act(() => {
      t.emit({ type: "print.claimed" });
      t.emit({ type: "order.created" });
      t.emit({ type: "print.available" });
      t.emit({ type: "print.printed" });
    });
    await new Promise((r) => setTimeout(r, RELOAD_DEBOUNCE_MS + 150));
    expect(t.orders.list).toHaveBeenCalledTimes(1);
  });

  it("voltou a conexão (RESYNC): recarrega pedidos E entregadores", async () => {
    const t = setup();
    await waitFor(() => expect(t.result.current.loadState).toBe("ready"));
    t.orders.list.mockClear();
    t.deliverers.list.mockClear();
    act(() => t.emit(RESYNC_EVENT));
    await waitFor(() => expect(t.orders.list).toHaveBeenCalledTimes(1));
    expect(t.deliverers.list).toHaveBeenCalledTimes(1);
  });

  it("resposta VELHA que chega depois da nova não volta o quadro no tempo", async () => {
    const slow = deferred<HttpResult<unknown>>();
    const list = vi.fn().mockResolvedValueOnce(ok({ orders: [order()] })).mockReturnValueOnce(slow.promise).mockResolvedValueOnce(ok({ orders: [order({ status: "CONFIRMADO" })] }));
    const t = setup({ list });
    await waitFor(() => expect(t.result.current.loadState).toBe("ready"));
    act(() => t.result.current.retryLoad()); // recarga 2 (lenta)
    act(() => t.result.current.retryLoad()); // recarga 3 (rápida, mais nova)
    await waitFor(() => expect(t.result.current.orders[0].status).toBe("CONFIRMADO"));
    await act(async () => slow.resolve(ok({ orders: [order({ status: "PENDENTE" })] })));
    expect(t.result.current.orders[0].status).toBe("CONFIRMADO");
  });

  it("C6: cada recarga bem-sucedida aumenta a versão do quadro", async () => {
    const t = setup();
    await waitFor(() => expect(t.result.current.boardVersion).toBe(1));
    act(() => t.result.current.retryLoad());
    await waitFor(() => expect(t.result.current.boardVersion).toBe(2));
  });
});

describe("usePedidos: ações (C4, C5, C8)", () => {
  it("C8: o pedido segue 'ocupado' até o quadro mostrar o novo estado", async () => {
    const reload = deferred<HttpResult<unknown>>();
    const list = vi.fn().mockResolvedValueOnce(ok({ orders: [order()] })).mockReturnValueOnce(reload.promise);
    const t = setup({ list, transition: vi.fn().mockResolvedValue(ok({ order: { canUndo: false } })) });
    await waitFor(() => expect(t.result.current.loadState).toBe("ready"));
    let done!: Promise<void>;
    act(() => {
      done = t.result.current.transition(order(), action);
    });
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    expect(t.result.current.busyId).toBe("o1");
    await act(async () => {
      reload.resolve(ok({ orders: [order({ status: "CONFIRMADO" })] }));
      await done;
    });
    expect(t.result.current.busyId).toBeNull();
  });

  it("C4: entregador recusado pelo servidor aparece no aviso (antes o select só voltava)", async () => {
    const t = setup({ assignDeliverer: vi.fn().mockResolvedValue(fail(409, "Aceite o pedido antes de escolher o entregador.", "ORDER_NOT_ASSIGNABLE")) });
    await waitFor(() => expect(t.result.current.loadState).toBe("ready"));
    let accepted: boolean | undefined;
    await act(async () => {
      accepted = await t.result.current.assignDeliverer(order(), "d1");
    });
    expect(accepted).toBe(false);
    expect(t.result.current.notice).toBe("Aceite o pedido antes de escolher o entregador.");
  });

  it("C5: caixa já fechado pede a confirmação do dono (não vira erro); com a confirmação, manda o aceite", async () => {
    const cancel = vi.fn().mockResolvedValueOnce(fail(409, "Confirme que entende que isso afeta o caixa já fechado.", "CASH_CLOSED_ACK_REQUIRED")).mockResolvedValueOnce(ok({ refund: "NONE" }));
    const t = setup({ cancel });
    await waitFor(() => expect(t.result.current.loadState).toBe("ready"));
    const draft = { code: "CLIENTE_DESISTIU" as const, text: "" };
    let first: unknown;
    await act(async () => {
      first = await t.result.current.cancel(order({ status: "CONFIRMADO" }), draft);
    });
    expect(first).toEqual({ kind: "needs-cash-ack", message: "Confirme que entende que isso afeta o caixa já fechado." });
    let second: unknown;
    await act(async () => {
      second = await t.result.current.cancel(order({ status: "CONFIRMADO" }), draft, true);
    });
    expect(second).toEqual({ kind: "done" });
    expect(cancel.mock.calls[1][1]).toMatchObject({ acknowledgeClosedCash: true });
  });
});
