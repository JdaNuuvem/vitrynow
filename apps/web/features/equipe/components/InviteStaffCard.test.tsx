import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PASSWORD_HELP_STAFF, PASSWORD_TOO_SHORT_MESSAGE } from "@/shared/auth/passwordPolicy";
import { InviteStaffCard } from "./InviteStaffCard";

function setup(error: string | null = null) {
  const onInvite = vi.fn().mockResolvedValue(true);
  render(<InviteStaffCard error={error} onInvite={onInvite} />);
  return { onInvite };
}
const fill = async (email: string, password: string) => {
  await userEvent.type(screen.getByLabelText("E-mail"), email);
  await userEvent.type(screen.getByLabelText("Senha do funcionário"), password);
};

describe("InviteStaffCard: senha mínima de 10 (SEC-29)", () => {
  it("a ajuda é a PRÓPRIA do convite (quem digita não é quem usa) e não a do usuário comum", () => {
    setup();
    expect(screen.getByText(PASSWORD_HELP_STAFF)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/três palavras|não usa em outro lugar/);
  });

  it("UI-PW-04: 9 caracteres: erro junto do campo, ajuda visível, e NÃO convida", async () => {
    const { onInvite } = setup();
    await fill("ana@loja.com", "123456789");
    await userEvent.click(screen.getByRole("button", { name: "Adicionar funcionário" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(PASSWORD_TOO_SHORT_MESSAGE);
    expect(screen.getByText(PASSWORD_HELP_STAFF)).toBeInTheDocument();
    expect(onInvite).not.toHaveBeenCalled();
  });

  it("10 caracteres convida e limpa o formulário", async () => {
    const { onInvite } = setup();
    await fill("ana@loja.com", "1234567890");
    await userEvent.click(screen.getByRole("button", { name: "Adicionar funcionário" }));
    expect(onInvite).toHaveBeenCalledWith({ email: "ana@loja.com", password: "1234567890", displayName: null, staffFunction: "GARCOM", areas: ["PEDIDOS", "MESAS"] });
    expect((screen.getByLabelText("Senha do funcionário") as HTMLInputElement).value).toBe("");
    // o campo limpo depois do sucesso NÃO vira erro de senha curta
    expect(screen.queryByText(PASSWORD_TOO_SHORT_MESSAGE)).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("recusa do servidor por tamanho: a mesma frase no campo, sem texto técnico, sem duplicar no cartão", () => {
    setup("password: String must contain at least 10 character(s)");
    expect(screen.getByRole("alert")).toHaveTextContent(PASSWORD_TOO_SHORT_MESSAGE);
    expect(document.body.textContent).not.toMatch(/String must contain/);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });

  it("outro erro do servidor (e-mail já cadastrado) continua como veio", () => {
    setup("E-mail já cadastrado.");
    expect(screen.getByText("E-mail já cadastrado.")).toBeInTheDocument();
    expect(screen.queryByText(PASSWORD_TOO_SHORT_MESSAGE)).not.toBeInTheDocument();
  });
});

describe("InviteStaffCard: nome e acesso no cadastro (EQUIPE-FUNCOES)", () => {
  it("a função marca as áreas; dá para ajustar área por área; sem área não cadastra", async () => {
    const { onInvite } = setup();
    await userEvent.type(screen.getByLabelText("Nome"), "Ana");
    await fill("ana@loja.com", "1234567890");
    await userEvent.selectOptions(screen.getByLabelText("Função"), "ENTREGADOR");
    expect((screen.getByRole("checkbox", { name: /Entregas/ }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole("checkbox", { name: /Pedidos/ }) as HTMLInputElement).checked).toBe(false);

    await userEvent.click(screen.getByRole("checkbox", { name: /Pedidos/ }));
    expect(screen.getByText("Acesso personalizado para esta pessoa.")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("checkbox", { name: /Pedidos/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: /Entregas/ }));
    expect(screen.getByRole("button", { name: "Adicionar funcionário" })).toBeDisabled();

    await userEvent.click(screen.getByRole("checkbox", { name: /Caixa/ }));
    await userEvent.click(screen.getByRole("button", { name: "Adicionar funcionário" }));
    expect(onInvite).toHaveBeenCalledWith({ email: "ana@loja.com", password: "1234567890", displayName: "Ana", staffFunction: "ENTREGADOR", areas: ["CAIXA"] });
  });
});
