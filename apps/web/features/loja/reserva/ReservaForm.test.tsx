import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { firstReservationDay, ReservaForm } from "./ReservaForm";

// Reserva pedida pelo cliente: dia e hora no fuso do RESTAURANTE; o código fica só no aparelho e vai no corpo da consulta.
const request = vi.hoisted(() => vi.fn());
vi.mock("@/features/operacao/storeOperations", () => ({ operationRequest: request }));

const TZ = "America/Manaus"; // UTC-4 o ano todo: 20:00 local = 00:00 UTC do dia seguinte
const token = "mcr_" + "a".repeat(43);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T15:00:00.000Z"));
  localStorage.clear();
  request.mockReset();
});
afterEach(() => { vi.useRealTimers(); });

it("envia o horário no fuso da loja, guarda o código e mostra que aguarda o restaurante", async () => {
  request.mockImplementation(async (url: string, _method: string, body: { token?: string }) => {
    if (url.endsWith("/reservations")) return { ok: true, data: { token, status: "REQUESTED" } };
    if (url.endsWith("/reservations/lookup") && body.token === token) return { ok: true, data: { status: "REQUESTED", startsAt: "2026-12-20T00:00:00.000Z", partySize: 4, tableLabel: null } };
    return { ok: false, status: 404, error: "Reserva não encontrada." };
  });
  render(<ReservaForm slug="ramenku" timeZone={TZ} accepting whatsapp={null} />);
  fireEvent.change(screen.getByLabelText("Seu nome"), { target: { value: "Bia" } });
  fireEvent.change(screen.getByLabelText("Telefone com DDD"), { target: { value: "(11) 98765-4321" } });
  fireEvent.change(screen.getByLabelText("Pessoas"), { target: { value: "4" } });
  fireEvent.change(screen.getByLabelText("Dia"), { target: { value: "2026-12-19" } });
  fireEvent.change(screen.getByLabelText("Horário"), { target: { value: "20:00" } });
  fireEvent.click(screen.getByRole("button", { name: "Pedir reserva" }));

  await waitFor(() => expect(request).toHaveBeenCalledWith("/stores/ramenku/reservations", "POST",
    { customerName: "Bia", customerPhone: "(11) 98765-4321", partySize: 4, startsAt: "2026-12-20T00:00:00.000Z" }));
  expect(await screen.findByText("Aguardando o restaurante confirmar")).toBeVisible();
  expect(JSON.parse(localStorage.getItem("vitrynow.reservations.ramenku")!)).toEqual([token]);
  expect(request).toHaveBeenCalledWith("/stores/ramenku/reservations/lookup", "POST", { token });
});

it("horário em menos de 30 minutos não envia; reserva confirmada mostra a mesa", async () => {
  localStorage.setItem("vitrynow.reservations.ramenku", JSON.stringify([token]));
  request.mockResolvedValue({ ok: true, data: { status: "BOOKED", startsAt: "2026-12-20T00:00:00.000Z", partySize: 2, tableLabel: "12" } });
  render(<ReservaForm slug="ramenku" timeZone={TZ} accepting whatsapp={null} />);
  expect(await screen.findByText("Reserva confirmada")).toBeVisible();
  expect(screen.getByText(/Mesa 12/)).toBeVisible();

  fireEvent.change(screen.getByLabelText("Seu nome"), { target: { value: "Bia" } });
  fireEvent.change(screen.getByLabelText("Telefone com DDD"), { target: { value: "11987654321" } });
  fireEvent.change(screen.getByLabelText("Dia"), { target: { value: "2026-12-15" } });
  fireEvent.change(screen.getByLabelText("Horário"), { target: { value: "11:15" } }); // 15:15 UTC: só 15 min daqui
  expect(screen.getByRole("alert")).toHaveTextContent("a partir de 30 minutos");
  expect(screen.getByRole("button", { name: "Pedir reserva" })).toBeDisabled();
});

it("restaurante sem reserva pelo link: mostra o aviso e o WhatsApp, sem formulário", async () => {
  render(<ReservaForm slug="ramenku" timeZone={TZ} accepting={false} whatsapp="11987654321" />);
  expect(screen.getByRole("status")).toHaveTextContent("não está recebendo pedidos de reserva");
  expect(screen.getByRole("link", { name: "Falar pelo WhatsApp" })).toHaveAttribute("href", expect.stringContaining("wa.me/5511987654321"));
  expect(screen.queryByRole("button", { name: "Pedir reserva" })).not.toBeInTheDocument();
});

it("BUG-030: abre hoje enquanto dá tempo de pedir para as 20:00 e, depois disso, amanhã (no fuso da loja)", () => {
  expect(firstReservationDay(new Date("2026-12-16T15:00:00Z"), TZ)).toBe("2026-12-16"); // 11:00 em Manaus
  expect(firstReservationDay(new Date("2026-12-16T23:30:00Z"), TZ)).toBe("2026-12-16"); // 19:30: ainda dá (30 min)
  expect(firstReservationDay(new Date("2026-12-16T23:31:00Z"), TZ)).toBe("2026-12-17"); // 19:31: já não dá
  expect(firstReservationDay(new Date("2026-12-17T02:00:00Z"), TZ)).toBe("2026-12-17"); // 22:00
  expect(firstReservationDay(new Date("2027-01-01T01:00:00Z"), TZ)).toBe("2027-01-01"); // 31/12 à noite
});
