"use client";

import Link from "next/link";
import type { PanelRole } from "@/core/gateways/AuthGateway";
import { Icon } from "@/shared/icons/Icon";
import { PLATFORM_SUSPENDED_MESSAGE, STAFF_SUSPENDED_MESSAGE } from "./planBanner";
import { usePlanStatus } from "./usePlanStatus";
import "./planos.css";

// BUG-051: a faixa do plano só existe no Início, que o funcionário sem Relatórios não abre. A suspensão trava o painel
// inteiro, então aparece em todas as telas. No Início quem avisa continua sendo a PlanStatusBanner.
export function SuspendedStoreBanner({ pathname, role, plansHref }: { pathname: string | null; role: PanelRole | null; plansHref: string }) {
  const plan = usePlanStatus();
  if (!role || pathname === "/dashboard" || !plan?.subscription?.platformSuspended) return null;
  const owner = role === "OWNER";
  return (
    <div className="plan-banner plan-banner--error" role="status">
      <p><Icon name="clock" size={16} />{owner ? PLATFORM_SUSPENDED_MESSAGE : STAFF_SUSPENDED_MESSAGE}</p>
      {owner && <Link href={plansHref}>Ver planos <Icon name="chevronRight" size={14} /></Link>}
    </div>
  );
}
