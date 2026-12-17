"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { currentSection, PANEL_ROUTES, panelSections, type PageGroup } from "@/core/navigation/panelNavigation";
import { useStaffFunction } from "@/core/session/staffFunction";
import { Icon } from "@/shared/icons/Icon";

const DOORS: readonly PageGroup[] = ["Início", "Pedidos", "Cardápio"];
const TABS = panelSections(PANEL_ROUTES).filter((section) => DOORS.includes(section.name));

// O garçom não edita o cardápio: para ele, "Cardápio" é o do pedido, com a escolha da mesa.
const WAITER_MENU_HREF = "/dashboard/mesas/garcom?pedido=escolher";

export function Bottombar({ onOpenMenu, onNavigate, menuOpen = false }: { onOpenMenu: () => void; onNavigate: () => void; menuOpen?: boolean }) {
  const pathname = usePathname();
  const waiter = useStaffFunction() === "GARCOM";
  const active = currentSection(pathname, PANEL_ROUTES)?.name;

  return (
    <nav className="shell-bottombar" aria-label="Navegação rápida">
      {TABS.map((section) => (
        <Link key={section.name} href={waiter && section.name === "Cardápio" ? WAITER_MENU_HREF : section.href} className={active === section.name ? "is-active" : undefined} aria-current={active === section.name ? "page" : undefined} onClick={onNavigate}>
          <Icon name={section.icon} size={22} />
          {section.name}
        </Link>
      ))}
      <button type="button" onClick={onOpenMenu} aria-expanded={menuOpen} aria-controls="shell-sidebar" aria-haspopup="dialog">
        <Icon name="grid" size={21} />
        Menu completo
      </button>
    </nav>
  );
}
