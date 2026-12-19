import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BotConnectionPanel } from "./BotConnectionPanel";
import type { BotStatus } from "./botModel";

const router = { push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const payload: BotStatus = {
  feature: { available: true },
  serverConfigured: true,
  provisionable: true,
  instanceName: "loja",
  connection: { state: null, number: "552135402100", connectedNumber: null, profileName: null, sameNumber: null },
};

afterEach(() => vi.unstubAllGlobals());

it("conecta só por QR Code: um botão, sem opção de código, e mostra a imagem", async () => {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ instanceName: "loja", qrcode: "QUJD", pairingCode: null, status: "qrcode" }), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  render(<BotConnectionPanel payload={payload} canEdit onStatus={vi.fn()} reload={vi.fn(async () => {})} />);
  expect(screen.queryByText(/código no celular/i)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Escanear QR Code" }));
  const image = await screen.findByAltText("QR Code para conectar o WhatsApp da loja");
  expect(image.getAttribute("src")).toBe("data:image/png;base64,QUJD");
  expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ method: "qrcode" });
  expect(screen.getByRole("button", { name: "Cancelar" })).toBeTruthy();
});
