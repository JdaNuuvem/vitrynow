import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MENU_REFRESH_MIN_GAP_MS, MENU_REFRESH_MS, useMenuAutoRefresh } from "./useMenuAutoRefresh";

// P12 (E11): o cardápio aberto confere sozinho o que esgotou.
let visibility: DocumentVisibilityState = "visible";
const setVisibility = (value: DocumentVisibilityState) => {
  visibility = value;
  document.dispatchEvent(new Event("visibilitychange"));
};

beforeEach(() => {
  vi.useFakeTimers();
  visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("useMenuAutoRefresh", () => {
  it("busca a cada minuto com a aba visível e não busca com ela escondida", () => {
    const refresh = vi.fn();
    renderHook(() => useMenuAutoRefresh(refresh));
    expect(refresh).not.toHaveBeenCalled(); // o cardápio acabou de chegar
    vi.advanceTimersByTime(MENU_REFRESH_MS);
    expect(refresh).toHaveBeenCalledTimes(1);
    visibility = "hidden";
    vi.advanceTimersByTime(MENU_REFRESH_MS * 3);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("ao voltar para a aba busca na hora, mas não se acabou de buscar", () => {
    const refresh = vi.fn();
    renderHook(() => useMenuAutoRefresh(refresh));
    setVisibility("hidden");
    vi.advanceTimersByTime(MENU_REFRESH_MIN_GAP_MS - 1);
    setVisibility("visible");
    expect(refresh).not.toHaveBeenCalled();
    setVisibility("hidden");
    vi.advanceTimersByTime(5_000);
    setVisibility("visible");
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("desligado (sem cardápio) não faz nada e desmontar para tudo", () => {
    const refresh = vi.fn();
    const { rerender, unmount } = renderHook(({ on }) => useMenuAutoRefresh(refresh, on), { initialProps: { on: false } });
    vi.advanceTimersByTime(MENU_REFRESH_MS * 2);
    expect(refresh).not.toHaveBeenCalled();
    rerender({ on: true });
    vi.advanceTimersByTime(MENU_REFRESH_MS);
    expect(refresh).toHaveBeenCalledTimes(1);
    unmount();
    vi.advanceTimersByTime(MENU_REFRESH_MS * 2);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
