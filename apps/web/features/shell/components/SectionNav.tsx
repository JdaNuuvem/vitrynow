"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { currentSection, routeForPath, type PanelRoute } from "@/core/navigation/panelNavigation";
import { Icon } from "@/shared/icons/Icon";
import "./section-nav.css";

/** Páginas da porta aberta (ex.: Pedidos ▸ Pedidos | Histórico | Pix pendentes | Impressão). Some quando a porta tem uma página só. */
export function SectionNav({ routes }: { routes: readonly PanelRoute[] }) {
  const pathname = usePathname();
  const section = currentSection(pathname, routes);
  if (!section || section.entries.length < 2) return null;
  const here = routeForPath(pathname, routes);
  return (
    <nav className="shell-section-nav" aria-label={`Páginas de ${section.name}`}>
      {section.entries.map((entry) => {
        const active = !!here && entry.members.some((member) => member.id === here.id);
        return (
          <Link key={entry.id} href={entry.href} className="shell-section-nav__item" aria-current={active ? "page" : undefined} title={entry.tooltip}>
            <Icon name={entry.icon} size={17} />
            {entry.label}
          </Link>
        );
      })}
    </nav>
  );
}
