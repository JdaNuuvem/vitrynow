"use client";

import { useEffect, useState } from "react";
import { usePanelServices } from "@/core/services/PanelServices";
import { isDeviceOffline } from "@/shared/net/deviceOnline";

/** Queda curta (deploy, troca de Wi-Fi) volta em segundos: o aviso de servidor fora só aparece depois disso, para não piscar. */
export const CONNECTION_GRACE_MS = 5_000;

/** `device` = aparelho sem internet (avisa na hora); `server` = o tempo real caiu e está tentando voltar. */
export type ConnectionState = "online" | "server" | "device";

/** P14: estado da conexão do painel, a partir do gateway de tempo real e do `navigator.onLine`. */
export function useConnection(graceMs = CONNECTION_GRACE_MS): ConnectionState {
  const { realtime } = usePanelServices();
  const [linked, setLinked] = useState(true);
  const [deviceOff, setDeviceOff] = useState(false);

  useEffect(() => {
    const syncDevice = () => setDeviceOff(isDeviceOffline());
    syncDevice();
    window.addEventListener("online", syncDevice);
    window.addEventListener("offline", syncDevice);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = realtime.watchConnection?.((online) => {
      clearTimeout(timer);
      if (online) setLinked(true);
      else timer = setTimeout(() => setLinked(false), graceMs);
    });
    return () => {
      clearTimeout(timer);
      stop?.();
      window.removeEventListener("online", syncDevice);
      window.removeEventListener("offline", syncDevice);
    };
  }, [realtime, graceMs]);

  if (deviceOff) return "device";
  return linked ? "online" : "server";
}
