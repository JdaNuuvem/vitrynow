import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

const services = vi.hoisted(() => ({ catalog: {} as Record<string, unknown>, stock: {} as Record<string, unknown> }));
vi.mock("@/core/services/PanelServices", () => ({ usePanelServices: () => services }));
vi.mock("@/core/session/useCurrentRole", () => ({ useCurrentRole: () => "OWNER" }));
vi.mock("./hooks/useEstoque", () => ({
  useEstoque: () => ({ data: { ingredients: [], stockValueCents: 0 }, error: null, reload: vi.fn(), run: vi.fn(), gateway: services.stock }),
}));
vi.mock("./tabs/OverviewTab", () => ({ OverviewTab: () => null }));
vi.mock("@/features/onboarding/SetupHints", () => ({ SetupHints: () => null }));
vi.mock("@/features/onboarding/HowTo", () => ({ HowTo: () => null }));
vi.mock("./components/RecipeEditor", () => ({ RecipeEditor: ({ onClose }: { onClose: () => void }) => <button onClick={onClose}>Fechar receita</button> }));

import { EstoquePage } from "./EstoquePage";

it("BUG-053: ao fechar a receita, a lista troca 'Sem receita' pelo custo sem sair da aba", async () => {
  const margin = { id: "prato", hasRecipe: false, costCents: 0, costPercent: null, marginCents: 0 };
  services.catalog.listCategories = async () => ({ ok: true, data: { categories: [{ id: "c", name: "Pratos", products: [{ id: "prato", name: "Prato QA", priceCents: 2500, additionals: [] }] }] } });
  services.catalog.listOptionGroups = async () => ({ ok: true, data: { groups: [] } });
  services.stock.menuMargins = async () => ({ ok: true, data: { products: [{ ...margin }] } });
  const user = userEvent.setup();
  render(<EstoquePage />);
  await user.click(screen.getByRole("tab", { name: /Receitas/ }));
  const row = async () => within((await screen.findByText("Prato QA")).closest("tr")!);
  expect((await row()).getByText("Sem receita")).toBeInTheDocument();

  await user.click((await row()).getByRole("button", { name: "Editar receita" }));
  Object.assign(margin, { hasRecipe: true, costCents: 600, costPercent: 24, marginCents: 1900 });
  await user.click(screen.getByRole("button", { name: "Fechar receita" }));
  await waitFor(async () => expect((await row()).queryByText("Sem receita")).not.toBeInTheDocument());
  expect((await row()).getByText("24%")).toBeInTheDocument();
});
