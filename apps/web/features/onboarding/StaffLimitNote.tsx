"use client";

import { staffLimitFor } from "@meucardapio/shared-types";
import type { PanelRole } from "@/core/gateways/AuthGateway";
import "./onboarding.css";

// ONB-EQUIPE: o funcionário vê, ANTES de preencher, o que nesta tela é só com o dono (texto em STAFF_LIMITS).
// O dono não vê nada. Um só no painel (montado no shell), então nenhuma tela precisa mudar.
export function StaffLimitNote({ pathname, role }: { pathname: string | null; role: PanelRole | null }) {
  const text = role === "STAFF" ? staffLimitFor(pathname) : undefined;
  if (!text) return null;
  return (
    <p className="setup-hint setup-hint--info staff-limit" role="note">
      <span className="setup-hint__tag">Funcionário</span> {text}
    </p>
  );
}
