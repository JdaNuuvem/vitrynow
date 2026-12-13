// C12 (auditoria de pedidos): depois do 1º "Acompanhar pedido", o andamento se atualiza sozinho até o pedido terminar.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrderTracking } from "@/core/domain/storefront";
import type { HttpResult } from "@/core/http/HttpClient";
import { OrderTrackingPanel, TRACKING_POLL_MS } from "./OrderTrackingPanel";

const tracking = (status: OrderTracking["order"]["status"]): HttpResult<OrderTracking> => ({
  ok: true,
  data: { store: { name: "Loja" }, order: { code: "0042", type: "BALCAO", status, createdAt: "2026-12-12T12:00:00Z", awaitingPayment: false }, timeline: [], cancelReason: null },
});

describe("OrderTrackingPanel: atualização automática (C12)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  async function flush(ms = 0) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }

  it("não consulta antes do 1º toque; depois consulta a cada ciclo e para quando o pedido termina", async () => {
    const read = vi.fn().mockResolvedValueOnce(tracking("PENDENTE")).mockResolvedValueOnce(tracking("CONFIRMADO")).mockResolvedValueOnce(tracking("CONCLUIDO"));
    render(<OrderTrackingPanel read={read} />);
    await flush(TRACKING_POLL_MS * 2);
    expect(read).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Acompanhar pedido/ }));
    await flush();
    expect(screen.getByText(/Status do pedido/)).toBeInTheDocument();
    await flush(TRACKING_POLL_MS);
    expect(read).toHaveBeenCalledTimes(2);
    await flush(TRACKING_POLL_MS);
    expect(read).toHaveBeenCalledTimes(3);
    await flush(TRACKING_POLL_MS * 4);
    expect(read).toHaveBeenCalledTimes(3); // CONCLUIDO: não consulta mais
  });

  it("falha passageira não mostra erro e o ciclo segue", async () => {
    const read = vi.fn().mockResolvedValueOnce(tracking("EM_PREPARO")).mockResolvedValueOnce({ ok: false, status: 503, error: "x" }).mockResolvedValue(tracking("EM_PREPARO"));
    render(<OrderTrackingPanel read={read} />);
    fireEvent.click(screen.getByRole("button", { name: /Acompanhar pedido/ }));
    await flush();
    await flush(TRACKING_POLL_MS);
    expect(screen.queryByText(/Não foi possível atualizar/)).not.toBeInTheDocument();
    await flush(TRACKING_POLL_MS);
    expect(read).toHaveBeenCalledTimes(3);
  });
});
