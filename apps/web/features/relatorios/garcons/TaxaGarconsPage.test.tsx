import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TaxaGarconsPage, type WaiterFees } from "./TaxaGarconsPage";

vi.mock("@/features/shell/useStoreTimezone", () => ({ useStoreTimezone: () => "America/Sao_Paulo" }));
const operationRequest = vi.fn();
vi.mock("@/features/operacao/storeOperations", () => ({ operationRequest: (...args: unknown[]) => operationRequest(...args) }));

const fees: WaiterFees = {
  totalCents: 3500,
  waiters: [{ id: "ana", name: "Ana", inTeam: true, feeCents: 2000, accounts: 1 }, { id: "x", name: "Caio", inTeam: false, feeCents: 500, accounts: 1 }],
  unassigned: { feeCents: 1000, accounts: 1 },
  team: [{ id: "ana", name: "Ana" }, { id: "beto", name: "Beto" }],
  accounts: [
    { id: "r1", receivedAt: "2026-12-17T22:30:00.000Z", tableLabel: "Mesa 1", subtotalCents: 20000, feeCents: 2000, waiter: { id: "ana", name: "Ana" } },
    { id: "r2", receivedAt: "2026-12-17T21:00:00.000Z", tableLabel: "Mesa 2", subtotalCents: 10000, feeCents: 1000, waiter: null },
    { id: "r3", receivedAt: "2026-12-17T20:00:00.000Z", tableLabel: "Mesa 3", subtotalCents: 5000, feeCents: 500, waiter: { id: "x", name: "Caio" } },
  ],
  accountsTotal: 3,
};
beforeEach(() => {
  operationRequest.mockReset().mockImplementation(async (path: string) => ({ ok: true, data: path.startsWith("/api/reports/waiter-fees") ? fees : {} }));
});

describe("Taxa dos garçons", () => {
  it("mostra quanto é de cada um, o que ficou sem garçom e o total", async () => {
    render(<TaxaGarconsPage />);
    const table = await screen.findByRole("table", { name: "Taxa de cada garçom" });
    const row = (name: RegExp) => within(table).getByRole("row", { name });
    expect(row(/Ana/)).toHaveTextContent(/R\$\s20,00/);
    expect(row(/Caio/)).toHaveTextContent("saiu da equipe");
    expect(row(/Sem garçom/)).toHaveTextContent(/R\$\s10,00/);
    expect(row(/Total/)).toHaveTextContent(/R\$\s35,00/);
  });

  it("o dono dá a conta sem garçom a uma pessoa e a lista recarrega", async () => {
    render(<TaxaGarconsPage />);
    await userEvent.selectOptions(await screen.findByRole("combobox", { name: "Garçom da conta da Mesa 2" }), "beto");
    expect(operationRequest).toHaveBeenCalledWith("/api/receipts/r2/waiter", "PATCH", { userId: "beto" });
    expect(operationRequest.mock.calls.filter(([path]) => String(path).startsWith("/api/reports"))).toHaveLength(2);
  });

  it("sem conta no período explica; erro do servidor aparece", async () => {
    operationRequest.mockResolvedValueOnce({ ok: true, data: { ...fees, waiters: [], accounts: [], accountsTotal: 0, totalCents: 0 } });
    render(<TaxaGarconsPage />);
    expect(await screen.findByText("Nenhuma taxa de serviço neste período.")).toBeInTheDocument();
    operationRequest.mockResolvedValueOnce({ ok: false, status: 400, error: "Escolha um período menor." });
    await userEvent.click(screen.getByRole("button", { name: "Últimos 30 dias" }));
    expect(await screen.findByText("Escolha um período menor.")).toBeInTheDocument();
  });
});
