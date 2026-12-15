"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Icon } from "@/shared/icons/Icon";
import { getServerTheme, isDarkTheme, readThemePreference, setThemePreference, subscribeToSystemTheme, subscribeToEffectiveTheme, subscribeToTheme } from "./themePreference";

const serverDark = () => isDarkTheme(getServerTheme());

export function ThemeSwitch() {
  const dark = useSyncExternalStore(subscribeToEffectiveTheme, isDarkTheme, serverDark);
  return (
    <button className="ds-theme-switch" type="button" role="switch" aria-label="Modo escuro"
      aria-checked={dark} title={dark ? "Ativar modo claro" : "Ativar modo escuro"}
      onClick={() => setThemePreference(isDarkTheme() ? "light" : "dark")}>
      <span className="ds-theme-switch__track" aria-hidden="true">
        <span className="ds-theme-switch__thumb" />
        <Icon name="sun" size={16} />
        <Icon name="moon" size={15} />
      </span>
    </button>
  );
}

export function ThemeSync() {
  useEffect(subscribeToSystemTheme, []);
  return null;
}

export function ThemeControls({ compact = false }: { compact?: boolean }) {
  const auto = useSyncExternalStore(subscribeToTheme, readThemePreference, getServerTheme) === "system";
  return (
    <div className="ds-theme-control" role="group" aria-label="Tema de cores">
      <ThemeSwitch />
      <button type="button" className="ds-theme-auto" aria-label="Seguir tema do sistema" aria-pressed={auto}
        title={auto ? "Manter o tema atual" : "Seguir tema do sistema"}
        onClick={() => setThemePreference(auto ? (isDarkTheme() ? "dark" : "light") : "system")}>
        <Icon name="monitor" size={16} />
        {!compact && <span>Auto</span>}
      </button>
    </div>
  );
}
