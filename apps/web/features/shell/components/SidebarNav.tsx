"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo, useState } from "react";
import { isRouteActive, PAGE_GROUPS, panelMenuEntries, type PanelRoute } from "@/core/navigation/panelNavigation";
import { Icon } from "@/shared/icons/Icon";
import { buildSearchIndex, searchEntries } from "@/features/busca/searchIndex";
import { usePlanStatus } from "@/features/planos/usePlanStatus";
import { routeBadge } from "../routeBadges";

export function SidebarNav({ onNavigate, routes }: { onNavigate: () => void; routes: readonly PanelRoute[] }) {
  const pathname = usePathname();
  const [query, setQuery] = useState("");
  const plan = usePlanStatus();
  const index = useMemo(() => buildSearchIndex(routes), [routes]);
  const matches = new Set(searchEntries(index, query).map((entry) => entry.id));
  // Buscando, mostra a página exata; sem busca, um item por grupo de abas.
  const searching = query.trim() !== "";
  const entries = useMemo(() => (searching ? routes.map((route) => ({ ...route, members: [route] })) : panelMenuEntries(routes)), [routes, searching]);

  return (
    <nav aria-label="Páginas do painel" className="shell-nav-stack">
      <label className="shell-page-search">
        <Icon name="search" size={19} />
        <input type="search" aria-label="Buscar página" placeholder="Buscar por página ou tarefa" value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      <div className="shell-page-groups">
        {PAGE_GROUPS.map((title) => {
          const pages = entries.filter((entry) => entry.group === title && entry.members.some((member) => matches.has(member.id)));
          if (!pages.length) return null;
          return (
            <section className="shell-nav-group" key={title}>
              <h3>{title}</h3>
              <ul className="shell-nav">{pages.map((route) => {
                const active = isRouteActive(route, pathname);
                const badge = routeBadge(route.id, plan);
                return (
                  <li key={route.id}>
                    <Link href={route.href} className={`shell-nav__item${active ? " is-active" : ""}`}
                      aria-current={active ? "page" : undefined} title={route.tooltip} onClick={onNavigate}>
                      <Icon name={route.icon} size={20} />
                      <span className="shell-nav__label">{route.label}</span>
                      {badge && <span className="shell-nav__badge">{badge}</span>}
                    </Link>
                  </li>
                );
              })}</ul>
            </section>
          );
        })}
      </div>
      {matches.size === 0 && <p className="shell-menu-empty" role="status">Nenhuma página encontrada. Tente outra palavra.</p>}
    </nav>
  );
}
