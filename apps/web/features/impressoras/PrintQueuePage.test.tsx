import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PanelServicesProvider, type PanelServices } from "@/core/services/PanelServices";
import { PrintQueuePage } from "./PrintQueuePage";

it.each([
  ["OWNER", "← Impressoras", "/dashboard/impressoras"],
  ["STAFF", "← Início do painel", "/dashboard"],
])("oferece uma saída acessível da fila para %s", async (role, label, href) => {
  const services = {
    auth: { me: vi.fn().mockResolvedValue({ ok: true, data: { user: { role } } }) },
    printQueue: {
      summary: vi.fn().mockResolvedValue({ ok: true, data: { stale: 0 } }),
      list: vi.fn().mockResolvedValue({ ok: true, data: { jobs: [] } }),
    },
  } as unknown as PanelServices;
  render(<PanelServicesProvider services={services}><PrintQueuePage /></PanelServicesProvider>);

  await screen.findByText("Nenhum tíquete na fila.");
  expect(screen.getByRole("link", { name: label })).toHaveAttribute("href", href);
});

it("P13: tíquete que falhou ganha \"Imprimir de novo\" (o parado continua com \"Imprimir agora\") e volta para a fila", async () => {
  const job = { kind: "ORDER_KITCHEN", orderId: "o1", attempts: 3, maxAttempts: 3, createdAt: "2026-12-15T12:00:00.000Z" } as const;
  const printNow = vi.fn().mockResolvedValue({ ok: true, data: { job: { ...job, id: "j1", status: "PENDING", failure: null } } });
  const services = {
    auth: { me: vi.fn().mockResolvedValue({ ok: true, data: { user: { role: "STAFF" } } }) },
    printQueue: {
      summary: vi.fn().mockResolvedValue({ ok: true, data: { stale: 1 } }),
      list: vi.fn().mockResolvedValue({ ok: true, data: { jobs: [
        { ...job, id: "j1", status: "FAILED", failure: { code: "NO_PAPER", message: "A impressora está sem papel." } },
        { ...job, id: "j2", status: "STALE", failure: null },
      ] } }),
      printNow,
    },
  } as unknown as PanelServices;
  render(<PanelServicesProvider services={services}><PrintQueuePage /></PanelServicesProvider>);

  fireEvent.click(await screen.findByRole("button", { name: "Imprimir de novo" }));
  expect(screen.getByRole("button", { name: "Imprimir agora" })).toBeInTheDocument();
  await screen.findByText("Tíquete enviado para a fila.");
  expect(printNow).toHaveBeenCalledWith("j1");
});
