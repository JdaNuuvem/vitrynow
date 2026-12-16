import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FloorElement } from "./types";

// Organizar salão: a recarga da planta (pedido de reserva do cliente publica table.updated "*"; a volta da conexão
// também recarrega) não pode desfazer paredes, balcões e formato ainda não salvos.
const { request, listeners, services } = vi.hoisted(() => {
  const listeners: ((e: unknown) => void)[] = [];
  // o MESMO objeto a cada render (como o provedor real): senão o efeito do hook reinscreve sem parar
  const services = { realtime: { subscribe: (fn: (e: unknown) => void) => { listeners.push(fn); return () => undefined; } } };
  return { request: vi.fn(), listeners, services };
});
vi.mock("@/features/operacao/storeOperations", () => ({ operationRequest: request }));
vi.mock("@/core/services/PanelServices", () => ({ usePanelServices: () => services }));

import { useSalao } from "./useSalao";

const servidor: FloorElement[] = [{ id: "w1", kind: "WALL", posX: 0, posZ: 0, width: 4, depth: 0.15, rotation: 0 }];
const emit = (event: unknown) => act(async () => { for (const fn of listeners) fn(event); });

beforeEach(() => {
  listeners.length = 0;
  request.mockReset();
  request.mockImplementation(async (url: string) =>
    url === "/api/floor" ? { ok: true, data: { elements: servidor, roomShape: "RECT" } } : { ok: true, data: { tables: [] } });
});

describe("salão: recarga da planta", () => {
  it("organizando: elementos e formato da tela ficam; fora da edição, vale o servidor", async () => {
    const { result } = renderHook(() => useSalao());
    await waitFor(() => expect(result.current.elements).toEqual(servidor));

    act(() => {
      result.current.setHoldLayout(true);
      result.current.setElements([...servidor, { kind: "PLANT", posX: 2, posZ: 2, width: 0.8, depth: 0.8, rotation: 0 }]);
      result.current.setRoomShape("U");
    });
    await emit({ type: "table.updated", tableId: "*" });
    expect(request).toHaveBeenCalledWith("/api/floor");
    expect(result.current.elements).toHaveLength(2);
    expect(result.current.roomShape).toBe("U");

    act(() => result.current.setHoldLayout(false));
    await emit({ type: "table.updated", tableId: "*" });
    await waitFor(() => expect(result.current.elements).toEqual(servidor));
    expect(result.current.roomShape).toBe("RECT");
  });
});
