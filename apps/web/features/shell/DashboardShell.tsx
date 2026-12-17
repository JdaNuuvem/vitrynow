"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { PanelServicesProvider } from "@/core/services/PanelServices";
import { createHttpPanelServices } from "@/core/services/createHttpPanelServices";
import { HelpProvider } from "@/features/ajuda/HelpWidget";
import { SearchProvider } from "@/features/busca/SearchProvider";
import { FeatureUpgradeProvider } from "@/features/planos/FeatureUpgradeContext";
import { SuspendedStoreBanner } from "@/features/planos/SuspendedStoreBanner";
import { PlanStatusProvider } from "@/features/planos/usePlanStatus";
import { SecurityConfirmProvider } from "@/features/seguranca/SecurityConfirmProvider";
import { StaffFunctionProvider } from "@/core/session/staffFunction";
import { useCurrentAccess } from "@/core/session/useCurrentAccess";
import { StaffAreaGuard } from "./StaffAreaGuard";
import { RealtimeNotices } from "./realtimeNotices/RealtimeNotices";
import type { PanelRole } from "@/core/gateways/AuthGateway";
import { availablePanelRoutes, type PanelRoute } from "@/core/navigation/panelNavigation";
import { campaignEnabled } from "@/features/conta/campanha/campaignGateways";
import { privacyApi } from "@/features/privacidade/privacyApi";
import { Bottombar } from "./components/Bottombar";
import { Sidebar } from "./components/Sidebar";
import { Topbar } from "./components/Topbar";
import { StoreProvider } from "./StoreProvider";
import { ErrorFixToast } from "@/features/onboarding/ErrorFixToast";
import { SetupHints, SetupHintsProvider } from "@/features/onboarding/SetupHints";
import { StaffLimitNote } from "@/features/onboarding/StaffLimitNote";
import { SetupWizardGate } from "@/features/onboarding/comecar/SetupWizardGate";
import "@/shared/styles/panel-tokens.css";
import { PageTabs } from "./components/PageTabs";
import { SectionNav } from "./components/SectionNav";
import "./shell.css";

const PLANS_HREF = "/dashboard/planos";

function ShellLayout({ children, routes, role }: { children: ReactNode; routes: readonly PanelRoute[]; role: PanelRole | null }) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuTrigger = useRef<HTMLElement | null>(null);
  const openMenu = () => {
    menuTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setMenuOpen(true);
  };
  const closeMenu = () => setMenuOpen(false);
  const contentRef = useCallback((element: HTMLDivElement | null) => {
    element?.toggleAttribute("inert", menuOpen);
  }, [menuOpen]);
  useEffect(() => setMenuOpen(false), [pathname]);

  return (
    <>
      <Sidebar open={menuOpen} onClose={closeMenu} triggerRef={menuTrigger} routes={routes} />
      <div className="shell-content" ref={contentRef}>
        <Topbar onOpenMenu={openMenu} menuOpen={menuOpen} />
        <SetupHintsProvider>
          <SuspendedStoreBanner pathname={pathname} role={role} plansHref={PLANS_HREF} />
          <div className="shell-global-hints">
            {pathname !== "/dashboard/por-que-nao-aparece" && <SetupHints key={pathname} screen="global" />}
            <StaffLimitNote pathname={pathname} role={role} />
          </div>
          <SectionNav routes={routes} />
          <PageTabs routes={routes} />
          {children}
        </SetupHintsProvider>
        <ErrorFixToast />
        <SetupWizardGate role={role} />
        <Bottombar onOpenMenu={openMenu} onNavigate={closeMenu} menuOpen={menuOpen} />
      </div>
    </>
  );
}

function PanelNavigation({ children }: { children: ReactNode }) {
  const { role, areas, staffFunction } = useCurrentAccess();
  const [privacyAvailable, setPrivacyAvailable] = useState(false);
  useEffect(() => {
    if (role !== "OWNER") return;
    let active = true;
    privacyApi.status().then((result) => { if (active) setPrivacyAvailable(result.ok); });
    return () => { active = false; };
  }, [role]);
  const routes = useMemo(() => availablePanelRoutes(role, privacyAvailable, campaignEnabled, areas), [role, privacyAvailable, areas]);
  return (
    <StaffFunctionProvider value={staffFunction ?? null}>
    <SearchProvider routes={routes}>
      <HelpProvider>
        <SecurityConfirmProvider>
          <ShellLayout routes={routes} role={role}>
            <StaffAreaGuard role={role} areas={areas} routes={routes}>{children}</StaffAreaGuard>
            <RealtimeNotices role={role} areas={areas} />
          </ShellLayout>
        </SecurityConfirmProvider>
      </HelpProvider>
    </SearchProvider>
    </StaffFunctionProvider>
  );
}

export function DashboardShell({ children }: { children: ReactNode }) {
  const services = useMemo(() => createHttpPanelServices(), []);

  return (
    <PanelServicesProvider services={services}>
      <StoreProvider>
        <div className="panel-root panel-root--dashboard">
          <PlanStatusProvider>
            <FeatureUpgradeProvider plansHref={PLANS_HREF}>
              <PanelNavigation>{children}</PanelNavigation>
            </FeatureUpgradeProvider>
          </PlanStatusProvider>
        </div>
      </StoreProvider>
    </PanelServicesProvider>
  );
}
