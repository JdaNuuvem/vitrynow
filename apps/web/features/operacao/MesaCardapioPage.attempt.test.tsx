// P3: o pedido pelo QR da mesa manda a chave da tentativa (Idempotency-Key). Depois de uma queda de rede, recarregar a página e enviar o MESMO
// carrinho reusa a chave (a API devolve o pedido já gravado, sem duplicar); carrinho diferente ou pedido já confirmado ganham chave nova.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Menu } from "@/core/domain/storefront";
import { MesaCardapioPage } from "./MesaCardapioPage";

const request = vi.hoisted(() => vi.fn());
vi.mock("./storeOperations", () => ({ operationRequest: request }));

const path = "/stores/ramenku/tables/teste";
const menu: Menu = {
  store: { name: "Ramenku", slug: "ramenku", logoUrl: null, coverImageUrl: null, primaryColor: null, address: null,
    whatsapp: null, openingHours: null, minOrderCents: null, deliveryEnabled: true, pickupEnabled: false,
    acceptingOrders: true, deliveryFeeCents: 0 },
  categories: [{ id: "ramen", name: "Ramen", icon: null, products: ["Shoyu", "Missô"].map((name) => ({
    id: name, name, description: null, imageUrl: "/pratos/" + name + ".webp", priceCents: 4000, featured: true, additionals: [],
  })) }],
};
const network = { ok: false, status: 503, error: "Não foi possível conectar ao servidor. Verifique sua internet e tente de novo." };
const created = { ok: true, data: { code: "0001" } };

function serve(answers: unknown[]) {
  request.mockImplementation(async (url: string) => {
    if (url === path + "/menu") return { ok: true, data: { ...menu, table: { label: "07" }, qr: { orderingEnabled: true, needsApproval: true } } };
    if (url === path + "/orders") return answers.shift() ?? created;
    if (url === path + "/my-orders") return { ok: true, data: { orders: [] } };
    return { ok: true, data: { notified: true } };
  });
}

// Abre a página do QR (como quem recarrega), põe o prato no carrinho e envia.
async function pedir(prato: string) {
  cleanup();
  render(<MesaCardapioPage slug="ramenku" token="teste" />);
  fireEvent.click(await screen.findByRole("button", { name: `Adicionar ${prato}` }));
  fireEvent.click(screen.getByRole("button", { name: /Ver carrinho/ }));
  fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
  const enviados = keys().length;
  fireEvent.click(within(screen.getByRole("dialog", { name: "Revisar pedido da mesa" })).getByRole("button", { name: /Enviar pedido/ }));
  await waitFor(() => expect(keys()).toHaveLength(enviados + 1));
}
const keys = () => request.mock.calls.filter(([url]) => url === path + "/orders").map(([, , , headers]) => (headers as Record<string, string>)["idempotency-key"]);

beforeEach(() => {
  request.mockReset();
  localStorage.clear();
  sessionStorage.clear();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); });

it("queda de rede e página recarregada: o mesmo carrinho sai com a MESMA chave", async () => {
  serve([network, created]);
  await pedir("Missô");
  expect(await screen.findByText(/Não foi possível confirmar o envio/)).toBeVisible();
  await pedir("Missô");
  const [primeira, segunda] = keys();
  expect(primeira).toMatch(/^mesa-[0-9a-f]{32}$/);
  expect(segunda).toBe(primeira);
});

it("carrinho diferente depois da queda ganha chave nova (é outro pedido)", async () => {
  serve([network, created]);
  await pedir("Missô");
  await pedir("Shoyu");
  const [primeira, segunda] = keys();
  expect(segunda).not.toBe(primeira);
});

it("pedido confirmado encerra a tentativa: o próximo pedido, mesmo igual, ganha chave nova", async () => {
  serve([created, created]);
  await pedir("Missô");
  expect(await screen.findByText("Pedido 0001 enviado.")).toBeVisible();
  await pedir("Missô");
  const [primeira, segunda] = keys();
  expect(segunda).not.toBe(primeira);
});
