import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GarcomTables } from "./GarcomTables";

let access: { userId: string; role: string };
vi.mock("@/core/session/useCurrentAccess", () => ({ useCurrentAccess: () => access }));
const list = vi.fn(async () => ({ ok: true, data: { users: [{ id: "ana", email: "ana@t.com", displayName: "Ana" }, { id: "beto", email: "beto@t.com" }] } }));
const services = { users: { list }, realtime: { subscribe: () => () => undefined } };
vi.mock("@/core/services/PanelServices", () => ({ usePanelServices: () => services }));
const operationRequest = vi.fn();
vi.mock("../storeOperations", () => ({ operationRequest: (...args: unknown[]) => operationRequest(...args) }));

let tables: Record<string, unknown>[];
let refusal: { ok: false; error: string } | null;
beforeEach(() => {
  access = { userId: "ana", role: "STAFF" };
  refusal = null;
  tables = [
    { id: "m1", label: "1", active: true, status: "OCCUPIED", waiter: { id: "ana", name: "Ana" } },
    { id: "m2", label: "2", active: true, status: "FREE", waiter: null },
    { id: "m3", label: "3", active: true, status: "OCCUPIED", waiter: { id: "beto", name: "Beto" } },
    { id: "m4", label: "4", active: false, waiter: null },
  ];
  list.mockClear();
  operationRequest.mockReset().mockImplementation(async (path: string) => (path === "/api/tables" ? { ok: true, data: { tables, settings: { tableEnabled: true } } } : refusal ?? { ok: true, data: { ok: true } }));
});
const row = (name: string) => screen.findByRole("listitem", { name });

describe("mesas no Modo garçom", () => {
  it("lista as mesas ativas com quem atende e o botão de pedido de cada uma", async () => {
    render(<GarcomTables onlyMine={false} />);
    expect(within(await row("Mesa 1")).getByText("Sua mesa")).toBeInTheDocument();
    expect(within(await row("Mesa 3")).getByText("Garçom: Beto")).toBeInTheDocument();
    expect(screen.queryByRole("listitem", { name: "Mesa 4" })).toBeNull();
    expect(screen.getByRole("link", { name: "Fazer pedido na Mesa 2" })).toHaveAttribute("href", "/dashboard/mesas/garcom?pedido=m2");
    expect(screen.getByRole("link", { name: "Novo pedido na mesa" })).toHaveAttribute("href", "/dashboard/mesas/garcom?pedido=escolher");
    expect(within(await row("Mesa 3")).queryByRole("button")).toBeNull(); // mesa do colega: nem assume nem larga
    expect(list).not.toHaveBeenCalled();
  });

  it("assume a mesa livre e larga a própria", async () => {
    render(<GarcomTables onlyMine={false} />);
    await userEvent.click(within(await row("Mesa 2")).getByRole("button", { name: "Assumir mesa" }));
    expect(operationRequest).toHaveBeenCalledWith("/api/tables/m2/waiter", "POST", { userId: "ana" });
    await userEvent.click(within(await row("Mesa 1")).getByRole("button", { name: "Largar mesa" }));
    expect(operationRequest).toHaveBeenCalledWith("/api/tables/m1/waiter", "POST", { userId: null });
  });

  it("recusa do servidor aparece na tela", async () => {
    refusal = { ok: false, error: "Esta mesa já está com outro garçom." };
    render(<GarcomTables onlyMine={false} />);
    await userEvent.click(within(await row("Mesa 2")).getByRole("button", { name: "Assumir mesa" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("já está com outro garçom");
  });

  it("'Só as minhas' mostra só as do garçom", async () => {
    render(<GarcomTables onlyMine />);
    await row("Mesa 1");
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });

  it("o dono escolhe qualquer pessoa da equipe", async () => {
    access = { userId: "dono", role: "OWNER" };
    render(<GarcomTables onlyMine={false} />);
    const select = within(await row("Mesa 2")).getByRole("combobox");
    await screen.findAllByRole("option", { name: "beto" });
    await userEvent.selectOptions(select, "beto");
    expect(operationRequest).toHaveBeenCalledWith("/api/tables/m2/waiter", "POST", { userId: "beto" });
  });

  it("loja sem mesas: a parte some", async () => {
    tables = [];
    const { container } = render(<GarcomTables onlyMine={false} />);
    await vi.waitFor(() => expect(operationRequest).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
