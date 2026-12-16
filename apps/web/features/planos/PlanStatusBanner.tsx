"use client";

import Link from "next/link";
import { Icon } from "@/shared/icons/Icon";
import { describePlanBanner, shouldShowPlanBanner } from "./planBanner";
import { usePlanStatus } from "./usePlanStatus";
import "./planos.css";

export function PlanStatusBanner({ variant, plansHref }: { variant: "desktop" | "mobile"; plansHref: string }) {
  const plan = usePlanStatus();
  if (!shouldShowPlanBanner(plan)) return null;

  const { tone, message } = describePlanBanner(plan);
  return (
    <div className={`plan-banner plan-banner--${tone} plan-banner--${variant}`}>
      <p><Icon name="clock" size={16} />{message}</p>
      <Link href={plansHref}>Ver planos <Icon name="chevronRight" size={14} /></Link>
    </div>
  );
}
