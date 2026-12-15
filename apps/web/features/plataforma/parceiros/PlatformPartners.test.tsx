import type { PlatformPartnerCommission, PlatformPartnerDetail as Detail, PlatformStorePartner } from "@meucardapio/shared-types";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { todayInput } from "../cobranca/billingModel";
import { PlatformPartnerDetail, PlatformPartners } from "./PlatformPartners";
import { StorePartnerPanel } from "./StorePartnerPanel";

// `request` estável, como o do PlatformShell (useCallback): uma função nova por render refaria a busca em laço.
const mocks = vi.hoisted(() => ({
  role: "ADMIN" as "ADMIN" | "SUPPORT",
  request: (action: () => Promise<unknown>) => action(),
  api: {
    list: vi.fn(), detail: vi.fn(), storePartner: vi.fn(), challenge: vi.fn(), verify: vi.fn(), create: vi.fn(), update: vi.fn(),
    setStatus: vi.fn(), payout: vi.fn(), linkStore: vi.fn(), implementation: vi.fn(), portalAccess: vi.fn(), portalRevoke: vi.fn(),
  },
}));
vi.mock("./partnersApi", () => ({ partnersApi: mocks.api }));
vi.mock("../PlatformShell", () => ({
  usePlatform: () => ({ session: { email: "ana@vitry.test", role: mocks.role }, request: mocks.request }),
}));

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const summary = (over: object) => ({ id: "p1", name: "Maria Souza", email: "maria@parceira.com", code: "MARIA-7K3P", disabled: false, createdAt: ago(30), storeCount: 2, pendingCents: 31000, paidCents: 5000, ...over });
const commission = (over: Partial<PlatformPartnerCommission>): PlatformPartnerCommission => ({
  id: "c", kind: "MONTHLY", status: "pending", storeId: "s1", storeName: "Pizzaria Boa", baseCents: 20000, rateBps: 500, amountCents: 1000,
  earnedAt: ago(1), payoutId: null, cancelReason: null, ...over,
});
const detail: Detail = {
  partner: {
    id: "p1", name: "Maria Souza", email: "maria@parceira.com", phone: "11987654321", pixKey: "maria@pix.com", note: null, code: "MARIA-7K3P",
    disabledAt: null, createdAt: ago(30), referralUrl: "https://app.vitryfood.com.br/cadastro?parceiro=MARIA-7K3P",
  },
  stores: [{ id: "s1", name: "Pizzaria Boa", slug: "pizzaria-boa", linkedAt: ago(20), source: "SIGNUP", planName: "Pro", subscriptionStatus: "ACTIVE" }],
  commissions: [
    commission({ id: "c2" }),
    commission({ id: "c1", kind: "IMPLEMENTATION", baseCents: 100000, rateBps: 3000, amountCents: 30000, earnedAt: ago(10) }),
    commission({ id: "c0", status: "canceled", cancelReason: "Mensalidade devolvida ao cliente", earnedAt: ago(12) }),
  ],
  payouts: [],
  totals: { pendingCents: 31000, paidCents: 0 },
  portal: { status: "none", linkExpiresAt: null, lastLoginAt: null },
};

async function confirmWithCode(user: ReturnType<typeof userEvent.setup>, button: string) {
  await user.click(screen.getByRole("button", { name: "Enviar código de segurança" }));
  await user.type(await screen.findByLabelText(/Código enviado para/), "123456");
  await user.type(screen.getByLabelText("Sua senha"), "senha-da-ana-123");
  await user.click(screen.getByRole("button", { name: button }));
}

describe("telas de parceiros da plataforma", () => {
  beforeEach(() => {
    Object.values(mocks.api).forEach((fn) => fn.mockReset());
    mocks.role = "ADMIN";
    mocks.api.list.mockResolvedValue({ ok: true, data: { partners: [summary({}), summary({ id: "p2", name: "Ana", code: "ANA-CENTRO", disabled: true, storeCount: 0, pendingCents: 0, paidCents: 0 })] } });
    mocks.api.detail.mockResolvedValue({ ok: true, data: detail });
    mocks.api.challenge.mockResolvedValue({ ok: true, data: { challengeId: "qa-challenge", maskedEmail: "an***@vitry.test" } });
    mocks.api.verify.mockResolvedValue({ ok: true });
  });

  it("só ADMIN vê parceiros", () => {
    mocks.role = "SUPPORT";
    render(<PlatformPartners />);
    expect(screen.getByText("Só administradores da plataforma veem parceiros e comissões.")).toBeInTheDocument();
    expect(mocks.api.list).not.toHaveBeenCalled();
  });

  it("lista com código, lojas, a pagar, já pago e situação", async () => {
    render(<PlatformPartners />);
    const table = await screen.findByRole("region", { name: "Parceiros" });
    const [first, second] = within(table).getAllByRole("row").slice(1);
    expect(first).toHaveTextContent(/Maria Souza.*maria@parceira\.com.*MARIA-7K3P.*2.*R\$ 310,00.*R\$ 50,00.*Ativo/);
    expect(second).toHaveTextContent("Desativado");
    expect(within(first).getByRole("link", { name: "Abrir Maria Souza" })).toHaveAttribute("href", "/plataforma/parceiros/p1");
  });

  it("cadastra: valida, normaliza o código, confirma com código e senha e avisa o código do link", async () => {
    const user = userEvent.setup();
    mocks.api.create.mockResolvedValue({ ok: true, data: { partner: summary({ id: "p9", name: "Ana Centro", code: "ANA-CENTRO" }) } });
    render(<PlatformPartners />);
    await screen.findByRole("region", { name: "Parceiros" });
    await user.click(screen.getByRole("button", { name: "Novo parceiro" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText("Nome"), "Ana Centro");
    await user.type(within(dialog).getByLabelText("E-mail"), "Ana@Centro.com");
    await user.type(within(dialog).getByLabelText("Telefone opcional"), "11987654321");
    await user.type(within(dialog).getByLabelText("Código do link opcional"), "ana centro");
    await user.click(within(dialog).getByRole("button", { name: "Revisar" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("O código tem de 3 a 24 letras");
    await user.clear(within(dialog).getByLabelText("Código do link opcional"));
    await user.type(within(dialog).getByLabelText("Código do link opcional"), "ana-centro");
    await user.click(within(dialog).getByRole("button", { name: "Revisar" }));
    expect(within(dialog).getByText("ANA-CENTRO")).toBeInTheDocument();
    await confirmWithCode(user, "Cadastrar parceiro");
    expect(mocks.api.challenge).toHaveBeenCalledWith("platform_partner");
    expect(mocks.api.create).toHaveBeenCalledWith(
      { name: "Ana Centro", email: "ana@centro.com", phone: "(11) 98765-4321", code: "ANA-CENTRO" }, "senha-da-ana-123", "qa-challenge");
    expect(await screen.findByRole("status")).toHaveTextContent("Parceiro cadastrado. Código do link: ANA-CENTRO.");
    expect(mocks.api.list).toHaveBeenCalledTimes(2);
  });

  it("ficha: link de indicação, lojas, extrato; pagamento até uma data e o total que mudou no servidor volta para confirmar", async () => {
    const user = userEvent.setup();
    mocks.api.payout
      .mockResolvedValueOnce({ ok: false, status: 409, code: "PARTNER_PAYOUT_CHANGED", error: "As comissões em aberto mudaram desde a revisão. Confira o valor novo e confirme de novo.", details: { currentCents: 29500 } })
      .mockResolvedValueOnce({ ok: true, data: { payout: { id: "po1", amountCents: 29500, method: "PIX", paidAt: ago(0), reference: null, note: null, recordedBy: "ana@vitry.test", commissionCount: 2 } } });
    render(<PlatformPartnerDetail id="p1" />);
    expect(await screen.findByText(detail.partner.referralUrl)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Lojas do parceiro" })).toHaveTextContent(/Pizzaria Boa.*Pro.*Link de indicação/);
    const statement = screen.getByRole("region", { name: "Extrato de comissões" });
    expect(within(statement).getAllByRole("row")).toHaveLength(4);
    expect(statement).toHaveTextContent(/Implementação30% de R\$ 1\.000,00/);
    expect(statement).toHaveTextContent("Mensalidade devolvida ao cliente");

    await user.click(screen.getByRole("button", { name: "Registrar pagamento ao parceiro" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(/A pagarR\$ 310,002 comissões/);
    fireEvent.change(within(dialog).getByLabelText("Comissões ganhas até"), { target: { value: todayInput(new Date(Date.now() - 5 * DAY)) } });
    expect(dialog).toHaveTextContent(/A pagarR\$ 300,001 comissão/);
    await user.click(within(dialog).getByRole("button", { name: "Revisar pagamento" }));
    await confirmWithCode(user, "Confirmar pagamento");
    expect(await within(dialog).findByText(/Valor de agora: R\$ 295,00/)).toBeInTheDocument();
    const first = mocks.api.payout.mock.calls[0];
    expect(first[1]).toMatchObject({ expectedCents: 30000, method: "PIX" });

    await confirmWithCode(user, "Confirmar pagamento");
    const second = mocks.api.payout.mock.calls[1];
    expect(second[1]).toMatchObject({ expectedCents: 29500, until: first[1].until });
    expect(second[2]).not.toBe(first[2]); // chave nova: o conteúdo mudou
    expect(await screen.findByRole("status")).toHaveTextContent("Pagamento de R$ 295,00 registrado para Maria Souza.");
    await waitFor(() => expect(mocks.api.detail).toHaveBeenCalledTimes(2));
  });

  it("portal: sem acesso, manda o convite com senha e código e avisa até quando o link vale", async () => {
    const user = userEvent.setup();
    const expiresAt = new Date(Date.now() + DAY).toISOString();
    mocks.api.portalAccess.mockResolvedValue({ ok: true, data: { purpose: "invite", expiresAt, emailSent: true } });
    render(<PlatformPartnerDetail id="p1" />);
    const portal = await screen.findByRole("region", { name: "Portal do parceiro" });
    expect(portal).toHaveTextContent("Sem acesso");
    expect(within(portal).queryByRole("button", { name: "Tirar acesso" })).not.toBeInTheDocument();
    await user.click(within(portal).getByRole("button", { name: "Mandar convite" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("maria@parceira.com");
    await user.click(within(dialog).getByRole("button", { name: "Enviar código de segurança" }));
    await user.type(await within(dialog).findByLabelText(/Código enviado para/), "123456");
    await user.type(within(dialog).getByLabelText("Sua senha"), "senha-da-ana-123");
    await user.click(within(dialog).getByRole("button", { name: "Mandar convite" }));
    expect(mocks.api.portalAccess).toHaveBeenCalledWith("p1", "senha-da-ana-123", "qa-challenge");
    expect(await screen.findByRole("status")).toHaveTextContent("Convite enviado para maria@parceira.com. O link vale até");
  });

  it("portal: com acesso, oferece link de senha nova e tira o acesso com motivo", async () => {
    const user = userEvent.setup();
    mocks.api.detail.mockResolvedValue({ ok: true, data: { ...detail, portal: { status: "active", linkExpiresAt: null, lastLoginAt: ago(1) } } });
    mocks.api.portalRevoke.mockResolvedValue({ ok: true, data: { ok: true } });
    render(<PlatformPartnerDetail id="p1" />);
    const portal = await screen.findByRole("region", { name: "Portal do parceiro" });
    expect(portal).toHaveTextContent(/Com acesso.*Última entrada em/);
    expect(within(portal).getByRole("button", { name: "Mandar link de senha nova" })).toBeInTheDocument();
    await user.click(within(portal).getByRole("button", { name: "Tirar acesso" }));
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Continuar" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("pelo menos cinco caracteres");
    await user.type(within(dialog).getByLabelText("Motivo"), "parceria encerrada");
    await user.click(within(dialog).getByRole("button", { name: "Continuar" }));
    await user.click(within(dialog).getByRole("button", { name: "Enviar código de segurança" }));
    await user.type(await within(dialog).findByLabelText(/Código enviado para/), "123456");
    await user.type(within(dialog).getByLabelText("Sua senha"), "senha-da-ana-123");
    await user.click(within(dialog).getByRole("button", { name: "Tirar acesso" }));
    expect(mocks.api.portalRevoke).toHaveBeenCalledWith("p1", "parceria encerrada", "senha-da-ana-123", "qa-challenge");
    expect(await screen.findByRole("status")).toHaveTextContent("Maria Souza não tem mais acesso ao portal.");
  });

  it("painel da loja: implementação mostra a comissão prevista e usa o código de cobrança; trocar parceiro só oferece os ativos", async () => {
    const user = userEvent.setup();
    const panel: PlatformStorePartner = {
      partner: { id: "p1", name: "Maria Souza", code: "MARIA-7K3P", disabled: false }, linkedAt: ago(20), source: "SIGNUP", implementationPayments: [], commissions: [],
    };
    mocks.api.storePartner.mockResolvedValue({ ok: true, data: panel });
    mocks.api.list.mockResolvedValue({ ok: true, data: { partners: [summary({}), summary({ id: "p2", name: "Bia", code: "BIA-SUL" }), summary({ id: "p3", name: "Caio", code: "CAIO-1", disabled: true })] } });
    mocks.api.implementation.mockResolvedValue({ ok: true, data: { payment: { id: "i1", amountCents: 150000, method: "PIX", paidAt: ago(0), reference: null, note: "implantação", recordedBy: null, commissionCents: 45000 } } });
    const changed = vi.fn();
    render(<StorePartnerPanel storeId="s1" storeName="Pizzaria Boa" onChanged={changed} />);
    expect(await screen.findByRole("link", { name: "Maria Souza" })).toHaveAttribute("href", "/plataforma/parceiros/p1");

    await user.click(screen.getByRole("button", { name: "Trocar parceiro" }));
    let dialog = screen.getByRole("dialog");
    const options = await within(dialog).findAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(["Escolha", "Bia · BIA-SUL", "Sem parceiro (tirar o vínculo com Maria Souza)"]);
    await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));

    await user.click(screen.getByRole("button", { name: "Registrar implementação" }));
    dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Maria Souza ganha 30% dela.");
    await user.type(within(dialog).getByLabelText(/Valor recebido/), "150000");
    await user.type(within(dialog).getByLabelText("Observação"), "implantação combinada");
    await user.click(within(dialog).getByRole("button", { name: "Revisar" }));
    expect(dialog).toHaveTextContent(/ComissãoR\$ 450,00 para Maria Souza/);
    await confirmWithCode(user, "Confirmar implementação");
    expect(mocks.api.challenge).toHaveBeenCalledWith("platform_billing");
    expect(mocks.api.implementation).toHaveBeenCalledWith("s1", expect.objectContaining({ amountCents: 150000, method: "PIX", note: "implantação combinada" }), expect.any(String), "senha-da-ana-123", "qa-challenge");
    await waitFor(() => expect(changed).toHaveBeenCalledWith("Implementação de R$ 1.500,00 registrada."));
  });
});
