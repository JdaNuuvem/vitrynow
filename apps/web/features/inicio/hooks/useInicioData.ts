"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { HttpResult } from "@/core/http/HttpClient";
import { usePanelServices } from "@/core/services/PanelServices";
import { catalogMessage } from "@/shared/errors/catalogMessage";
import { monthRange, todayRange, weekRange, type SalesPeriod } from "../services/inicioMetrics";
import { storeDateInput, storeMidnight } from "@/shared/format/storeTime";
import { useStoreTimezone } from "@/features/shell/useStoreTimezone";
import type { PanelRole } from "@/core/gateways/AuthGateway";
import { staffSeesRoute } from "@/core/navigation/panelNavigation";
import type { StaffArea } from "@meucardapio/shared-types/constants";

/** Quem está no painel (useCurrentAccess). `userId` null = ainda carregando. */
export type InicioAccess = { userId: string | null; role: PanelRole | null; areas: readonly string[] | null };

// A9: o Início só chama as rotas das áreas da pessoa. Pix pendentes é de Pedidos; a lista do kanban é de Pedidos ou Mesas.
// Sem a área, o cartão mostra o aviso de acesso (o mesmo de quando a API recusava) sem fazer a chamada.
export const NO_ACCESS_MESSAGE = "Acesso indisponível para esta conta.";

export function inicioOrderAccess(access?: InicioAccess) {
  if (!access) return { ready: true, pix: true, kanban: true }; // sem informação de acesso (testes antigos): como antes
  const ready = access.userId !== null;
  const sees = (area: StaffArea) => staffSeesRoute({ area }, access.role, access.areas);
  return { ready, pix: ready && sees("PEDIDOS"), kanban: ready && (sees("PEDIDOS") || sees("MESAS")) };
}

const REFRESH_INTERVAL_MS = 60_000;

type Snapshot<T> = { data: T | null; error: string | null; updatedAt: Date | null; scope: string };

function useSnapshot<T>(fetchData: () => Promise<HttpResult<T>>, enabled = true, scope = "") {
  const blank = useMemo<Snapshot<T>>(() => ({ data: null, error: null, updatedAt: null, scope }), [scope]);
  const [snapshot, setSnapshot] = useState<Snapshot<T>>(blank);
  const [attempt, setAttempt] = useState(0);
  const retry = () => setAttempt((current) => current + 1);

  useEffect(() => {
    if (!enabled) {
      setSnapshot(blank);
      return;
    }
    let active = true;
    let loading = false;
    const failed = (last: Snapshot<T>) => ({ ...(last.scope === scope ? last : blank), error: "Não foi possível atualizar." });
    async function load() {
      if (loading) return;
      loading = true;
      try {
        const result = await fetchData();
        if (!active) return;
        if (result.ok) {
          setSnapshot({ data: result.data, error: null, updatedAt: new Date(), scope });
        } else if (result.status === 401 || result.status === 403) {
          setSnapshot({ ...blank, error: NO_ACCESS_MESSAGE });
        } else if (result.status === 422 && result.code === "REPORT_TOO_LARGE") {
          setSnapshot({ ...blank, error: catalogMessage(result.code) ?? result.error });
        } else {
          setSnapshot(failed);
        }
      } catch {
        if (active) setSnapshot(failed);
      } finally {
        loading = false;
      }
    }
    void load();
    const refreshWhenVisible = () => { if (!document.hidden) void load(); };
    const timer = window.setInterval(refreshWhenVisible, REFRESH_INTERVAL_MS);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [fetchData, attempt, enabled, scope, blank]);

  return { ...(enabled && snapshot.scope === scope ? snapshot : blank), retry };
}

// Quando a loja vira o dia, o resumo anterior não pode aparecer como se fosse de hoje.
function useStoreDay(timeZone: string) {
  const [, setTick] = useState(0);
  const day = storeDateInput(new Date(), timeZone);
  useEffect(() => {
    const tomorrow = new Date(day + "T00:00:00Z");
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const midnight = storeMidnight(tomorrow.toISOString().slice(0, 10), timeZone);
    const refresh = () => {
      if (storeDateInput(new Date(), timeZone) !== day) setTick((tick) => tick + 1);
    };
    const timer = window.setTimeout(refresh, Math.max(0, midnight.getTime() - Date.now()));
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [day, timeZone]);
  return day;
}

export function useInicioData(period: SalesPeriod = "week", access?: InicioAccess) {
  const allowed = inicioOrderAccess(access);
  const { reports, orders } = usePanelServices();
  const timeZone = useStoreTimezone();
  const day = useStoreDay(timeZone);
  const scope = timeZone + "/" + day;
  const ranges = useMemo(() => {
    const now = storeMidnight(day, timeZone);
    return { today: todayRange(now, timeZone), week: weekRange(now, timeZone), month: monthRange(now, timeZone) };
  }, [day, timeZone]);
  const loadToday = useCallback(() => reports.getSummary(ranges.today), [reports, ranges]);
  const loadMonth = useCallback(() => reports.getSummary(ranges.month), [reports, ranges]);
  const loadWeek = useCallback(() => reports.getSummary(ranges.week), [reports, ranges]);
  const loadOpen = useCallback(() => orders.history({ status: "ABERTO", limit: 4 }), [orders]);
  const loadWaiting = useCallback(() => orders.awaitingPayments(), [orders]);
  const loadOrders = useCallback(() => orders.list(), [orders]);
  const today = useSnapshot(loadToday, period === "today", scope);
  const month = useSnapshot(loadMonth, true, scope);
  const week = useSnapshot(loadWeek, true, scope);
  const legacySummary = [today.data, month.data, week.data].some((data) => data && data.openCount === undefined && !data.ruleChangedAt);

  const open = useSnapshot(loadOpen, allowed.ready);
  const waitingSnapshot = useSnapshot(loadWaiting, allowed.pix);
  const waiting = allowed.ready && !allowed.pix ? { ...waitingSnapshot, error: NO_ACCESS_MESSAGE } : waitingSnapshot;

  return {
    today,
    ranges,
    month,
    week,
    open,
    waiting,
    legacyOrders: useSnapshot(loadOrders, legacySummary && allowed.kanban, scope),
  };
}
