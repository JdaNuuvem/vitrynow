"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { WaiterBoardView, WaiterCallView } from "@meucardapio/shared-types";
import { clearAlert } from "@/features/salao/useSalao";
import { useServe } from "../servir/useServe";
import { askNotifyPermission, notifyPermission, registerWaiterWorker, type NotifyPermission } from "./notify";
import { callKey, readFilter, saveFilter, visibleBoard, WAITER_POLL_MS, WAITER_PREF_NOTIFY, type WaiterFilter } from "./waiter";

/** Modo garçom: pratos prontos e chamados das mesas, com "Entregue na mesa" e "Atendido". */
export function useGarcom() {
  const router = useRouter();
  const s = useServe<WaiterBoardView>("/api/orders/waiter", WAITER_POLL_MS);
  const { setBusyId, setNotice, reload } = s;
  const [filter, setFilterState] = useState<WaiterFilter>("all");
  useEffect(() => setFilterState(readFilter()), []);
  const setFilter = (value: WaiterFilter) => {
    setFilterState(value);
    saveFilter(value);
  };
  const view = useMemo(() => visibleBoard(s.board, filter), [s.board, filter]);

  // "Atendido": a mesma rota do Salão 3D (qualquer pessoa da equipe com acesso a Mesas).
  const attend = useCallback(
    async (call: WaiterCallView) => {
      setNotice(null);
      setBusyId(callKey(call));
      const result = await clearAlert(call.tableId, call.kind);
      if (!result.ok) {
        setBusyId(null);
        if (result.status === 401) return router.push("/login");
        setNotice(result.error);
        return;
      }
      await reload();
      setBusyId(null);
    },
    [reload, router, setBusyId, setNotice],
  );

  return { ...s, view, filter, setFilter, attend, notify: useNotifySetting() };
}

// Notificação do navegador: precisa da permissão do aparelho E do garçom não ter desligado nesta tela.
function useNotifySetting() {
  const [permission, setPermission] = useState<NotifyPermission>("unsupported");
  const [off, setOff] = useState(false);
  useEffect(() => {
    const current = notifyPermission();
    setPermission(current);
    if (current === "granted") void registerWaiterWorker(); // já autorizado antes: deixa o service worker pronto
    try {
      setOff(window.localStorage.getItem(WAITER_PREF_NOTIFY) === "off");
    } catch {
      /* armazenamento bloqueado: segue ligado */
    }
  }, []);
  const remember = (value: boolean) => {
    setOff(!value);
    try {
      window.localStorage.setItem(WAITER_PREF_NOTIFY, value ? "on" : "off");
    } catch {
      /* sem armazenamento: vale só nesta aba */
    }
  };
  const toggle = async () => {
    if (permission === "granted") return remember(off);
    const answer = await askNotifyPermission();
    setPermission(answer);
    if (answer === "granted") remember(true);
  };
  return { permission, enabled: permission === "granted" && !off, toggle };
}
