"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { PanelRole } from "@/core/gateways/AuthGateway";
import { panelRouteBlock } from "@/core/navigation/panelNavigation";
import { usePanelServices } from "@/core/services/PanelServices";
import { Icon } from "@/shared/icons/Icon";
import { realtimeNotice, type RealtimeNotice } from "./realtimeNotice";
// Mesmo aviso flutuante do "Desfazer" dos pedidos (UndoToast): nenhum visual novo.
import "@/features/pedidos/pedidos-acoes.css";

// A16: mostra no painel inteiro os avisos do tempo real que ninguém exibia. Um por vez (o mais novo), até a pessoa fechar ou abrir.
// Só aparece se a pessoa pode abrir a página onde se resolve (mesma regra do menu, A8).
export function RealtimeNotices({ role, areas }: { role: PanelRole | null; areas: string[] | null }) {
  const { realtime } = usePanelServices();
  const router = useRouter();
  const pathname = usePathname();
  const [notice, setNotice] = useState<RealtimeNotice | null>(null);

  useEffect(() => realtime.subscribe((event) => {
    const next = realtimeNotice(event);
    if (next) setNotice(next);
  }), [realtime]);

  if (!notice || panelRouteBlock(notice.href, role, areas) !== null || pathname === notice.href) return null;
  return (
    <div className="pedidos-toast" role="status">
      <span>{notice.text}.</span>
      <button type="button" onClick={() => { setNotice(null); router.push(notice.href); }}>{notice.action}</button>
      <button type="button" className="pedidos-toast__close" aria-label="Fechar aviso" onClick={() => setNotice(null)}>
        <Icon name="close" size={18} />
      </button>
    </div>
  );
}
