import { render, screen } from "@testing-library/react";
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
