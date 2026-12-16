"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import type { PanelRole } from "@/core/gateways/AuthGateway";
import { panelRouteBlock, type PanelRoute } from "@/core/navigation/panelNavigation";
import { StateMessage } from "@/shared/design/components";

// EQUIPE-FUNCOES: o funcionário que abre (pelo endereço) uma página fora das áreas dele vê o aviso em vez da tela cheia de
// erros. No Início (faturamento), quem não tem Relatórios vai direto para a primeira página liberada.
export function StaffAreaGuard({ role, areas, routes, children }: { role: PanelRole | null; areas: string[] | null; routes: PanelRoute[]; children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  // A8: mesma regra do menu (só do dono, áreas da equipe), também nas subpáginas.
  const block = panelRouteBlock(pathname, role, areas);
  const blocked = block !== null;
  const landing = routes.find((route) => route.area);

  useEffect(() => {
    if (blocked && pathname === "/dashboard" && landing) router.replace(landing.href);
  }, [blocked, pathname, landing, router]);

  if (!blocked) return <>{children}</>;
  if (pathname === "/dashboard" && landing) return null;
  return (
    <main className="staff-area-guard">
      <StateMessage title="Esta parte do painel não está no seu acesso" tone="warning">
        {block === "OWNER_ONLY" ? "Esta página é só do dono da loja." : "Peça ao dono da loja para liberar a área em Equipe."}
      </StateMessage>
    </main>
  );
}
