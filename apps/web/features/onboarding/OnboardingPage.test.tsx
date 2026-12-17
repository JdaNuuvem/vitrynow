import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OnboardingPage } from "./OnboardingPage";

const DATA = { emailVerified: false, progress: { done: 1, total: 8 }, readyToShare: false, guide: [] };
vi.mock("@/lib/api", () => ({ apiFetch: async () => new Response(JSON.stringify(DATA), { status: 200 }) }));
vi.mock("@/features/shell/StoreProvider", () => ({ useStore: () => null }));
const me = vi.fn();
const services = { auth: { me } };
vi.mock("@/core/services/PanelServices", () => ({ usePanelServices: () => services }));

const signedAs = (role: "OWNER" | "STAFF") => me.mockResolvedValue({ ok: true, data: { user: { role } } });

describe("Primeiros passos: confirmar o e-mail", () => {
  beforeEach(() => me.mockReset());

  it("o dono sem e-mail confirmado vê o pedido de confirmação", async () => {
    signedAs("OWNER");
    render(<OnboardingPage />);
    expect(await screen.findByRole("heading", { name: "Confirme seu e-mail" })).toBeInTheDocument();
  });

  // BUG-059: a confirmação libera a assinatura da loja, que é só do dono.
  it("o funcionário não vê o pedido de confirmação", async () => {
    signedAs("STAFF");
    render(<OnboardingPage />);
    expect(await screen.findByRole("heading", { name: "Configuração da loja" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Confirme seu e-mail" })).not.toBeInTheDocument();
  });
});
