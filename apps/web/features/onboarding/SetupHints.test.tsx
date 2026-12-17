import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SetupHints, SetupHintsProvider } from "./SetupHints";
import { loadSetupCheck, refreshSetupCheck } from "./setupCheck";

vi.mock("./setupCheck", async (importOriginal) => ({
  ...await importOriginal<typeof import("./setupCheck")>(),
  loadSetupCheck: vi.fn(),
}));

describe("Avisos da loja", () => {
  it("reúne os avisos da loja e da página, mantém os bloqueios e expande as demais ações", async () => {
    vi.mocked(loadSetupCheck).mockResolvedValue({
      hiddenProducts: [], visibleProducts: 0,
      issues: [
        { id: "STORE_PROFILE_INCOMPLETE", count: 1 }, { id: "TWO_FACTOR_OFF", count: 1 },
        { id: "NO_CATEGORY", count: 1 }, { id: "PLAN_READ_ONLY", count: 1 },
        { id: "DOMAIN_PENDING", count: 1 },
      ],
    });
    render(<SetupHintsProvider><SetupHints screen="global" /><SetupHints screen="inicio" /></SetupHintsProvider>);
    const toggle = await screen.findByRole("button", { name: "Ver detalhes de 4 avisos" });
    const region = within(screen.getByRole("region", { name: "Avisos da loja" }));
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(region.getAllByRole("listitem")).toHaveLength(2);
    expect(region.getByRole("link", { name: "Criar categoria" })).toHaveAttribute("href", "/dashboard/catalogo");
    expect(region.getByRole("link", { name: "Pagar o plano" })).toHaveAttribute("href", "/dashboard/planos");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(region.getAllByRole("listitem")).toHaveLength(4);
    expect(region.getByRole("link", { name: "Terminar o cadastro" })).toHaveAttribute("href", "/dashboard/comecar");
    expect(region.getByRole("link", { name: "Ver diagnóstico da loja" })).toHaveAttribute("href", "/dashboard/por-que-nao-aparece");
    fireEvent.click(toggle);
    expect(region.getAllByRole("listitem")).toHaveLength(2);
  });

  it("o aviso de categoria some assim que a primeira é criada, sem sair da tela", async () => {
    vi.mocked(loadSetupCheck).mockResolvedValue({ hiddenProducts: [], visibleProducts: 0, issues: [{ id: "NO_CATEGORY", count: 1 }] });
    render(<SetupHints screen="catalogo" />);
    expect(await screen.findByText("Você ainda não criou nenhuma categoria")).toBeInTheDocument();
    vi.mocked(loadSetupCheck).mockResolvedValue({ hiddenProducts: [], visibleProducts: 0, issues: [] });
    act(() => refreshSetupCheck());
    await waitFor(() => expect(screen.queryByText("Você ainda não criou nenhuma categoria")).not.toBeInTheDocument());
  });

  it("restaura o aviso global ao sair de uma página com avisos próprios", async () => {
    vi.mocked(loadSetupCheck).mockResolvedValue({
      hiddenProducts: [], visibleProducts: 1,
      issues: [{ id: "STORE_PROFILE_INCOMPLETE", count: 1 }, { id: "NO_CATEGORY", count: 1 }],
    });
    const { rerender } = render(<SetupHintsProvider><SetupHints screen="global" /><SetupHints screen="inicio" /></SetupHintsProvider>);
    expect(await screen.findByRole("button", { name: /2 avisos/ })).toBeInTheDocument();
    rerender(<SetupHintsProvider><SetupHints screen="global" /></SetupHintsProvider>);
    expect(await screen.findByRole("button", { name: /1 aviso/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Terminar o cadastro" })).toBeInTheDocument();
  });
});
