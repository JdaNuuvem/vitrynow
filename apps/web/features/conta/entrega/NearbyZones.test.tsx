import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NearbyZonesView } from "@meucardapio/shared-types";
import { NearbyZones } from "./NearbyZones";

const api = vi.hoisted(() => ({ search: vi.fn(), add: vi.fn() }));
vi.mock("./nearbyApi", () => ({ nearbyApi: api }));
const locate = vi.hoisted(() => vi.fn());
vi.mock("./deviceLocation", async (original) => ({ ...(await original<typeof import("./deviceLocation")>()), locateDevice: locate }));

const VIEW: NearbyZonesView = {
  origin: { label: "100, Rua da Conceição, Centro, Niterói", approximate: true },
  radiusKm: 6,
  places: [
    { name: "Ingá", distanceKm: 1.2, feeCents: 500, exists: false },
    { name: "Centro", distanceKm: 1.5, feeCents: 500, exists: true },
    { name: "Icaraí", distanceKm: 3, feeCents: 800, exists: false },
    { name: "Santa Rosa", distanceKm: 5.4, feeCents: 1200, exists: false },
  ],
};

describe("NearbyZones (bairros ao redor por km)", () => {
  beforeEach(() => {
    api.search.mockReset().mockResolvedValue({ ok: true, data: VIEW });
    api.add.mockReset().mockResolvedValue({ ok: true, data: { created: 2, skipped: 0 } });
  });

  it("busca com as faixas sugeridas, mostra onde achou a loja e já marca os bairros novos com a taxa", async () => {
    render(<NearbyZones />);
    fireEvent.click(screen.getByRole("button", { name: "Buscar bairros ao redor" }));
    await screen.findByText(/Loja localizada em/);
    expect(api.search).toHaveBeenCalledWith([{ upToKm: 2, feeCents: 500 }, { upToKm: 4, feeCents: 800 }, { upToKm: 6, feeCents: 1200 }]);
    expect(screen.getByText(/as distâncias são aproximadas/)).toBeTruthy();
    expect(screen.getByText("Já cadastrado")).toBeTruthy();
    expect((screen.getByRole("checkbox", { name: /Centro/ }) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByRole("button", { name: "Adicionar 3 bairros" })).toBeTruthy();
  });

  it("desmarcar e mexer nas faixas recalcula na hora; adiciona só os marcados com a taxa da faixa", async () => {
    const onAdded = vi.fn();
    render(<NearbyZones onAdded={onAdded} />);
    fireEvent.click(screen.getByRole("button", { name: "Buscar bairros ao redor" }));
    await screen.findByText(/Loja localizada em/);
    fireEvent.click(screen.getByRole("checkbox", { name: /Ingá/ }));
    // última faixa passa a ir só até 5 km: Santa Rosa (5,4 km) sai das faixas
    fireEvent.change(screen.getByLabelText("Faixa 3: até quantos km"), { target: { value: "5" } });
    expect(screen.getByText("Fora das faixas")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Adicionar 1 bairro" }));
    await waitFor(() => expect(api.add).toHaveBeenCalledWith([{ name: "Icaraí", feeCents: 800 }]));
    await screen.findByText("2 bairros adicionados.");
    expect(onAdded).toHaveBeenCalledWith(2);
  });

  it("faixas fora de ordem: avisa e não deixa buscar", () => {
    render(<NearbyZones />);
    fireEvent.change(screen.getByLabelText("Faixa 2: até quantos km"), { target: { value: "1" } });
    expect(screen.getByRole("alert").textContent).toMatch(/mais longe que a anterior/);
    expect((screen.getByRole("button", { name: "Buscar bairros ao redor" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("erro do mapa aparece com o texto da API", async () => {
    api.search.mockResolvedValue({ ok: false, status: 503, error: "O mapa não respondeu agora. Tente de novo em alguns segundos.", code: "GEO_UNAVAILABLE" });
    render(<NearbyZones />);
    fireEvent.click(screen.getByRole("button", { name: "Buscar bairros ao redor" }));
    expect(await screen.findByText(/O mapa não respondeu agora/)).toBeTruthy();
  });
  it("Minha localização atual: pega a posição do aparelho e busca a partir dela", async () => {
    locate.mockReset().mockResolvedValue({ ok: true, origin: { lat: -22.9, lng: -43.1, accuracyM: 30 } });
    api.search.mockResolvedValue({ ok: true, data: { ...VIEW, origin: { label: "Rua X, Centro", approximate: false, source: "DEVICE" } } });
    render(<NearbyZones />);
    fireEvent.click(screen.getByRole("radio", { name: "Minha localização atual" }));
    await screen.findByText(/precisão de 30 m/);
    fireEvent.click(screen.getByRole("button", { name: "Buscar bairros ao redor" }));
    await screen.findByText(/a partir de onde você está/);
    expect(api.search).toHaveBeenCalledWith(expect.any(Array), { lat: -22.9, lng: -43.1, accuracyM: 30 });
  });

  it("Minha localização atual negada: explica como liberar e não busca", async () => {
    locate.mockReset().mockResolvedValue({ ok: false, error: "A localização foi bloqueada." });
    render(<NearbyZones />);
    fireEvent.click(screen.getByRole("radio", { name: "Minha localização atual" }));
    expect((await screen.findByRole("alert")).textContent).toContain("bloqueada");
    expect((screen.getByRole("button", { name: "Buscar bairros ao redor" }) as HTMLButtonElement).disabled).toBe(true);
    expect(api.search).not.toHaveBeenCalled();
  });
});
