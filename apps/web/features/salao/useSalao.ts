"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePanelServices } from "@/core/services/PanelServices";
import { isResync } from "@/core/gateways/RealtimeGateway";
import { operationRequest } from "@/features/operacao/storeOperations";
import type { FloorLevel, RoomShape, RoomSize } from "@meucardapio/shared-types";
import type { FloorElement, SalaoTable, TableAccount } from "./types";

// SALÃO 3D — dados reais: GET /api/tables (status calculado na API) + GET /api/floor (elementos). Atualiza sozinho pelo tempo real
// (order.*, table.alert, table.updated). A atualização troca só o objeto da mesa que mudou; o 3D re-renderiza só aquela mesa.
export function useSalao() {
  const { realtime } = usePanelServices();
  const [tables, setTables] = useState<SalaoTable[] | null>(null);
  const [elements, setElements] = useState<FloorElement[]>([]);
  const [roomShape, setRoomShape] = useState<RoomShape>("RECT");
  // tamanho do salão (null = automático: as paredes seguem as mesas) e quantos andares
  const [roomSize, setRoomSize] = useState<RoomSize | null>(null);
  const [floorCount, setFloorCount] = useState<FloorLevel>(1);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [reservationRequests, setReservationRequests] = useState(0);
  const version = useRef(0);
  // ORGANIZANDO O SALÃO: as posições ainda não salvas valem mais que as do servidor. A recarga (aviso em tempo real,
  // a de 60 s, a da junção de mesas) continua trazendo status, conta e junções, mas mantém o `layout` da tela e a planta
  // (elementos e formato) da tela.
  const holdLayout = useRef(false);
  const setHoldLayout = useCallback((hold: boolean) => { holdLayout.current = hold; }, []);

  const reloadTables = useCallback(async () => {
    const current = ++version.current;
    const result = await operationRequest<{ tables: SalaoTable[]; reservationRequests?: number }>("/api/tables");
    if (current !== version.current) return;
    if (!result.ok) return setError(result.error);
    setError(null);
    setReservationRequests(result.data.reservationRequests ?? 0);
    // mantém a MESMA referência das mesas que não mudaram (o memo do 3D evita redesenhá-las)
    setTables((prev) => mergeTables(prev, result.data.tables, holdLayout.current));
  }, []);

  const reloadFloor = useCallback(async () => {
    const result = await operationRequest<{ elements: FloorElement[]; roomShape?: RoomShape; roomSize?: RoomSize | null; floorCount?: FloorLevel }>("/api/floor");
    if (!result.ok) {
      if (result.status === 402) setLocked(true);
      else setError(result.error);
      return;
    }
    // ORGANIZANDO O SALÃO: paredes, balcões, plantas, portas e o formato ainda não salvos valem mais que os do servidor.
    // Um pedido de reserva do cliente (table.updated "*") ou a volta da conexão recarregam a planta: antes isso desfazia a edição.
    if (holdLayout.current) return;
    setElements(result.data.elements);
    setRoomShape(result.data.roomShape ?? "RECT");
    setRoomSize(result.data.roomSize ?? null);
    setFloorCount(result.data.floorCount === 2 ? 2 : 1);
  }, []);

  useEffect(() => {
    void reloadTables();
    void reloadFloor();
    const stop = realtime.subscribe((event) => {
      const type = event?.type ?? "";
      if (isResync(event) || type.startsWith("order.") || type === "table.alert" || type === "table.updated") void reloadTables();
      if (isResync(event) || (type === "table.updated" && (event as { tableId?: string }).tableId === "*")) void reloadFloor();
    });
    // o "há X min" envelhece mesmo sem evento
    const timer = window.setInterval(() => void reloadTables(), 60_000);
    return () => {
      version.current += 1;
      stop();
      window.clearInterval(timer);
    };
  }, [realtime, reloadTables, reloadFloor]);

  return { tables, setTables, elements, setElements, roomShape, setRoomShape, roomSize, setRoomSize, floorCount, setFloorCount, error, locked, reloadTables, reloadFloor, setHoldLayout, reservationRequests };
}

export async function loadAccount(tableId: string) {
  return operationRequest<TableAccount>(`/api/tables/${encodeURIComponent(tableId)}/account`);
}

export async function clearAlert(tableId: string, kind: "CALL_WAITER" | "ASK_BILL" | "ALL") {
  return operationRequest<{ ok: true }>(`/api/tables/${encodeURIComponent(tableId)}/alerts/clear`, "POST", { kind });
}

export async function saveFloor(tables: SalaoTable[], elements: FloorElement[], roomShape?: RoomShape, room?: { size: RoomSize | null; floorCount: FloorLevel }) {
  return operationRequest<{ ok: true }>("/api/floor", "PUT", {
    tables: tables.map((t) => ({ id: t.id, ...t.layout })),
    elements: elements.map(({ id: _id, ...e }) => ({ ...e, area: e.area ?? null })),
    ...(roomShape ? { roomShape } : {}),
    ...(room ? { roomSize: room.size, floorCount: room.floorCount } : {}),
  });
}

/** Junta mesas à mesa `tableId` (que vira a principal, ou entra no grupo dela). Uma conta só até receber. */
export async function joinTables(tableId: string, tableIds: string[]) {
  return operationRequest<{ group: { leaderId: string; tableIds: string[]; label: string } }>(`/api/tables/${encodeURIComponent(tableId)}/join`, "POST", { tableIds });
}

/** Separa o grupo da mesa: cada pedido volta para a mesa onde foi feito. */
export async function separateTables(tableId: string) {
  return operationRequest<{ ok: true }>(`/api/tables/${encodeURIComponent(tableId)}/separate`, "POST", {});
}

/**
 * Junta a lista nova do servidor com a da tela. Mesa que não mudou mantém a MESMA referência (o memo do 3D evita
 * redesenhá-la). Com `holdLayout` (organizando o salão), cada mesa fica com o `layout` da tela: posição e formato ainda
 * não salvos não podem ser desfeitos por uma recarga.
 */
export function mergeTables(prev: readonly SalaoTable[] | null, fresh: readonly SalaoTable[], holdLayout: boolean): SalaoTable[] {
  const old = new Map((prev ?? []).map((t) => [t.id, t]));
  return fresh.map((incoming) => {
    const before = old.get(incoming.id);
    const t = holdLayout && before ? { ...incoming, layout: before.layout } : incoming;
    return before && JSON.stringify(before) === JSON.stringify(t) ? before : t;
  });
}
