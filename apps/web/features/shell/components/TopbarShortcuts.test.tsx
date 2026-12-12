import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { PANEL_ROUTES } from "@/core/navigation/panelNavigation";
import { MAX_SHORTCUTS, parseShortcuts, SHORTCUTS_KEY } from "../topbarShortcuts";
import { ShortcutPicker, useTopbarShortcuts } from "./TopbarShortcuts";

const FIXED = ["inicio", "pedidos"];

function Harness() {
  const shortcuts = useTopbarShortcuts(PANEL_ROUTES, FIXED);
  return (
    <>
      <nav aria-label="menu">{shortcuts.extras.map((route) => <a key={route.id} href={route.href}>{route.label}</a>)}</nav>
      <ShortcutPicker {...shortcuts} />
    </>
  );
}

describe("atalhos do menu de cima", () => {
  it("lista guardada: ignora lixo, repetidos, páginas fixas/proibidas e passa do limite", () => {
    const allowed = new Set(["estoque", "cupons", "lucro", "reels", "relatorios", "agendados"]);
    expect(parseShortcuts(null, allowed)).toEqual([]);
    expect(parseShortcuts("não é json", allowed)).toEqual([]);
    expect(parseShortcuts('{"a":1}', allowed)).toEqual([]);
    expect(parseShortcuts('["estoque","estoque",3,"inicio","cupons"]', allowed)).toEqual(["estoque", "cupons"]);
    expect(parseShortcuts(JSON.stringify([...allowed]), allowed)).toHaveLength(MAX_SHORTCUTS);
  });

  it("o botão + adiciona o Estoque no menu e o 'Tirar' remove", async () => {
    render(<Harness />);
    const menu = screen.getByRole("navigation", { name: "menu" });
    await userEvent.click(screen.getByRole("button", { name: "Adicionar atalho no menu" }));
    // páginas que já estão fixas na barra não aparecem para escolher
    expect(screen.queryByRole("button", { name: /^Pedidos$/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Estoque/ }));
    expect(menu).toHaveTextContent("Estoque");
    await userEvent.click(screen.getByRole("button", { name: "Tirar Estoque do menu" }));
    expect(menu).not.toHaveTextContent("Estoque");
  });

  it("com o menu cheio, avisa e não deixa pôr mais", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "Adicionar atalho no menu" }));
    for (const label of [/Estoque/, /^Cupons/, /Reels/, /Histórico/].slice(0, MAX_SHORTCUTS)) {
      await userEvent.click(screen.getAllByRole("button", { name: label })[0]);
    }
    expect(screen.getByText("O menu está cheio. Tire um atalho para pôr outro.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Relatórios/ })).toBeDisabled();
  });

  afterEach(() => window.localStorage.removeItem(SHORTCUTS_KEY));

  it("segue o menu enxuto: páginas irmãs viram um item só, com o nome do grupo", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "Adicionar atalho no menu" }));
    expect(screen.getByRole("button", { name: /^Impressão/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Fila de impressão/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Áreas de entrega/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Entregas/ })).toBeInTheDocument();
  });

  it("atalho antigo de uma página que virou aba passa a valer pelo item do grupo", () => {
    window.localStorage.setItem(SHORTCUTS_KEY, JSON.stringify(["fila", "impressoras", "estoque"]));
    render(<Harness />);
    const menu = screen.getByRole("navigation", { name: "menu" });
    expect(menu).toHaveTextContent("Impressão");
    expect(menu).toHaveTextContent("Estoque");
    expect(screen.getAllByRole("link")).toHaveLength(2);
  });
});
