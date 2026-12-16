import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConnectionListener } from "@/core/gateways/RealtimeGateway";
import { PanelServicesProvider, type PanelServices } from "@/core/services/PanelServices";
import { CONNECTION_GRACE_MS } from "../hooks/useConnection";
import { ConnectionNotice } from "./ConnectionNotice";

function setup(withWatch = true) {
  let listener: ConnectionListener = () => {};
  const realtime = {
    subscribe: vi.fn(() => () => {}),
    ...(withWatch ? { watchConnection: vi.fn((fn: ConnectionListener) => { listener = fn; fn(true); return () => {}; }) } : {}),
  };
  render(<PanelServicesProvider services={{ realtime } as unknown as PanelServices}><ConnectionNotice /></PanelServicesProvider>);
  return { emit: (online: boolean) => act(() => listener(online)) };
}

describe("ConnectionNotice (P14)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("conectado: não mostra nada", () => {
    setup();
    expect(screen.queryByText(/Sem conexão|Sem internet/)).toBeNull();
  });

  it("queda curta não pisca; passou do tempo de carência, avisa; voltou, some", async () => {
    const t = setup();
    t.emit(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(CONNECTION_GRACE_MS - 100); });
    expect(screen.queryByText(/Sem conexão com o servidor/)).toBeNull();
    t.emit(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(CONNECTION_GRACE_MS * 2); });
    expect(screen.queryByText(/Sem conexão com o servidor/)).toBeNull();

    t.emit(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(CONNECTION_GRACE_MS); });
    expect(screen.getByRole("status")).toHaveTextContent("Sem conexão com o servidor. Tentando de novo…");
    t.emit(true);
    expect(screen.queryByText(/Sem conexão com o servidor/)).toBeNull();
  });

  it("aparelho sem internet: avisa na hora, mesmo sem o aviso do gateway (gateway antigo)", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    setup(false);
    expect(screen.getByRole("alert")).toHaveTextContent("Sem internet neste aparelho.");
  });
});
