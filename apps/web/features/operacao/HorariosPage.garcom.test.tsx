import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StaffFunctionProvider } from "@/core/session/staffFunction";
import { HorariosPage } from "./HorariosPage";

const operationRequest = vi.fn();
vi.mock("./storeOperations", () => ({ operationRequest: (...args: unknown[]) => operationRequest(...args) }));
vi.mock("@/core/session/useCurrentRole", () => ({ useCurrentRole: () => "STAFF" }));
vi.mock("@/features/onboarding/SetupHints", () => ({ SetupHints: () => null }));

describe("pausar a loja (BUG-060)", () => {
  beforeEach(() => {
    operationRequest.mockResolvedValue({ ok: true, data: { hours: { schedule: null, timezone: "America/Sao_Paulo", pausedUntil: null, closedUntil: null, status: { status: "ABERTO", message: "Aberto" }, prepMinutes: { delivery: null, pickup: null } } } });
  });
  const open = (value: string) => render(<StaffFunctionProvider value={value}><HorariosPage /></StaffFunctionProvider>);

  it("o garçom não vê os botões de pausar e fechar, e lê a quem pedir", async () => {
    open("GARCOM");
    expect(await screen.findByText(/O garçom não pode pausar/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Pausar|Fechar por hoje/ })).toBeNull();
  });
  it("a cozinha continua podendo", async () => {
    open("COZINHA");
    expect(await screen.findByRole("button", { name: "Pausar 15 min" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Fechar por hoje" })).toBeEnabled();
  });
});
