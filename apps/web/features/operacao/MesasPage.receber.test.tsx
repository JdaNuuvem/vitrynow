import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MesasPage } from "./MesasPage";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/core/session/useCurrentRole", () => ({ useCurrentRole: () => "STAFF" }));
const services = { realtime: { subscribe: () => () => undefined }, orders: {} };
vi.mock("@/core/services/PanelServices", () => ({ usePanelServices: () => services }));
vi.mock("./servir/ServeAlert", () => ({ ServeAlert: () => null }));
vi.mock("@/features/onboarding/SetupHints", () => ({ SetupHints: () => null }));
vi.mock("@/features/onboarding/HowTo", () => ({ HowTo: () => null }));

const table = (id: string, accountCents: number) => ({ id, label: `Mesa ${id}`, active: true, position: 1, qrPath: `/m/${id}`, free: !accountCents, pendingOrders: 0, accountOrders: accountCents ? 1 : 0, accountCents });
const CLOSED = "O caixa está fechado. Abra o caixa para receber em dinheiro.";
let total = 2500;
let afterReceive = 2500;
const operationRequest = vi.fn(async (path: string, method?: string) => {
  if (path.endsWith("/receive") && method === "POST") {
    total = afterReceive;
    return { ok: false, status: 409, error: CLOSED };
  }
  if (path.endsWith("/account")) {
    const id = path.split("/")[3];
    return { ok: true, data: { table: { id, label: `Mesa ${id}` }, orders: [], pendingOrders: 0, totalCents: id === "1" ? total : 1000 } };
  }
  return { ok: true, data: { tables: [table("1", total), table("2", 1000)], settings: { qrOrderingEnabled: true, qrOrdersNeedApproval: true } } };
});
vi.mock("./storeOperations", () => ({ operationRequest: (...args: unknown[]) => operationRequest(...(args as [string, string?])) }));

async function receive() {
  render(<MesasPage />);
  fireEvent.click(await screen.findByRole("button", { name: /Mesa 1/ }));
  fireEvent.click(await screen.findByRole("button", { name: /Receber R\$/ }));
}

describe("Mesas: recusa do servidor ao receber", () => {
  beforeEach(() => { total = 2500; afterReceive = 2500; });

  // BUG-062: o erro saía no topo da página, fora da vista de quem tocou em Receber.
  it("o erro aparece junto do botão Receber, uma vez só, e some ao trocar de mesa", async () => {
    await receive();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(CLOSED);
    expect(alert.closest("form")).toContainElement(screen.getByRole("button", { name: /Receber R\$/ }));
    fireEvent.click(screen.getByRole("button", { name: /Mesa 2/ }));
    await screen.findByRole("button", { name: /Receber R\$ 10,00/ });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("se a conta zerou no meio do caminho, o formulário sai mas o erro continua na tela", async () => {
    afterReceive = 0;
    await receive();
    expect(await screen.findByRole("alert")).toHaveTextContent(CLOSED);
    await waitFor(() => expect(screen.queryByRole("button", { name: /Receber R\$/ })).not.toBeInTheDocument());
    expect(screen.getByRole("alert")).toHaveTextContent(CLOSED);
  });
});
