"use client";

import { useSyncExternalStore } from "react";
import { getServerTheme, isDarkTheme, setThemePreference, subscribeToEffectiveTheme } from "@/shared/design/themePreference";
import { Icon } from "@/shared/icons/Icon";
import "./store-theme-switch.css";

const serverDark = () => isDarkTheme(getServerTheme());

export function StoreThemeSwitch() {
  const dark = useSyncExternalStore(subscribeToEffectiveTheme, isDarkTheme, serverDark);
  return (
    <button className="loja-theme-switch" type="button" role="switch" aria-label="Modo escuro"
      aria-checked={dark} title={dark ? "Ativar modo claro" : "Ativar modo escuro"}
      onClick={() => setThemePreference(isDarkTheme() ? "light" : "dark")}>
      <span className="loja-theme-switch__track" aria-hidden="true">
        <span className="loja-theme-switch__thumb">
          <Icon name="sun" size={15} />
          <Icon name="moon" size={15} />
        </span>
      </span>
    </button>
  );
}
