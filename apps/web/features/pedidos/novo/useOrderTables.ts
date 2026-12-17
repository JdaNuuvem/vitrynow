"use client";

import { useEffect, useState } from "react";
import { operationRequest } from "@/features/operacao/storeOperations";

export type OrderTable = { id: string; label: string; active: boolean; waiter?: { id: string; name: string } | null };

/** Mesas para lançar pedido. Quem não usa Mesas (403) ou a loja sem mesas recebe lista vazia: a tela segue só com balcão e entrega. */
export function useOrderTables(enabled: boolean): { tables: OrderTable[]; loading: boolean; error: string } {
  const [state, setState] = useState<{ tables: OrderTable[]; loading: boolean; error: string }>({ tables: [], loading: enabled, error: "" });
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    operationRequest<{ tables?: OrderTable[]; settings?: { tableEnabled?: boolean } }>("/api/tables")
      .then((result) => {
        if (!active) return;
        if (!result.ok) return setState({ tables: [], loading: false, error: result.error });
        const on = result.data.settings?.tableEnabled !== false;
        setState({ tables: on ? (result.data.tables ?? []).filter((table) => table.active) : [], loading: false, error: "" });
      })
      .catch(() => { if (active) setState({ tables: [], loading: false, error: "Não foi possível carregar as mesas." }); });
    return () => { active = false; };
  }, [enabled]);
  return state;
}
