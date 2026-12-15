import { PARTNER_STORE_SITUATIONS, type PartnerPortalView } from "@meucardapio/shared-types";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PartnerPortal } from "./PartnerPortal";
import { STORE_SITUATION } from "./portalModel";

const mocks = vi.hoisted(() => ({ portal: vi.fn(), phone: vi.fn(), logout: vi.fn(), replace: vi.fn() }));
vi.mock("./portalApi", () => ({ portalApi: mocks }));
// Roteador estável, como o do Next (um objeto novo por render refaria a busca em laço).
const router = { replace: (href: string) => mocks.replace(href) };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const view = (over: Partial<PartnerPortalView["partner"]> = {}): PartnerPortalView => ({
  partner: {
    name: "Maria Souza", email: "maria@parceira.test", phone: "11987654321", pixKey: "maria@pix.test", code: "MARIA-7K3P",
    referralUrl: "https://app.vitryfood.com.br/cadastro?parceiro=MARIA-7K3P", since: ago(60), disabled: false, ...over,
  },
  totals: { pendingCents: 31000, paidCents: 5000 },
  stores: [
    { name: "Pizzaria Boa", planName: "Pro", linkedAt: ago(20), situation: "paying" },
    { name: "Café Novo", planName: null, linkedAt: ago(3), situation: "trial" },
    { name: "Lanches Zé", planName: "Básico", linkedAt: ago(40), situation: "overdue" },
  ],
  commissions: [
    { id: "c2", kind: "MONTHLY", status: "pending", storeName: "Pizzaria Boa", baseCents: 20000, rateBps: 500, amountCents: 1000, earnedAt: ago(1), cancelReason: null },
    { id: "c1", kind: "IMPLEMENTATION", status: "paid", storeName: "Pizzaria Boa", baseCents: 100000, rateBps: 3000, amountCents: 30000, earnedAt: ago(10), cancelReason: null },
    { id: "c0", kind: "MONTHLY", status: "canceled", storeName: null, baseCents: 20000, rateBps: 500, amountCents: 1000, earnedAt: ago(12), cancelReason: "Mensalidade devolvida ao cliente" },
  ],
  payouts: [{ id: "po1", amountCents: 5000, method: "PIX", paidAt: ago(5), reference: "E2E-123", commissionCount: 2 }],
});

describe("portal do parceiro", () => {
  beforeEach(() => {
    Object.values(mocks).forEach((fn) => fn.mockReset());
    mocks.portal.mockResolvedValue({ ok: true, data: view() });
  });

  it("cada situação de loja tem um rótulo próprio", () => {
    const labels = PARTNER_STORE_SITUATIONS.map((situation) => STORE_SITUATION[situation].label);
    expect(new Set(labels).size).toBe(PARTNER_STORE_SITUATIONS.length);
  });

  it("mostra totais, link, lojas com situação, extrato e pagamentos; a chave Pix não é editável", async () => {
    render(<PartnerPortal />);
    expect(await screen.findByRole("heading", { name: "Olá, Maria Souza" })).toBeInTheDocument();
    expect(screen.getByText("R$ 310,00")).toBeInTheDocument();
    expect(screen.getByText(view().partner.referralUrl)).toBeInTheDocument();

    const stores = screen.getByRole("region", { name: "Suas lojas" });
    expect(within(stores).getByRole("row", { name: /Pizzaria Boa/ })).toHaveTextContent(/Plano Pro · desde .*Em dia/);
    expect(within(stores).getByRole("row", { name: /Café Novo/ })).toHaveTextContent(/Em teste · desde .*Em teste/);
    expect(within(stores).getByRole("row", { name: /Lanches Zé/ })).toHaveTextContent(/Plano Básico.*Atrasada/);

    const statement = screen.getByRole("region", { name: "Extrato de comissões" });
    expect(within(statement).getAllByRole("row")[1]).toHaveTextContent(/Pizzaria Boa.*Mensalidade · 5% de R\$ 200,00.*A receber.*R\$ 10,00/);
    expect(within(statement).getAllByRole("row")[2]).toHaveTextContent(/Implementação · 30% de R\$ 1\.000,00.*Recebida/);
    expect(within(statement).getAllByRole("row")[3]).toHaveTextContent(/Loja removida.*Cancelada.*Mensalidade devolvida ao cliente/);

    expect(screen.getByRole("region", { name: "Pagamentos recebidos" })).toHaveTextContent(/Pix direto.*2 comissões.*Ref\.: E2E-123.*R\$ 50,00/);
    expect(screen.getByText("maria@pix.test")).toBeInTheDocument();
    expect(screen.queryByLabelText(/Pix/)).not.toBeInTheDocument();
    expect(screen.queryByRole("status", { name: /pausada/ })).not.toBeInTheDocument();
  });

  it("muda só o telefone: valida, salva e mostra o número novo", async () => {
    mocks.phone.mockResolvedValue({ ok: true, data: { phone: "21912345678" } });
    const user = userEvent.setup();
    render(<PartnerPortal />);
    const phone = await screen.findByLabelText("Telefone");
    expect(phone).toHaveValue("(11) 98765-4321");
    expect(screen.getByRole("button", { name: "Salvar telefone" })).toBeDisabled();

    await user.clear(phone);
    await user.type(phone, "2191");
    await user.click(screen.getByRole("button", { name: "Salvar telefone" }));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(mocks.phone).not.toHaveBeenCalled();

    await user.type(phone, "2345678");
    await user.click(screen.getByRole("button", { name: "Salvar telefone" }));
    expect(mocks.phone).toHaveBeenCalledWith("(21) 91234-5678");
    expect(await screen.findByText("Telefone salvo.")).toBeInTheDocument();
    expect(phone).toHaveValue("(21) 91234-5678");
    expect(screen.getByRole("button", { name: "Salvar telefone" })).toBeDisabled();
  });

  it("parceria pausada avisa e não deixa copiar o link", async () => {
    mocks.portal.mockResolvedValue({ ok: true, data: view({ disabled: true }) });
    render(<PartnerPortal />);
    expect(await screen.findByText("Sua parceria está pausada")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copiar link" })).toBeDisabled();
  });

  it("sem sessão volta para a entrada; Sair encerra e volta também", async () => {
    mocks.portal.mockResolvedValueOnce({ ok: false, status: 401, error: "não autenticado" });
    const { unmount } = render(<PartnerPortal />);
    await vi.waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/parceiro/entrar"));
    unmount();

    mocks.replace.mockClear();
    mocks.logout.mockResolvedValue({ ok: true, data: { ok: true } });
    const user = userEvent.setup();
    render(<PartnerPortal />);
    await user.click(await screen.findByRole("button", { name: "Sair" }));
    expect(mocks.logout).toHaveBeenCalled();
    expect(mocks.replace).toHaveBeenCalledWith("/parceiro/entrar");
  });
});
