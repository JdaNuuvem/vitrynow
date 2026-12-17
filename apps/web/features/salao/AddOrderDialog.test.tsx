import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { SalaoTable } from "./types";
import { AddOrderDialog } from "./SalaoExtras";

// BUG-024: o Adicionar pedido do Salão não oferecia os adicionais do produto.
const request = vi.hoisted(() => vi.fn(async () => ({ ok: true, data: { orderId: "o1", code: "0001" } })));
const menu = {
  categories: [{ name: "Lanches", products: [
    { id: "x", name: "X-Burger", priceCents: 2000, additionals: [{ id: "bacon", name: "Bacon", priceCents: 500 }, { id: "ovo", name: "Ovo", priceCents: 300 }], optionGroups: [] },
    { id: "agua", name: "Água", priceCents: 400, additionals: [], optionGroups: [] },
  ] }],
};
vi.mock("@/features/operacao/storeOperations", () => ({ operationRequest: request }));
vi.mock("@/features/shell/StoreProvider", () => { const store = { slug: "loja" }; return { useStore: () => store }; });
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn(async () => ({ ok: true, json: async () => menu })) }));

it("escolhe o adicional, soma no preço e manda para a cozinha; produto sem adicional entra direto", async () => {
  const onDone = vi.fn();
  render(<AddOrderDialog table={{ id: "t1", label: "Mesa 1" } as unknown as SalaoTable} onClose={() => {}} onDone={onDone} />);
  expect(screen.getByRole("heading", { name: "Adicionar pedido · Mesa 1" })).toBeVisible();
  fireEvent.click(await screen.findByRole("button", { name: "Adicionar X-Burger" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /Bacon/ }));
  fireEvent.click(screen.getByRole("button", { name: /^Adicionar · R\$\s25,00$/ }));
  expect(screen.getByText(/Bacon/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Adicionar Água" }));
  fireEvent.click(screen.getByRole("button", { name: "Enviar para a cozinha" }));
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(request).toHaveBeenCalledWith("/api/orders", "POST", { type: "MESA", tableId: "t1", items: [
    { productId: "x", quantity: 1, additionalIds: ["bacon"] }, { productId: "agua", quantity: 1 },
  ] }, expect.anything());
});
