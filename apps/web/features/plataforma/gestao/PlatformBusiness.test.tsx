import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatCents } from "@/shared/format/money";
import { accountsFixture, overviewFixture } from "./businessFixture";
import { PlatformBusiness } from "./PlatformBusiness";

// `request` estável, como o do PlatformShell (useCallback): uma função nova por render refaria a busca em laço.
const mocks = vi.hoisted(() => ({
  overview: vi.fn(),
  accounts: vi.fn(),
  role: "ADMIN" as "ADMIN" | "SUPPORT",
  request: (action: () => Promise<unknown>) => action(),
  plans: vi.fn(),
}));
vi.mock("./businessApi", () => ({ businessApi: { overview: mocks.overview, accounts: mocks.accounts } }));
vi.mock("../cobranca/billingApi", () => ({ billingApi: { plans: mocks.plans } }));
vi.mock("../PlatformShell", () => ({
  usePlatform: () => ({ session: { email: "dono@vitry.test", role: mocks.role }, request: mocks.request }),
}));

describe("tela Gestão da plataforma", () => {
  beforeEach(() => {
    mocks.overview.mockReset();
    mocks.accounts.mockReset();
    mocks.role = "ADMIN";
    mocks.overview.mockResolvedValue({ ok: true, data: overviewFixture() });
    mocks.accounts.mockResolvedValue({ ok: true, data: accountsFixture() });
  });

  it("mostra o MRR em destaque, os cartões com comparação ao mês anterior e quem está devendo", async () => {
    render(<PlatformBusiness />);
    const hero = await screen.findByRole("region", { name: "Receita recorrente mensal" });
    expect(within(hero).getByText(formatCents(43000))).toBeInTheDocument();
    expect(within(hero).getByText(/2 pagantes em dia/)).toBeInTheDocument();
    const resumo = screen.getByRole("list", { name: "Resumo da gestão" });
    expect(within(resumo).getByText("Recebido em dez/26 (até hoje)")).toBeInTheDocument();
    expect(within(resumo).getByText("↓ 54% vs nov/26")).toBeInTheDocument();
    expect(within(resumo).getByText(formatCents(54833))).toBeInTheDocument(); // previsão
    expect(within(resumo).getByText(formatCents(36000))).toBeInTheDocument(); // devendo
    expect(within(resumo).getByText("conversão em 90 dias: 75% (6 de 8)")).toBeInTheDocument();
    expect(mocks.overview).toHaveBeenCalledWith(7);
    expect(mocks.accounts).toHaveBeenCalledWith({ group: "overdue", dueDays: 7, q: "", page: 1 });
  });

  it("lista os clientes devendo com situação, vencimento, link da loja e WhatsApp de cobrança", async () => {
    render(<PlatformBusiness />);
    const tabela = await screen.findByRole("region", { name: "Clientes: Devendo" });
    const gama = within(tabela).getByRole("link", { name: "Pizzaria Gama" });
    expect(gama).toHaveAttribute("href", "/plataforma/lojas/loja-g");
    expect(within(tabela).getByText("venceu há 3 dias")).toBeInTheDocument();
    expect(within(tabela).getByText("Suspensa por falta de pagamento")).toBeInTheDocument();
    expect(within(tabela).getByRole("link", { name: "WhatsApp de Pizzaria Gama" }).getAttribute("href")).toMatch(/^https:\/\/wa\.me\/5511987654321\?text=/);
    expect(within(tabela).getByText("sem WhatsApp")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Devendo 3" })).toHaveAttribute("aria-selected", "true");
  });

  it("trocar de aba, buscar e mudar a janela de “perto de vencer” buscam de novo", async () => {
    const user = userEvent.setup();
    render(<PlatformBusiness />);
    await user.click(await screen.findByRole("tab", { name: "Perto de vencer 2" }));
    expect(mocks.accounts).toHaveBeenLastCalledWith({ group: "due_soon", dueDays: 7, q: "", page: 1 });
    await user.type(await screen.findByLabelText("Buscar cliente"), "gama");
    await user.click(screen.getByRole("button", { name: "Buscar" }));
    expect(mocks.accounts).toHaveBeenLastCalledWith({ group: "due_soon", dueDays: 7, q: "gama", page: 1 });
    await user.selectOptions(screen.getByLabelText("“Perto de vencer” é até"), "15");
    expect(mocks.overview).toHaveBeenLastCalledWith(15);
    expect(mocks.accounts).toHaveBeenLastCalledWith({ group: "due_soon", dueDays: 15, q: "gama", page: 1 });
  });

  it("gráfico mensal: setas mostram o mês com detalhes; a tabela traz os 12 meses", async () => {
    const user = userEvent.setup();
    render(<PlatformBusiness />);
    const grafico = await screen.findByRole("group", { name: /Recebido por mês\. Maior mês: novembro de 2026/ });
    fireEvent.keyDown(grafico, { key: "ArrowLeft" });
    const dica = within(grafico).getByRole("status");
    expect(dica).toHaveTextContent("dezembro de 2026 (até hoje)");
    expect(dica).toHaveTextContent(`${formatCents(25000)} em 1 cobrança`);
    fireEvent.keyDown(grafico, { key: "ArrowLeft" });
    expect(within(grafico).getByRole("status")).toHaveTextContent(`${formatCents(18000)} reembolsado`);
    await user.click(screen.getByRole("button", { name: "Ver tabela" }));
    const tabela = screen.getByRole("region", { name: "Recebido por mês, em tabela" });
    expect(within(tabela).getAllByRole("row")).toHaveLength(13);
    expect(within(tabela).getByText("dezembro de 2026 (até hoje)")).toBeInTheDocument();
  });

  it("previsão escreve as suposições; sem histórico, diz o que supõe", async () => {
    mocks.overview.mockResolvedValue({ ok: true, data: overviewFixture({
      rates: { trialConversion: null, trialsEnded90: 0, trialsConverted90: 0, renewal: null, renewed90: 0, lost90: 0, lost30: 0 },
    }) });
    render(<PlatformBusiness />);
    const previsao = await screen.findByRole("region", { name: "Como a previsão é calculada" });
    expect(within(previsao).getByText(/2 assinaturas vencem/)).toBeInTheDocument();
    expect(within(previsao).getByText("Ainda não há histórico de renovação: a conta supõe que todos renovam.")).toBeInTheDocument();
    expect(within(previsao).getByText("Nenhum teste terminou nos últimos 90 dias: a conta supõe que nenhum teste vira pagante.")).toBeInTheDocument();
  });

  it("cada cliente tem “Registrar pagamento”, que abre o registro já com a loja e o plano dela", async () => {
    mocks.plans.mockResolvedValue({ ok: true, data: { plans: [{ code: "BASICO", name: "Básico", priceCents: 18000, active: true }] } });
    const user = userEvent.setup();
    render(<PlatformBusiness />);
    await user.click(await screen.findByRole("button", { name: "Registrar pagamento de Pizzaria Gama" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Registrar pagamento" })).toBeInTheDocument();
    expect(within(dialog).getByText("Pizzaria Gama")).toBeInTheDocument();
    await waitFor(() => expect(within(dialog).getByLabelText("Plano")).toHaveValue("BASICO"));
    await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("SUPPORT não vê a gestão (só ADMIN) e nada é buscado", () => {
    mocks.role = "SUPPORT";
    render(<PlatformBusiness />);
    expect(screen.getByText("Só administradores da plataforma veem a gestão (receita e clientes).")).toBeInTheDocument();
    expect(mocks.overview).not.toHaveBeenCalled();
    expect(mocks.accounts).not.toHaveBeenCalled();
  });
});
