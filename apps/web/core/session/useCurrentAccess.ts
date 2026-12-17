"use client";

import { useEffect, useState } from "react";
import type { PanelRole } from "@/core/gateways/AuthGateway";
import { usePanelServices } from "@/core/services/PanelServices";

// Papel e ÁREAS de quem está no painel (EQUIPE-FUNCOES), lidos de GET /auth/me. Enquanto carrega: role null e areas null
// (nada é escondido por área; a API recusa sozinha o que não for da pessoa).
type Access = { userId: string | null; role: PanelRole | null; areas: string[] | null; staffFunction?: string | null };

export function useCurrentAccess(): Access {
  const { auth } = usePanelServices();
  const [access, setAccess] = useState<Access>({ userId: null, role: null, areas: null, staffFunction: null });

  useEffect(() => {
    let active = true;
    auth.me().then((result) => {
      if (active && result.ok) setAccess({ userId: result.data.user.userId, role: result.data.user.role, areas: result.data.user.areas ?? null, staffFunction: result.data.user.staffFunction ?? null });
    });
    return () => {
      active = false;
    };
  }, [auth]);

  return access;
}
