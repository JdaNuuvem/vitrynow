import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { ThemeControls, ThemeSwitch, ThemeSync } from "./ThemeControls";
import { readThemePreference, setThemePreference } from "./themePreference";

describe("Modo escuro", () => {
  afterEach(() => {
    setThemePreference("light");
    localStorage.removeItem("vitrynow-theme");
  });

  it("sincroniza o controle do cardápio e o do painel e preserva a preferência", async () => {
    const user = userEvent.setup();
    render(<><ThemeSync /><ThemeSwitch /><ThemeControls compact /></>);
    const [quick, menu] = screen.getAllByRole("switch", { name: "Modo escuro" });
    await user.click(quick);
    expect(menu).toBeChecked();
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(readThemePreference()).toBe("dark");
    menu.focus();
    await user.keyboard(" ");
    expect(quick).not.toBeChecked();
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(readThemePreference()).toBe("light");
  });

  it("mantém o modo automático acessível e desativa-o ao escolher o tema", async () => {
    const user = userEvent.setup();
    render(<ThemeControls />);
    const auto = screen.getByRole("button", { name: "Seguir tema do sistema" });
    await user.click(auto);
    expect(auto).toHaveAttribute("aria-pressed", "true");
    expect(readThemePreference()).toBe("system");
    await user.click(screen.getByRole("switch"));
    expect(auto).toHaveAttribute("aria-pressed", "false");
    expect(readThemePreference()).not.toBe("system");
  });
});
