"use client";

import { useCallback, useEffect, useState } from "react";
import type { Notice } from "@/core/domain/notices";
import { usePanelServices } from "@/core/services/PanelServices";

const REFRESH_INTERVAL_MS = 5 * 60_000;

export function useNotices() {
  const { notices: gateway } = usePanelServices();
  const [notices, setNotices] = useState<Notice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await gateway.list();
    setLoading(false);
    if (result.ok) {
      setNotices(result.data.notices);
      setError(null);
    } else {
      setError("Não foi possível atualizar os avisos.");
    }
  }, [gateway]);

  useEffect(() => {
    load();
    const timer = window.setInterval(load, REFRESH_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  const markRead = useCallback(
    async (noticeId: string) => {
      setNotices((current) => current.map((notice) => (notice.id === noticeId ? { ...notice, read: true } : notice)));
      const result = await gateway.markRead(noticeId);
      if (!result.ok) {
        setNotices((current) => current.map((notice) => (notice.id === noticeId ? { ...notice, read: false } : notice)));
        setError("Não foi possível marcar o aviso como lido.");
      }
    },
    [gateway],
  );

  return { notices, unreadCount: notices.filter((notice) => !notice.read).length, markRead, loading, error, reload: load };
}
