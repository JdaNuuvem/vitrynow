import type { PlatformAuditPage } from "@meucardapio/shared-types";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { platformDate } from "../PlatformUi";
import { PlatformAudit } from "./PlatformAudit";

// `request` estável, como o do PlatformShell (useCallback): uma função nova por render refaria a busca em laço.
const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  replace: vi.fn(),
  query: "",
  role: "ADMIN" as "ADMIN" | "SUPPORT",
  request: (action: () => Promise<unknown>) => action(),
}));
vi.mock("./auditApi", () => ({ auditApi: { list: mocks.list } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: mocks.replace }), useSearchParams: () => new URLSearchParams(mocks.query) }));
vi.mock("../PlatformShell", () => ({
  usePlatform: () => ({ session: { email: "ana@vitry.test", role: mocks.role }, request: mocks.request }),
}));

function page(overrides: Partial<PlatformAuditPage> = {}): PlatformAuditPage {
  return {
    total: 3,
    page: 1,
    pageSize: 50,
    filteredStore: null,
    planNames: { PRO: "Pro" },
    staff: [
      { id: "adm-ana", email: "ana@vitry.test", role: "ADMIN", disabled: false },
      { id: "adm-bia", email: "bia@vitry.test", role: "SUPPORT", disabled: true },
    ],
    entries: [
      {
        id: "a1", createdAt: "2026-12-12T15:00:00.000Z", action: "subscription.manual_payment", kind: "change", reason: "Pix na conta da empresa",
        metadata: { planCode: "PRO", periods: 1, amountCents: 9900, method: "PIX" },
        admin: { id: "adm-ana", email: "ana@vitry.test", role: "ADMIN" }, storeId: "loja-1", store: { id: "loja-1", name: "Pizzaria Alfa", slug: "alfa" },
      },
      {
        id: "a2", createdAt: "2026-12-11T15:00:00.000Z", action: "store.suspend", kind: "change", reason: "três meses sem pagar", metadata: {},
        admin: { id: "adm-bia", email: "bia@vitry.test", role: "SUPPORT" }, storeId: "loja-velha", store: null,
      },
      {
        id: "a3", createdAt: "2026-12-10T15:00:00.000Z", action: "notice.publish", kind: "change", reason: null, metadata: { noticeId: "n1" },
        admin: { id: "adm-ana", email: "ana@vitry.test", role: "ADMIN" }, storeId: null, store: null,
      },
    ],
    ...overrides,
  };
}

describe("tela Auditoria da plataforma", () => {
  beforeEach(() => {
    mocks.list.mockReset();
    mocks.replace.mockReset();
    mocks.query = "";
    mocks.role = "ADMIN";
    mocks.list.mockResolvedValue({ ok: true, data: page() });
  });

  it("abre em 'Alterações' e mostra quando, quem, o que fez, a loja e os detalhes com o motivo", async () => {
    render(<PlatformAudit />);
    const tabela = await screen.findByRole("region", { name: "Registros da equipe" });
    expect(mocks.list).toHaveBeenCalledWith({ kind: "change", page: 1 });
    expect(screen.getByRole("tab", { name: "Alterações" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("status")).toHaveTextContent("3 registros");

    const [, pagamento, suspensao, aviso] = within(tabela).getAllByRole("row");
    expect(within(pagamento).getByRole("rowheader")).toHaveTextContent(platformDate("2026-12-12T15:00:00.000Z"));
    expect(pagamento).toHaveTextContent("ana@vitry.test");
    expect(pagamento).toHaveTextContent("Administrador");
    expect(pagamento).toHaveTextContent("registrou pagamento da assinatura");
    expect(within(pagamento).getByRole("link", { name: "Pizzaria Alfa" })).toHaveAttribute("href", "/plataforma/lojas/loja-1");
    expect(pagamento).toHaveTextContent(/Pro, 1 mês, R\$\s99,00 por Pix direto/);
    expect(pagamento).toHaveTextContent("Observação: Pix na conta da empresa");

    expect(suspensao).toHaveTextContent("Suporte");
    expect(suspensao).toHaveTextContent("loja removida");
    expect(suspensao).toHaveTextContent("Motivo: três meses sem pagar");
    expect(aviso).toHaveTextContent("publicou um aviso");
  });

  it("SUPPORT não vê a auditoria e a tela nem chama a API", () => {
    mocks.role = "SUPPORT";
    render(<PlatformAudit />);
    expect(screen.getByText("Só administradores da plataforma veem a auditoria da equipe.")).toBeInTheDocument();
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it("trocar de aba vai para a URL do tipo e zera a ação escolhida", async () => {
    mocks.query = "acao=store.suspend&pessoa=adm-ana";
    const user = userEvent.setup();
    render(<PlatformAudit />);
    await screen.findByRole("region", { name: "Registros da equipe" });
    await user.click(screen.getByRole("tab", { name: "Entradas" }));
    expect(mocks.replace).toHaveBeenCalledWith("/plataforma/auditoria?tipo=access&pessoa=adm-ana", { scroll: false });
  });

  it("filtros: pessoa (com quem foi desativado), ação desta aba e período; data invertida não busca", async () => {
    const user = userEvent.setup();
    render(<PlatformAudit />);
    await screen.findByRole("region", { name: "Registros da equipe" });
    const pessoa = screen.getByRole("combobox", { name: "Pessoa" });
    expect(within(pessoa).getByRole("option", { name: "bia@vitry.test (desativado)" })).toBeInTheDocument();
    const acao = screen.getByRole("combobox", { name: "Ação" });
    expect(within(acao).queryByRole("option", { name: "Abriu a ficha da loja" })).toBeNull(); // consulta não está na aba Alterações
    await user.selectOptions(pessoa, "adm-bia");
    await user.selectOptions(acao, "store.suspend");
    await user.type(screen.getByLabelText("De"), "2026-12-10");
    await user.type(screen.getByLabelText("Até"), "2026-12-01");
    await user.click(screen.getByRole("button", { name: "Filtrar" }));
    expect(screen.getByRole("alert")).toHaveTextContent("A data inicial vem depois da final.");
    expect(mocks.replace).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText("Até"));
    await user.click(screen.getByRole("button", { name: "Filtrar" }));
    expect(mocks.replace).toHaveBeenCalledWith("/plataforma/auditoria?acao=store.suspend&pessoa=adm-bia&de=2026-12-10", { scroll: false });
  });

  it("link da ficha da loja: abre só aquela loja, em 'Tudo', e dá para voltar a todas", async () => {
    mocks.query = "tipo=all&loja=loja-1";
    mocks.list.mockResolvedValue({ ok: true, data: page({ filteredStore: { id: "loja-1", name: "Pizzaria Alfa", slug: "alfa" } }) });
    const user = userEvent.setup();
    render(<PlatformAudit />);
    await screen.findByRole("region", { name: "Registros da equipe" });
    expect(mocks.list).toHaveBeenCalledWith({ kind: "all", storeId: "loja-1", page: 1 });
    expect(screen.getByText(/Só a loja/)).toHaveTextContent("Só a loja Pizzaria Alfa");
    await user.click(screen.getByRole("button", { name: "Ver todas as lojas" }));
    expect(mocks.replace).toHaveBeenCalledWith("/plataforma/auditoria?tipo=all", { scroll: false });
  });

  it("sem registros: diz se é por causa dos filtros", async () => {
    mocks.query = "pessoa=adm-bia";
    mocks.list.mockResolvedValue({ ok: true, data: page({ entries: [], total: 0 }) });
    render(<PlatformAudit />);
    expect(await screen.findByText("Nenhum registro com estes filtros.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Limpar filtros" })).toBeInTheDocument();
  });
});
