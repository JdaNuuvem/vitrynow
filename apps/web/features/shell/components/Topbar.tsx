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

const PRIMARY_ROUTES = ["inicio", "pedidos", "mesas", "catalogo", "caixa", "historico"]
  .flatMap((id) => PANEL_ROUTES.filter((route) => route.id === id));

export function Topbar({ onOpenMenu, menuOpen }: { onOpenMenu: () => void; menuOpen: boolean }) {
  const pathname = usePathname();
  const store = useStore();
  const { openSearch } = useSearch();
  const { openHelp } = useHelp();

  return (
    <header className="shell-topbar">
      <div className="shell-topbar__inner">
        <Link className="shell-brand" href="/dashboard" aria-label="Vitry, início do painel">
          <VitryBrand inverse />
        </Link>
        <button type="button" className="shell-pages-trigger" onClick={onOpenMenu} aria-expanded={menuOpen} aria-controls="shell-sidebar" aria-haspopup="dialog">
          <Icon name="grid" size={17} />
          Todas as páginas
        </button>
        <nav className="shell-tabs" aria-label="Seções principais">
          {PRIMARY_ROUTES.map((route) => (
            <Link key={route.id} href={route.href}
              aria-current={isRouteActive(route, pathname) ? "page" : undefined}>
              <Icon name={route.icon} size={18} />
              {route.label}
            </Link>
          ))}
        </nav>
        <div className="shell-tools">
          <button type="button" className="shell-tool shell-tool--search" onClick={openSearch} aria-label="Buscar no painel" title="Buscar (Ctrl K)">
            <Icon name="search" size={20} />
          </button>
          <button type="button" className="shell-tool" onClick={() => openHelp("avisos")} aria-label="Abrir avisos" title="Avisos">
            <Icon name="bell" size={20} />
          </button>
          {store && <Link className="shell-store-shortcut" href="/dashboard/conta" aria-label={`Minha loja, ${store.name}`} title={store.name}>
            <StoreAvatar store={store} />
            <span>{store.name}</span>
          </Link>}
        </div>
      </div>
    </header>
  );
}
