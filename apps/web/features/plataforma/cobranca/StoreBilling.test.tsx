import type { PlatformSubscriptionPayment } from "@meucardapio/shared-types";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatCents } from "@/shared/format/money";
import { StoreBilling } from "./StoreBilling";

// `request` estável, como o do PlatformShell (useCallback): uma função nova por render refaria a busca em laço.
const mocks = vi.hoisted(() => ({
  role: "ADMIN" as "ADMIN" | "SUPPORT",
  request: (action: () => Promise<unknown>) => action(),
  api: { plans: vi.fn(), changePlan: vi.fn(), cancel: vi.fn(), resume: vi.fn(), challenge: vi.fn(), verify: vi.fn(), registerPayment: vi.fn(), grantCourtesy: vi.fn() },
}));
vi.mock("./billingApi", () => ({ billingApi: mocks.api }));
vi.mock("../PlatformShell", () => ({
  usePlatform: () => ({ session: { email: "equipe@vitry.test", role: mocks.role }, request: mocks.request }),
}));

const future = new Date(Date.now() + 20 * 86_400_000).toISOString();
const past = new Date(Date.now() - 3 * 86_400_000).toISOString();
const payments: PlatformSubscriptionPayment[] = [
  { id: "p2", planCode: "PRO", planName: "Pro", status: "APROVADO", amountCents: 39800, createdAt: "2026-12-12T20:00:00.000Z", paidAt: "2026-12-10T15:00:00.000Z",
    manual: true, method: "PIX", reference: "E1234", note: "Pix conferido no extrato", periods: 2, recordedBy: "equipe@vitry.test" },
  { id: "p1", planCode: "BASICO", planName: null, status: "APROVADO", amountCents: 9900, createdAt: "2026-11-01T12:00:00.000Z", paidAt: null,
    manual: false, method: null, reference: null, note: null, periods: 1, recordedBy: null },
];
// O painel é o único conteúdo renderizado: todos os botões da tela são dele.
const buttons = () => screen.queryAllByRole("button").map((b) => b.textContent);

function renderBilling(subscription: { status: string; planCode: string | null; currentPeriodEnd: string | null } | null, onChanged = vi.fn()) {
  render(<StoreBilling storeId="loja-1" storeName="Pizzaria Teste" subscription={subscription} payments={payments} onChanged={onChanged} />);
  return onChanged;
}

describe("painel Cobrança da ficha da loja", () => {
  beforeEach(() => {
    mocks.role = "ADMIN";
    Object.values(mocks.api).forEach((fn) => fn.mockReset());
    mocks.api.plans.mockResolvedValue({ ok: true, data: { plans: [
      { code: "BASICO", name: "Básico", priceCents: 9900, active: true },
      { code: "PRO", name: "Pro", priceCents: 19900, active: true },
    ] } });
  });

  it("mostra pagamentos do Mercado Pago e manuais, com quem registrou", () => {
    renderBilling({ status: "ACTIVE", planCode: "PRO", currentPeriodEnd: future });
    const table = screen.getByRole("table", { name: "Pagamentos da assinatura" });
    const [manual, mp] = within(table).getAllByRole("row").slice(1);
    expect(manual).toHaveTextContent("10/12/2026");
    expect(manual).toHaveTextContent("Pro");
    expect(manual).toHaveTextContent("Pix direto (manual)");
    expect(manual).toHaveTextContent("Ref.: E1234");
    expect(manual).toHaveTextContent("Registrado por equipe@vitry.test");
    expect(manual).toHaveTextContent(formatCents(39800));
    expect(mp).toHaveTextContent("01/11/2026");
    expect(mp).toHaveTextContent("Mercado Pago");
    expect(mp).toHaveTextContent("BASICO"); // plano que não existe mais: mostra o código
  });

  it("botões conforme a situação da assinatura", () => {
    const { unmount } = render(<StoreBilling storeId="l" storeName="L" subscription={{ status: "ACTIVE", planCode: "PRO", currentPeriodEnd: future }} payments={[]} onChanged={vi.fn()} />);
    expect(buttons()).toEqual(["Registrar pagamento", "Trocar plano", "Conceder cortesia", "Cancelar assinatura"]);
    unmount();
    const second = render(<StoreBilling storeId="l" storeName="L" subscription={{ status: "CANCELED", planCode: "PRO", currentPeriodEnd: future }} payments={[]} onChanged={vi.fn()} />);
    expect(buttons()).toEqual(["Registrar pagamento", "Trocar plano", "Conceder cortesia", "Desfazer cancelamento"]);
    second.unmount();
    const third = render(<StoreBilling storeId="l" storeName="L" subscription={{ status: "CANCELED", planCode: "PRO", currentPeriodEnd: past }} payments={[]} onChanged={vi.fn()} />);
    expect(buttons()).toEqual(["Registrar pagamento", "Conceder cortesia"]);
    third.unmount();
    render(<StoreBilling storeId="l" storeName="L" subscription={{ status: "TRIAL", planCode: null, currentPeriodEnd: null }} payments={[]} onChanged={vi.fn()} />);
    expect(buttons()).toEqual(["Registrar pagamento", "Conceder cortesia"]);
  });

  it("suporte vê o histórico, mas não as ações", () => {
    mocks.role = "SUPPORT";
    renderBilling({ status: "ACTIVE", planCode: "PRO", currentPeriodEnd: future });
    expect(buttons()).toEqual([]);
    expect(screen.getByText(/só para administradores/)).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Pagamentos da assinatura" })).toBeInTheDocument();
  });

  it("troca o plano para outro à venda, com motivo", async () => {
    mocks.api.changePlan.mockResolvedValue({ ok: true, data: {} });
    const user = userEvent.setup();
    const onChanged = renderBilling({ status: "ACTIVE", planCode: "PRO", currentPeriodEnd: future });
    await user.click(screen.getByRole("button", { name: "Trocar plano" }));
    const dialog = await screen.findByRole("dialog");
    const select = await within(dialog).findByLabelText("Novo plano");
    await waitFor(() => expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual([`Básico — ${formatCents(9900)} por mês`]));
    await user.type(within(dialog).getByLabelText("Motivo"), "Loja pediu o plano mais barato");
    await user.click(within(dialog).getByRole("button", { name: "Trocar plano" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith("Plano trocado."));
    expect(mocks.api.changePlan).toHaveBeenCalledWith("loja-1", "BASICO", "Loja pediu o plano mais barato");
  });

  it("cancelar com conflito (409) mostra o motivo e só deixa atualizar a ficha", async () => {
    mocks.api.cancel.mockResolvedValue({ ok: false, status: 409, code: "SUBSCRIPTION_NOT_ACTIVE", error: "A assinatura não está ativa." });
    const user = userEvent.setup();
    const onChanged = renderBilling({ status: "ACTIVE", planCode: "PRO", currentPeriodEnd: future });
    await user.click(screen.getByRole("button", { name: "Cancelar assinatura" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Motivo"), "Pedido da loja por e-mail");
    await user.click(within(dialog).getByRole("button", { name: "Cancelar assinatura" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("A assinatura não está ativa.");
    expect(within(dialog).queryByRole("button", { name: "Cancelar assinatura" })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Atualizar situação" }));
    expect(onChanged).toHaveBeenCalledWith("");
  });
});
