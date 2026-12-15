"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo } from "react";
import { currentSection, isRouteActive, panelSections } from "@/core/navigation/panelNavigation";
import { useHelp } from "@/features/ajuda/HelpWidget";
import { useSearch } from "@/features/busca/SearchProvider";
import { ThemeSwitch } from "@/shared/design/ThemeControls";
import { Icon } from "@/shared/icons/Icon";
import { VitryBrand } from "@/shared/ui/VitryBrand";
import { useStore } from "../StoreProvider";
import { StoreAvatar } from "./StoreHeader";
import { ShortcutPicker, useTopbarShortcuts } from "./TopbarShortcuts";


export function Topbar({ onOpenMenu, menuOpen }: { onOpenMenu: () => void; menuOpen: boolean }) {
  const pathname = usePathname();
  const store = useStore();
  const { openSearch, routes } = useSearch();
  // As 6 portas (Início, Pedidos, Cardápio, Mesas, Dinheiro, Minha loja); cada uma abre na primeira página dela.
  const sections = useMemo(() => panelSections(routes), [routes]);
  const doorIds = useMemo(() => sections.map((section) => section.entries[0].id), [sections]);
  const current = currentSection(pathname, routes);
  const shortcuts = useTopbarShortcuts(routes, doorIds);
  const { openHelp, closeHelp, opened, unreadCount } = useHelp();

  return (
    <header className="shell-topbar">
      <div className="shell-topbar__inner">
        <Link className="shell-brand" href="/dashboard" aria-label="Vitry, início do painel">
          <VitryBrand inverse />
        </Link>
        <nav className="shell-tabs" aria-label="Seções principais">
          {sections.map((section) => (
            <Link key={section.name} href={section.href} aria-current={current?.name === section.name ? "page" : undefined}
              title={section.entries.map((entry) => entry.label).join(", ")}>
              <Icon name={section.icon} size={21} />
              {section.name}
            </Link>
          ))}
          {shortcuts.extras.map((route) => (
            <Link key={route.id} href={route.href}
              aria-current={isRouteActive(route, pathname) ? "page" : undefined}
              aria-label={route.shortLabel ? route.label : undefined} title={route.shortLabel ? route.label : undefined}>
              <Icon name={route.icon} size={21} />
              {route.shortLabel ?? route.label}
            </Link>
          ))}
          <ShortcutPicker {...shortcuts} />
        </nav>
        {store && <Link className="shell-store-shortcut" href="/dashboard/conta" aria-label={`Minha loja, ${store.name}`} title={store.name}>
          <StoreAvatar store={store} />
          <span className="shell-store-shortcut__name">{store.name}</span>
        </Link>}
        <div className="shell-tools">
          <ThemeSwitch />
          <button type="button" className="shell-tool shell-tool--search" onClick={openSearch} aria-label="Buscar no painel" title="Buscar (Ctrl K)">
            <Icon name="search" size={20} />
            <span className="shell-search-hint" aria-hidden="true">Buscar no painel <kbd>Ctrl K</kbd></span>
          </button>
          <button type="button" className="shell-tool shell-tool--help" aria-haspopup="dialog" onClick={() => opened ? closeHelp() : openHelp("avisos")}
            aria-expanded={opened} aria-controls={opened ? "shell-help" : undefined}
            aria-label={unreadCount ? `Avisos e ajuda, ${unreadCount} por ler` : "Avisos e ajuda"} title="Avisos e ajuda">
            <Icon name="bell" size={20} />
            {unreadCount > 0 && <span className="help-widget__badge" aria-hidden="true">{unreadCount > 99 ? "99+" : unreadCount}</span>}
          </button>
        </div>
        <button type="button" className="shell-pages-trigger" onClick={onOpenMenu} aria-expanded={menuOpen} aria-controls="shell-sidebar" aria-haspopup="dialog">
          <Icon name="grid" size={17} />
          Todas as páginas
        </button>
      </div>
    </header>
  );
}
