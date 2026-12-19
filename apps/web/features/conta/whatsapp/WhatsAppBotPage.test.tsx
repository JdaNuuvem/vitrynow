import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WhatsAppBotPage } from "./WhatsAppBotPage";

const router = { push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
let role = "STAFF";
vi.mock("@/core/session/useCurrentRole", () => ({ useCurrentRole: () => role }));
vi.mock("./BotMessagesPanel", () => ({ BotMessagesPanel: () => null }));
let pollStatus: (next: unknown) => void = () => {};
vi.mock("./BotConnectionPanel", () => ({ BotConnectionPanel: ({ onStatus }: { onStatus: (next: unknown) => void }) => { pollStatus = onStatus; return null; } }));
vi.mock("@/features/onboarding/HowTo", () => ({ HowTo: () => null }));

const status = (available: boolean) => ({
  feature: { available },
  serverConfigured: true,
  provisionable: true,
  instanceName: "loja",
  connection: { state: null, number: "5521999999999", connectedNumber: null, profileName: null, sameNumber: null },
  testMode: { enabled: true, numbers: [] },
});

afterEach(() => { role = "STAFF"; vi.unstubAllGlobals(); });

// A licença da Evolution API exige um aviso de uso visível no sistema: com ou sem o recurso no plano.
describe("aviso de uso da Evolution API", () => {
  it.each([true, false])("aparece na tela do robô (recurso no plano: %s)", async (available) => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(status(available)), { status: 200 })));
    render(<WhatsAppBotPage />);
    await waitFor(() => expect(screen.queryByText("Carregando o robô de WhatsApp")).toBeNull());
    expect(screen.getByRole("link", { name: "Evolution API" }).getAttribute("href")).toContain("evolution-api");
  });
});

it("a consulta de status a cada 3 s não apaga o número de teste que está sendo digitado", async () => {
  role = "OWNER";
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(status(true)), { status: 200 })));
  render(<WhatsAppBotPage />);
  const field = await screen.findByLabelText<HTMLTextAreaElement>(/Números de teste/);
  fireEvent.change(field, { target: { value: "21999" } });
  act(() => pollStatus(status(true))); // mesmo conteúdo, objeto novo
  expect(field.value).toBe("21999");
  act(() => pollStatus({ ...status(true), testMode: { enabled: true, numbers: ["5521988887777"] } })); // mudou no servidor
  expect(field.value).toBe("5521988887777");
});
