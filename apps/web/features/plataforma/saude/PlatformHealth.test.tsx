import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PlatformHealth } from "./PlatformHealth";
import { healthFixture } from "./healthFixture";

// `request` estável, como o do PlatformShell (useCallback): uma função nova por render refaria a busca em laço.
const mocks = vi.hoisted(() => ({ get: vi.fn(), role: "ADMIN" as "ADMIN" | "SUPPORT", request: (action: () => Promise<unknown>) => action() }));
vi.mock("./healthApi", () => ({ healthApi: { get: mocks.get } }));
vi.mock("../PlatformShell", () => ({
  usePlatform: () => ({ session: { email: "dono@vitry.test", role: mocks.role }, request: mocks.request }),
}));

describe("tela Saúde do sistema", () => {
  beforeEach(() => {
    mocks.get.mockReset();
    mocks.role = "ADMIN";
  });

  it("mostra a situação geral, os cartões, os alertas com o que fazer e os eventos com o código do log", async () => {
    mocks.get.mockResolvedValue({ ok: true, data: healthFixture() });
    render(<PlatformHealth />);
    expect(await screen.findByText("Há pontos de atenção")).toBeInTheDocument();
    expect(mocks.get).toHaveBeenCalledWith("1h");
    const resumo = screen.getByRole("list", { name: "Resumo" });
    expect(within(resumo).getByText("1.000")).toBeInTheDocument();
    expect(within(resumo).getByText("20")).toBeInTheDocument(); // pedidos criados: 12 + 3 + 5
    const alertas = screen.getByRole("region", { name: "Alertas e recomendações" });
    expect(within(alertas).getByText("2 pedido(s) esperando aceite há mais de 10 min")).toBeInTheDocument();
    expect(within(alertas).getAllByText("O que fazer:")).toHaveLength(2);
    const eventos = screen.getByRole("region", { name: "Eventos recentes" });
    expect(within(eventos).getByText("Abc123xyz")).toBeInTheDocument();
  });

  it("caminho do pedido: clicar num passo abre as rotas dele com o motivo do alerta", async () => {
    mocks.get.mockResolvedValue({ ok: true, data: healthFixture() });
    const user = userEvent.setup();
    render(<PlatformHealth />);
    const passo = await screen.findByRole("button", { name: /Pedido da loja online: Atenção/ });
    await user.click(passo);
    const detalhe = screen.getByRole("region", { name: "Detalhe: Pedido da loja online" });
    expect(within(detalhe).getByText("2 erro(s) 5xx")).toBeInTheDocument();
    expect(within(detalhe).getByText("GET /x/createStorefront")).toBeInTheDocument();
    await user.click(passo);
    expect(screen.queryByRole("region", { name: "Detalhe: Pedido da loja online" })).not.toBeInTheDocument();
  });

  it("abas: Requisição desenha o caminho de toda requisição; Rotas filtra; Servidor mostra processo e trabalhos", async () => {
    mocks.get.mockResolvedValue({ ok: true, data: healthFixture() });
    const user = userEvent.setup();
    render(<PlatformHealth />);
    await user.click(await screen.findByRole("tab", { name: "Requisição" }));
    expect(screen.getByRole("button", { name: /Rota inexistente: Dentro do normal\. 30/ })).toBeInTheDocument();
    expect(screen.getByText("Requisições por minuto")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Rotas" }));
    await user.type(screen.getByLabelText("Filtrar rota"), "stores");
    expect(screen.getByText("1 rota com tráfego na janela")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Servidor" }));
    expect(screen.getByText("payment.expire")).toBeInTheDocument();
    expect(screen.getByText("2 h 0 min")).toBeInTheDocument();
  });

  it("trocar a janela busca de novo; falha na atualização mantém o último retrato", async () => {
    mocks.get.mockResolvedValueOnce({ ok: true, data: healthFixture() });
    mocks.get.mockResolvedValueOnce({ ok: false, status: 503, error: "Servidor ocupado" });
    const user = userEvent.setup();
    render(<PlatformHealth />);
    await screen.findByText("Há pontos de atenção");
    await user.selectOptions(screen.getByLabelText("Janela"), "15m");
    expect(mocks.get).toHaveBeenLastCalledWith("15m");
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível atualizar agora (Servidor ocupado)");
    expect(screen.getByText("Há pontos de atenção")).toBeInTheDocument();
  });

  it("SUPPORT não vê a saúde (só ADMIN)", () => {
    mocks.role = "SUPPORT";
    render(<PlatformHealth />);
    expect(screen.getByText("Só administradores da plataforma veem a saúde do sistema.")).toBeInTheDocument();
    expect(mocks.get).not.toHaveBeenCalled();
  });
});
