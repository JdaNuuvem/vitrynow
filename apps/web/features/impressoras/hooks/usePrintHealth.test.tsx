import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HttpResult } from "@/core/http/HttpClient";
import { loadPrintHealth, type PrintHealth } from "../printHealth";
import { PRINT_HEALTH_DEBOUNCE_MS, usePrintHealth } from "./usePrintHealth";

vi.mock("../printHealth", async (importOriginal) => ({
  ...await importOriginal<typeof import("../printHealth")>(),
  loadPrintHealth: vi.fn(),
}));

const load = vi.mocked(loadPrintHealth);
const health = (over: Partial<PrintHealth> = {}): PrintHealth => ({
  mode: "QUEUE", printers: 1, printersOnline: 1, failed: 0, stale: 0, waiting: 0, problemOrderIds: [], status: "OK", ...over,
});
const ok = (data: PrintHealth): HttpResult<PrintHealth> => ({ ok: true, data });
const fail = (status: number): HttpResult<PrintHealth> => ({ ok: false, status, error: "x" });
// O intervalo é falso (e o waitFor do testing-library usa setInterval): esvazia as promessas com um setTimeout de verdade.
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const setVisibility = (state: DocumentVisibilityState) => Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });

describe("usePrintHealth (P13)", () => {
  beforeEach(() => {
    load.mockReset();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    setVisibility("visible");
  });
  afterEach(() => {
    vi.useRealTimers();
    setVisibility("visible");
  });

  it("lê ao montar, repete a cada pollMs e para ao desmontar (sem tempo real)", async () => {
    load.mockResolvedValue(ok(health()));
    const { result, unmount } = renderHook(() => usePrintHealth(30_000));
    await settle();
    expect(result.current.health?.status).toBe("OK");
    expect(load).toHaveBeenCalledTimes(1);

    load.mockResolvedValue(ok(health({ failed: 1, problemOrderIds: ["p1"], status: "FAILING" })));
    vi.advanceTimersByTime(30_000);
    await settle();
    expect(result.current.health?.status).toBe("FAILING");
    expect(load).toHaveBeenCalledTimes(2);

    unmount();
    vi.advanceTimersByTime(90_000);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("reload busca na hora (a tela chama nos eventos print.* e device.*); resposta velha não sobrescreve a nova", async () => {
    let slow: (value: HttpResult<PrintHealth>) => void = () => {};
    load.mockReturnValueOnce(new Promise((resolve) => { slow = resolve; }));
    load.mockResolvedValueOnce(ok(health({ printersOnline: 0, status: "OFFLINE" })));
    const { result } = renderHook(() => usePrintHealth());
    await act(async () => { await result.current.reload(); });
    expect(result.current.health?.status).toBe("OFFLINE");
    await act(async () => { slow(ok(health())); });
    expect(result.current.health?.status).toBe("OFFLINE");
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("sem permissão (403) fica sem aviso; falha de rede mantém o último valor", async () => {
    load.mockResolvedValueOnce(ok(health({ stale: 1, problemOrderIds: ["p1"], status: "FAILING" })));
    const { result } = renderHook(() => usePrintHealth());
    await settle();
    expect(result.current.health?.status).toBe("FAILING");

    load.mockResolvedValueOnce(fail(0));
    await act(async () => { await result.current.reload(); });
    expect(result.current.health?.status).toBe("FAILING");

    load.mockResolvedValueOnce(fail(403));
    await act(async () => { await result.current.reload(); });
    expect(result.current.health).toBeNull();
  });

  it("aba escondida não consulta; ao voltar para a aba, atualiza já", async () => {
    load.mockResolvedValue(ok(health()));
    renderHook(() => usePrintHealth(10_000));
    await settle();
    expect(load).toHaveBeenCalledTimes(1);

    setVisibility("hidden");
    vi.advanceTimersByTime(30_000);
    await settle();
    expect(load).toHaveBeenCalledTimes(1);

    setVisibility("visible");
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("evento de impressão repassado pela tela: junta a rajada numa consulta; evento de pedido não consulta", async () => {
    vi.useRealTimers(); // o beforeEach só finge o intervalo; aqui a espera da rajada também
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    load.mockResolvedValue(ok(health()));
    const { result, unmount } = renderHook(() => usePrintHealth(60_000));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(load).toHaveBeenCalledTimes(1);
    act(() => {
      result.current.onRealtime({ type: "order.created" });
      result.current.onRealtime({ type: "print.available" });
      result.current.onRealtime({ type: "print.claimed" });
      result.current.onRealtime({ type: "device.alert" });
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(PRINT_HEALTH_DEBOUNCE_MS); });
    expect(load).toHaveBeenCalledTimes(2);
    act(() => result.current.onRealtime({ type: "order.status_changed" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(PRINT_HEALTH_DEBOUNCE_MS * 2); });
    expect(load).toHaveBeenCalledTimes(2);
    unmount();
  });
});
