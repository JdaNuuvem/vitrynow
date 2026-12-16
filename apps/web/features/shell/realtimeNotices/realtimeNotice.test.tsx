import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PanelServicesProvider, type PanelServices } from "@/core/services/PanelServices";
import type { RealtimeEvent } from "@/core/gateways/RealtimeGateway";
import { realtimeNotice } from "./realtimeNotice";
import { RealtimeNotices } from "./RealtimeNotices";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => "/dashboard/pedidos" }));

describe("realtimeNotice (A16)", () => {
  it("transforma os 5 avisos em frase e endereço", () => {
    expect(realtimeNotice({ type: "print.job_failed", jobId: "j", code: "NO_PAPER" })?.text).toBe("Um tíquete não imprimiu: acabou o papel");
    expect(realtimeNotice({ type: "print.job_failed", jobId: "j" })?.href).toBe("/dashboard/impressoras/fila");
    expect(realtimeNotice({ type: "print.stale", count: 3 })?.text).toBe("3 tíquetes estão parados na fila de impressão");
    expect(realtimeNotice({ type: "print.stale", count: 1 })?.text).toBe("1 tíquete está parado na fila de impressão");
    expect(realtimeNotice({ type: "cashier.difference_over_tolerance", sessionId: "s" })?.href).toBe("/dashboard/caixa");
    expect(realtimeNotice({ type: "payment.refund_stuck", orderId: "o" })?.text).toMatch(/estorno travou/);
    expect(realtimeNotice({ type: "payment.reconcile_needed", orderId: "o" })?.text).toMatch(/conferido/);
  });
  it("evento comum não vira aviso", () => {
    expect(realtimeNotice({ type: "order.created" })).toBeNull();
    expect(realtimeNotice(undefined)).toBeNull();
  });
});

describe("RealtimeNotices", () => {
  function setup(role: "OWNER" | "STAFF", areas: string[] | null) {
    let listener: (event?: RealtimeEvent) => void = () => {};
    const services = { realtime: { subscribe: (fn: typeof listener) => { listener = fn; return () => {}; } } } as unknown as PanelServices;
    render(<PanelServicesProvider services={services}><RealtimeNotices role={role} areas={areas} /></PanelServicesProvider>);
    return (event: RealtimeEvent) => act(() => listener(event));
  }

  it("mostra o aviso com o mesmo toast do painel e leva à página", () => {
    const emit = setup("OWNER", null);
    emit({ type: "print.job_failed", jobId: "j", code: "PRINTER_OFFLINE" });
    expect(screen.getByRole("status").textContent).toMatch(/não imprimiu/);
    fireEvent.click(screen.getByRole("button", { name: "Ver fila" }));
    expect(push).toHaveBeenCalledWith("/dashboard/impressoras/fila");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("funcionário sem a área da página não recebe o aviso", () => {
    const emit = setup("STAFF", ["CARDAPIO"]);
    emit({ type: "print.stale", count: 2 });
    expect(screen.queryByRole("status")).toBeNull();
  });
});
