"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { pageTabsFor, type PanelRoute } from "@/core/navigation/panelNavigation";

/** Abas das páginas irmãs (ex.: Impressoras | Fila de impressão). Só aparece quando a página faz parte de um grupo. */
export function PageTabs({ routes }: { routes: readonly PanelRoute[] }) {
  const pathname = usePathname();
  const found = pageTabsFor(pathname, routes);
  if (!found) return null;
  return (
    <nav className="shell-page-tabs" aria-label={found.group.label}>
      {found.tabs.map((tab) => {
        const active = tab.href === pathname;
        return (
          <Link key={tab.id} href={tab.href} className={`shell-page-tabs__tab${active ? " is-active" : ""}`} aria-current={active ? "page" : undefined}>
            {tab.shortLabel ?? tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
