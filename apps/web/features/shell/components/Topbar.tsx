"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { isRouteActive, PANEL_ROUTES } from "@/core/navigation/panelNavigation";
import { useHelp } from "@/features/ajuda/HelpWidget";
import { useSearch } from "@/features/busca/SearchProvider";
import { Icon } from "@/shared/icons/Icon";
import { VitryBrand } from "@/shared/ui/VitryBrand";
import { useStore } from "../StoreProvider";
import { StoreAvatar } from "./StoreHeader";
import { ShortcutPicker, useTopbarShortcuts } from "./TopbarShortcuts";

const PRIMARY_IDS = ["inicio", "pedidos", "mesas", "catalogo", "caixa", "historico", "relatorios", "primeiros-passos"];
const PRIMARY_ROUTES = PRIMARY_IDS.flatMap((id) => PANEL_ROUTES.filter((route) => route.id === id));

export function Topbar({ onOpenMenu, menuOpen }: { onOpenMenu: () => void; menuOpen: boolean }) {
  const pathname = usePathname();
  const store = useStore();
  const { openSearch, routes } = useSearch();
  const shortcuts = useTopbarShortcuts(routes, PRIMARY_IDS);
  const { openHelp, opened, unreadCount } = useHelp();

  return (
    <header className="shell-topbar">
      <div className="shell-topbar__inner">
        <Link className="shell-brand" href="/dashboard" aria-label="Vitry, início do painel">
          <VitryBrand inverse />
        </Link>
        <nav className="shell-tabs" aria-label="Seções principais">
          {[...PRIMARY_ROUTES, ...shortcuts.extras].map((route) => (
            <Link key={route.id} href={route.href} className={route.id === "relatorios" ? "shell-tabs__reports" : undefined}
              aria-current={isRouteActive(route, pathname) ? "page" : undefined}
              aria-label={route.shortLabel ? route.label : undefined} title={route.shortLabel ? route.label : undefined}>
              <Icon name={route.icon} size={18} />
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
          <button type="button" className="shell-tool shell-tool--search" onClick={openSearch} aria-label="Buscar no painel" title="Buscar (Ctrl K)">
            <Icon name="search" size={20} />
            <span className="shell-search-hint" aria-hidden="true">Buscar <kbd>Ctrl K</kbd></span>
          </button>
          <button type="button" className="shell-tool shell-tool--help" onClick={() => openHelp("avisos")}
            aria-expanded={opened} aria-controls={opened ? "shell-help" : undefined}
            aria-label={unreadCount ? `Avisos e ajuda, ${unreadCount} por ler` : "Avisos e ajuda"} title="Avisos e ajuda">
            <Icon name="bell" size={20} />
            {unreadCount > 0 && <span className="help-widget__badge" aria-hidden="true">{unreadCount}</span>}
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
