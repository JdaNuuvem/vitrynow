import type { PlatformTeamMember } from "@meucardapio/shared-types";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PlatformTeam } from "./PlatformTeam";

// `request` estável, como o do PlatformShell (useCallback): uma função nova por render refaria a busca em laço.
const mocks = vi.hoisted(() => ({
  role: "ADMIN" as "ADMIN" | "SUPPORT",
  request: (action: () => Promise<unknown>) => action(),
  api: {
    list: vi.fn(), challenge: vi.fn(), verify: vi.fn(), invite: vi.fn(), changeRole: vi.fn(), disable: vi.fn(), enable: vi.fn(),
    resetApp: vi.fn(), passwordLink: vi.fn(), setPassword: vi.fn(),
  },
}));
vi.mock("./teamApi", () => ({ teamApi: mocks.api }));
vi.mock("../PlatformShell", () => ({
  usePlatform: () => ({ session: { email: "ana@vitry.test", role: mocks.role }, request: mocks.request }),
}));

const member = (overrides: Partial<PlatformTeamMember>): PlatformTeamMember => ({
  id: "m", email: "x@vitry.test", role: "SUPPORT", status: "active", createdAt: "2026-12-01T12:00:00.000Z",
  lastLoginAt: "2026-12-14T12:00:00.000Z", pendingLink: null, you: false, ...overrides,
});
const members = [
  member({ id: "ana", email: "ana@vitry.test", role: "ADMIN", you: true }),
  member({ id: "bia", email: "bia@vitry.test" }),
  member({ id: "caio", email: "caio@vitry.test", status: "invited", lastLoginAt: null, pendingLink: { purpose: "invite", expiresAt: "2026-12-15T12:00:00.000Z" } }),
  member({ id: "dani", email: "dani@vitry.test", status: "disabled" }),
];

async function confirmWithCode(user: ReturnType<typeof userEvent.setup>, password = "senha-da-ana-123") {
  await user.click(screen.getByRole("button", { name: "Enviar código de segurança" }));
  await user.type(await screen.findByLabelText(/Código enviado para/), "123456");
  await user.type(screen.getByLabelText("Sua senha"), password);
  await user.click(screen.getByRole("button", { name: "Confirmar" }));
}

describe("tela Equipe da plataforma", () => {
  beforeEach(() => {
    Object.values(mocks.api).forEach((fn) => fn.mockReset());
    mocks.role = "ADMIN";
    mocks.api.list.mockResolvedValue({ ok: true, data: { members } });
    mocks.api.challenge.mockResolvedValue({ ok: true, data: { challengeId: "qa-team", maskedEmail: "an***@vitry.test" } });
    mocks.api.verify.mockResolvedValue({ ok: true });
  });

  it("só ADMIN vê a equipe", () => {
    mocks.role = "SUPPORT";
    render(<PlatformTeam />);
    expect(screen.getByText("Só administradores da plataforma mexem na equipe.")).toBeInTheDocument();
    expect(mocks.api.list).not.toHaveBeenCalled();
  });

  it("lista pessoa, papel, situação e última entrada; a própria conta não tem 'Gerenciar'", async () => {
    render(<PlatformTeam />);
    const table = await screen.findByRole("region", { name: "Equipe da plataforma" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(4);
    expect(within(rows[0]).getByRole("rowheader")).toHaveTextContent("ana@vitry.testvocê");
    expect(within(rows[0]).queryByRole("button")).toBeNull();
    expect(within(rows[0]).getByText("peça a outro administrador")).toBeInTheDocument();
    expect(within(rows[2]).getByText("Convite enviado")).toBeInTheDocument();
    expect(within(rows[2]).getByText(/O link vale até/)).toBeInTheDocument();
    expect(within(rows[2]).getByText("nunca entrou")).toBeInTheDocument();
    expect(within(rows[3]).getByText("Sem acesso")).toBeInTheDocument();
    expect(within(rows[1]).getByRole("button", { name: "Gerenciar bia@vitry.test" })).toBeInTheDocument();
  });

  it("convida: e-mail e papel, código e senha; mostra o aviso e recarrega a lista", async () => {
    const user = userEvent.setup();
    mocks.api.invite.mockResolvedValue({ ok: true, data: { member: members[2], emailSent: true } });
    render(<PlatformTeam />);
    await screen.findByRole("region", { name: "Equipe da plataforma" });
    await user.click(screen.getByRole("button", { name: "Convidar pessoa" }));
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Continuar" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Informe um e-mail válido.");
    await user.type(within(dialog).getByLabelText("E-mail"), " Novo@Vitry.Test ");
    await user.click(within(dialog).getByRole("radio", { name: /Administrador/ }));
    await user.click(within(dialog).getByRole("button", { name: "Continuar" }));
    expect(within(dialog).getByText("Convite como Administrador")).toBeInTheDocument();

    await confirmWithCode(user);
    expect(mocks.api.verify).toHaveBeenCalledWith("qa-team", "123456");
    expect(mocks.api.invite).toHaveBeenCalledWith("novo@vitry.test", "ADMIN", "senha-da-ana-123", "qa-team");
    expect(await screen.findByRole("status")).toHaveTextContent("Convite enviado para novo@vitry.test. Vale por 24 horas.");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mocks.api.list).toHaveBeenCalledTimes(2);
  });

  it("tirar o acesso pede motivo; senha errada mantém o código; código gasto pede outro", async () => {
    const user = userEvent.setup();
    mocks.api.disable
      .mockResolvedValueOnce({ ok: false, status: 403, error: "Senha incorreta.", code: "REAUTH_FAILED" })
      .mockResolvedValueOnce({ ok: false, status: 409, error: "Esta pessoa já está sem acesso.", code: "TEAM_ALREADY_DISABLED" })
      .mockResolvedValueOnce({ ok: true, data: { ok: true } });
    render(<PlatformTeam />);
    await user.click(await screen.findByRole("button", { name: "Gerenciar bia@vitry.test" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getAllByRole("button").map((button) => button.textContent))
      .toEqual(["Trocar o papel", "Mandar link de senha nova", "Zerar o app autenticador", "Tirar o acesso", "Fechar"]);
    await user.click(within(dialog).getByRole("button", { name: "Tirar o acesso" }));
    await user.type(within(dialog).getByLabelText("Motivo"), "sai");
    await user.click(within(dialog).getByRole("button", { name: "Continuar" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("pelo menos cinco caracteres");
    await user.type(within(dialog).getByLabelText("Motivo"), "u da empresa");
    await user.click(within(dialog).getByRole("button", { name: "Continuar" }));

    await confirmWithCode(user, "errada");
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Senha incorreta.");
    expect(within(dialog).queryByLabelText(/Código enviado para/)).toBeNull(); // código já conferido: só a senha de novo
    await user.type(within(dialog).getByLabelText("Sua senha"), "senha-da-ana-123");
    await user.click(within(dialog).getByRole("button", { name: "Confirmar" }));
    expect(mocks.api.verify).toHaveBeenCalledTimes(1);
    expect(mocks.api.disable).toHaveBeenLastCalledWith("bia", "saiu da empresa", "senha-da-ana-123", "qa-team");
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Esta pessoa já está sem acesso.");
    expect(within(dialog).getByRole("button", { name: "Enviar código de segurança" })).toBeInTheDocument();

    await confirmWithCode(user);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("bia@vitry.test está sem acesso."));
  });

  it("voltar da confirmação mantém o que foi digitado", async () => {
    const user = userEvent.setup();
    render(<PlatformTeam />);
    await user.click(await screen.findByRole("button", { name: "Gerenciar bia@vitry.test" }));
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Trocar o papel" }));
    expect(within(dialog).getByRole("radio", { name: /Suporte \(atual\)/ })).toBeDisabled();
    expect(within(dialog).getByRole("radio", { name: /Administrador/ })).toBeChecked();
    await user.click(within(dialog).getByRole("button", { name: "Continuar" }));
    expect(within(dialog).getByText("Suporte → Administrador")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Voltar" }));
    expect(within(dialog).getByRole("radio", { name: /Administrador/ })).toBeChecked();
    await user.click(within(dialog).getByRole("button", { name: "Voltar" }));
    expect(within(dialog).getByRole("button", { name: "Tirar o acesso" })).toBeInTheDocument();
  });
});
