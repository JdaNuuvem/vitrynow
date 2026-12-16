import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { PanelServicesProvider, type PanelServices } from "@/core/services/PanelServices";
import { inicioOrderAccess, useInicioData } from "./useInicioData";

describe("filas da visão geral", () => {
  it("limpa o faturamento quando o relatório excede o limite e orienta escolher um período menor", async () => {
    const getSummary = vi.fn().mockResolvedValue({ ok: true, data: { openCount: 0, revenueCents: 4200 } });
    const services = {
      orders: {
        history: vi.fn().mockResolvedValue({ ok: true, data: { total: 1, rows: [] } }),
        awaitingPayments: vi.fn().mockResolvedValue({ ok: true, data: { count: 0, orders: [] } }),
      },
      reports: { getSummary },
    } as unknown as PanelServices;
    const wrapper = ({ children }: { children: ReactNode }) => (
      <PanelServicesProvider services={services}>{children}</PanelServicesProvider>
    );
    const { result } = renderHook(() => useInicioData("month"), { wrapper });
    await waitFor(() => expect(result.current.month.data?.revenueCents).toBe(4200));

    getSummary.mockResolvedValueOnce({ ok: false, status: 422, code: "REPORT_TOO_LARGE", error: "Limite excedido" });
    act(() => result.current.month.retry());
    await waitFor(() => expect(result.current.month.error).toMatch(/período menor/i));
    expect(result.current.month.data).toBeNull();
    expect(result.current.month.updatedAt).toBeNull();
    expect(result.current.week.data?.revenueCents).toBe(4200);
  });

  it("consulta Hoje sob demanda e não reutiliza as vendas de ontem se a atualização da meia-noite falhar", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T02:59:59Z"));
    const getSummary = vi.fn().mockResolvedValue({ ok: true, data: { openCount: 0, orderCount: 8 } });
    const services = {
      orders: {
        history: vi.fn().mockResolvedValue({ ok: true, data: { total: 1, rows: [] } }),
        awaitingPayments: vi.fn().mockResolvedValue({ ok: true, data: { count: 0, orders: [] } }),
      },
      reports: { getSummary },
    } as unknown as PanelServices;
    const wrapper = ({ children }: { children: ReactNode }) => (
      <PanelServicesProvider services={services}>{children}</PanelServicesProvider>
    );
    try {
      const { result, rerender, unmount } = renderHook(
        (period: "week" | "today") => useInicioData(period), { initialProps: "week" as "week" | "today", wrapper },
      );
      await act(async () => {});
      const previous = new Date("2026-11-30T03:00:00Z");
      expect(getSummary).not.toHaveBeenCalledWith({ from: previous, to: previous });
      await act(async () => { rerender("today"); });
      expect(getSummary).toHaveBeenCalledWith({ from: previous, to: previous });
      expect(result.current.today.data?.orderCount).toBe(8);

      getSummary.mockResolvedValue({ ok: false, status: 500, error: "Sem conexão" });
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      const next = new Date("2026-12-01T03:00:00Z");
      expect(getSummary).toHaveBeenCalledWith({ from: next, to: next });
      expect(result.current.today.error).toBeTruthy();
      expect(result.current.today.data).toBeNull();
      expect(result.current.open.data?.total).toBe(1);
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it("isola os erros e descarta o último total quando o servidor revoga o acesso", async () => {
    let waitingStatus = 200;
    const history = vi.fn().mockResolvedValue({ ok: true, data: { total: 7, rows: [], period: null, nextCursor: null, timezone: "America/Sao_Paulo" } });
    const awaitingPayments = vi.fn(async () => waitingStatus === 200
      ? { ok: true, data: { count: 2, orders: [] } }
      : { ok: false, status: waitingStatus, error: "Falha" });
    const services = {
      orders: { history, awaitingPayments },
      reports: { getSummary: vi.fn().mockRejectedValue(new Error("Sem conexão")) },
    } as unknown as PanelServices;
    const wrapper = ({ children }: { children: ReactNode }) => (
      <PanelServicesProvider services={services}>{children}</PanelServicesProvider>
    );
    const { result } = renderHook(() => useInicioData(), { wrapper });
    await waitFor(() => expect(result.current.waiting.data?.count).toBe(2));
    expect(result.current.month.data).toBeNull();
    expect(result.current.month.error).toBeTruthy();
    expect(result.current.open.data?.total).toBe(7);
    expect(history).toHaveBeenCalledWith({ status: "ABERTO", limit: 4 });
    expect(awaitingPayments).toHaveBeenCalledTimes(1);

    waitingStatus = 500;
    act(() => result.current.waiting.retry());
    await waitFor(() => expect(result.current.waiting.error).toBeTruthy());
    expect(result.current.waiting.data?.count).toBe(2);
    expect(result.current.waiting.updatedAt).toBeInstanceOf(Date);

    waitingStatus = 403;
    act(() => result.current.waiting.retry());
    await waitFor(() => expect(result.current.waiting.data).toBeNull());
    expect(result.current.waiting.updatedAt).toBeNull();
    expect(result.current.open.data?.total).toBe(7);
  });
});

describe("A9: o Início só chama o que a pessoa pode ver", () => {
  it("funcionário só com Relatórios não pede Pix pendentes e vê o aviso de acesso", async () => {
    const awaitingPayments = vi.fn().mockResolvedValue({ ok: true, data: { count: 0, orders: [] } });
    const history = vi.fn().mockResolvedValue({ ok: true, data: { total: 1, rows: [] } });
    const services = {
      orders: { history, awaitingPayments },
      reports: { getSummary: vi.fn().mockResolvedValue({ ok: true, data: { openCount: 0 } }) },
    } as unknown as PanelServices;
    const wrapper = ({ children }: { children: ReactNode }) => (
      <PanelServicesProvider services={services}>{children}</PanelServicesProvider>
    );
    const access = { userId: "u1", role: "STAFF" as const, areas: ["RELATORIOS"] };
    const { result } = renderHook(() => useInicioData("week", access), { wrapper });
    await waitFor(() => expect(history).toHaveBeenCalled());
    expect(awaitingPayments).not.toHaveBeenCalled();
    expect(result.current.waiting.error).toMatch(/acesso indisponível/i);
  });

  it("enquanto o acesso carrega, não chama as filas", () => {
    expect(inicioOrderAccess({ userId: null, role: null, areas: null })).toEqual({ ready: false, pix: false, kanban: false });
    expect(inicioOrderAccess({ userId: "u", role: "STAFF", areas: ["MESAS"] })).toEqual({ ready: true, pix: false, kanban: true });
    expect(inicioOrderAccess({ userId: "u", role: "OWNER", areas: null })).toEqual({ ready: true, pix: true, kanban: true });
  });
});
