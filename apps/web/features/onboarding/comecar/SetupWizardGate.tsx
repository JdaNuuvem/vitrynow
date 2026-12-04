"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import type { PanelRole } from "@/core/gateways/AuthGateway";
import { profileApi } from "./profileApi";

export const SETUP_WIZARD_HREF = "/dashboard/comecar";

// Primeira entrada do DONO no painel: abre o assistente "Começar" em tela cheia. Uma conferência por carga do painel;
// depois que o dono passa por ele (terminou ou "fazer depois"), não abre mais sozinho: fica o lembrete do topo.
export function SetupWizardGate({ role }: { role: PanelRole | null }) {
  const pathname = usePathname();
  const router = useRouter();
  const checked = useRef(false);

  useEffect(() => {
    if (role !== "OWNER" || checked.current || pathname?.startsWith(SETUP_WIZARD_HREF)) return;
    checked.current = true;
    let active = true;
    void profileApi.get().then((result) => {
      if (active && result.ok && result.data.wizard.seenAt === null) router.replace(SETUP_WIZARD_HREF);
    });
    return () => { active = false; };
  }, [role, pathname, router]);

  return null;
}
