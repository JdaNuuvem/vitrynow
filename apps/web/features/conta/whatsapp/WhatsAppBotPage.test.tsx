import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WhatsAppBotPage } from "./WhatsAppBotPage";

const router = { push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/core/session/useCurrentRole", () => ({ useCurrentRole: () => "STAFF" }));
vi.mock("@/features/onboarding/HowTo", () => ({ HowTo: () => null }));

const status = (available: boolean) => ({
  feature: { available },
  serverConfigured: true,
  provisionable: true,
  instanceName: "loja",
  connection: { state: null, number: "5521999999999", connectedNumber: null, profileName: null, sameNumber: null },
  testMode: { enabled: true, numbers: [] },
});

afterEach(() => vi.unstubAllGlobals());

// A licença da Evolution API exige um aviso de uso visível no sistema: com ou sem o recurso no plano.
describe("aviso de uso da Evolution API", () => {
  it.each([true, false])("aparece na tela do robô (recurso no plano: %s)", async (available) => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(status(available)), { status: 200 })));
    render(<WhatsAppBotPage />);
    await waitFor(() => expect(screen.queryByText("Carregando o robô de WhatsApp")).toBeNull());
    expect(screen.getByRole("link", { name: "Evolution API" }).getAttribute("href")).toContain("evolution-api");
  });
});
