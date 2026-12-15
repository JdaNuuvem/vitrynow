"use client";

import { StateMessage } from "@/shared/design/components";
import { FluxosPage } from "@/features/fluxos/FluxosPage";
import { usePlatform } from "@/features/plataforma/PlatformShell";

// Fluxos do sistema e pontos de atenção da auditoria (15/12/2026): só ADMIN da plataforma.
export default function PlatformFlowsRoute() {
  const { session } = usePlatform();
  if (session.role !== "ADMIN") return <StateMessage tone="warning" title="Só administradores da plataforma veem os fluxos do sistema." />;
  return <FluxosPage />;
}
