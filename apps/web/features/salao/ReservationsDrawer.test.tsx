import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { Reservation, SalaoTable } from "./types";
import { ReservationsDrawer } from "./SalaoExtras";

// Gaveta de reservas: o pedido do cliente chega "Aguardando confirmação"; a equipe confirma escolhendo a mesa ou recusa.
const request = vi.hoisted(() => vi.fn());
vi.mock("@/features/operacao/storeOperations", () => ({ operationRequest: request }));
vi.mock("@/features/shell/StoreProvider", () => ({ useStore: () => null }));

const tables = [{ id: "t12", label: "12", active: true, layout: { seats: 4 } }] as unknown as SalaoTable[];
const requested: Reservation = { id: "res1", tableId: null, tableLabel: null, customerName: "Bia", customerPhone: "11987654321", partySize: 4, startsAt: "2026-12-20T00:00:00.000Z", durationMin: 90, status: "REQUESTED", notes: null };

beforeEach(() => {
  request.mockReset();
  request.mockImplementation(async (url: string, method?: string) => {
    if (url === "/api/reservations" && !method) return { ok: true, data: { reservations: [requested], settings: { online: true } } };
    if (url === "/api/reservations/settings") return { ok: true, data: { settings: { online: false } } };
    return { ok: true, data: {} };
  });
});

it("confirma o pedido do cliente com a mesa escolhida e recusa outro", async () => {
  const onChanged = vi.fn();
  render(<ReservationsDrawer tables={tables} owner requests={1} onClose={() => {}} onChanged={onChanged} />);
  const item = (await screen.findByText(/Bia/)).closest("li")!;
  expect(within(item).getByText("Aguardando confirmação")).toBeVisible();
  expect(within(item).getByText("Tel. 11987654321")).toBeVisible();
  fireEvent.change(within(item).getByLabelText("Mesa para Bia"), { target: { value: "t12" } });
  fireEvent.click(within(item).getByRole("button", { name: "Confirmar" }));
  await waitFor(() => expect(request).toHaveBeenCalledWith("/api/reservations/res1", "PATCH", { status: "BOOKED", tableId: "t12" }));
  await waitFor(() => expect(onChanged).toHaveBeenCalled());

  fireEvent.click(within(item).getByRole("button", { name: "Recusar" }));
  await waitFor(() => expect(request).toHaveBeenCalledWith("/api/reservations/res1", "PATCH", { status: "CANCELED" }));
});

it("só o dono liga/desliga a reserva pelo link", async () => {
  const { unmount } = render(<ReservationsDrawer tables={tables} owner onClose={() => {}} onChanged={() => {}} />);
  const toggle = await screen.findByRole("switch", { name: "Receber pedidos de reserva pelo link" });
  expect(toggle).toHaveAttribute("aria-checked", "true");
  fireEvent.click(toggle);
  await waitFor(() => expect(request).toHaveBeenCalledWith("/api/reservations/settings", "POST", { online: false }));
  await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "false"));
  unmount();

  render(<ReservationsDrawer tables={tables} onClose={() => {}} onChanged={() => {}} />);
  expect(await screen.findByText("A loja recebe pedidos de reserva pelo link.")).toBeVisible();
  expect(screen.queryByRole("switch")).not.toBeInTheDocument();
});
