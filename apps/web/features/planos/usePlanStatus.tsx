"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { PlanStatus } from "@/core/domain/store";
import { usePanelServices } from "@/core/services/PanelServices";

type PlanStatusApi = { status: PlanStatus | null; refresh: () => Promise<void> };

const PlanStatusContext = createContext<PlanStatusApi>({ status: null, refresh: async () => {} });

export function PlanStatusProvider({ children }: { children: ReactNode }) {
  const { plan, subscription } = usePanelServices();
  const [status, setStatus] = useState<PlanStatus | null>(null);

  // A20: junta o detalhe da assinatura (teste × pago, cancelada, só consulta × suspensa). Se a leitura falhar, fica só o resumo.
  const refresh = useCallback(async () => {
    const [result, detail] = await Promise.all([
      plan.getStatus(),
      subscription?.getSubscription().catch(() => null) ?? Promise.resolve(null),
    ]);
    if (!result.ok) return;
    const sub = detail?.ok ? detail.data.subscription : null;
    setStatus(sub ? { ...result.data, subscription: { state: sub.state, currentPeriodEnd: sub.currentPeriodEnd, daysLeft: sub.daysLeft, phase: sub.phase, platformSuspended: sub.platformSuspended } } : result.data);
  }, [plan, subscription]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const api = useMemo(() => ({ status, refresh }), [status, refresh]);
  return <PlanStatusContext.Provider value={api}>{children}</PlanStatusContext.Provider>;
}

export function usePlanStatus(): PlanStatus | null {
  return useContext(PlanStatusContext).status;
}

export function useRefreshPlanStatus(): () => Promise<void> {
  return useContext(PlanStatusContext).refresh;
}
