import { render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlatformSetPassword } from "./PlatformSetPassword";

const mocks = vi.hoisted(() => ({ setPassword: vi.fn() }));
vi.mock("./teamApi", () => ({ teamApi: { setPassword: mocks.setPassword } }));

const TOKEN = "pl_" + "a".repeat(40);

describe("criar a senha da equipe pelo link", () => {
  beforeEach(() => {
    mocks.setPassword.mockReset();
    window.history.replaceState(null, "", `/plataforma/senha#token=${TOKEN}`);
  });
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("lê o token do fragmento, tira da barra de endereço, confere a senha e manda", async () => {
    const user = userEvent.setup();
    mocks.setPassword.mockResolvedValue({ ok: true, data: { ok: true } });
    render(<StrictMode><PlatformSetPassword /></StrictMode>); // o efeito roda duas vezes: o token lido na primeira não se perde
    const password = await screen.findByLabelText("Senha nova");
    expect(window.location.hash).toBe("");
    expect(window.location.pathname).toBe("/plataforma/senha");

    await user.type(password, "curta");
    await user.type(screen.getByLabelText("Repita a senha"), "curta");
    await user.click(screen.getByRole("button", { name: "Criar senha" }));
    expect(screen.getByRole("alert")).toHaveTextContent("A senha precisa ter pelo menos 12 caracteres.");

    await user.clear(password);
    await user.type(password, "uma frase bem comprida");
    await user.click(screen.getByRole("button", { name: "Criar senha" }));
    expect(screen.getByRole("alert")).toHaveTextContent("As duas senhas não são iguais.");
    expect(mocks.setPassword).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText("Repita a senha"));
    await user.type(screen.getByLabelText("Repita a senha"), "uma frase bem comprida");
    await user.click(screen.getByRole("button", { name: "Criar senha" }));
    expect(mocks.setPassword).toHaveBeenCalledWith(TOKEN, "uma frase bem comprida");
    expect(await screen.findByRole("heading", { name: "Senha criada" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ir para a entrada" })).toHaveAttribute("href", "/plataforma/login");
  });

  it("link que não vale mais some com o formulário e explica", async () => {
    const user = userEvent.setup();
    mocks.setPassword.mockResolvedValue({ ok: false, status: 400, error: "Este link não vale mais. Peça um novo a um administrador da plataforma.", code: "PLATFORM_LINK_INVALID" });
    render(<PlatformSetPassword />);
    await user.type(await screen.findByLabelText("Senha nova"), "uma frase bem comprida");
    await user.type(screen.getByLabelText("Repita a senha"), "uma frase bem comprida");
    await user.click(screen.getByRole("button", { name: "Criar senha" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Este link não vale mais.");
    expect(screen.queryByLabelText("Senha nova")).toBeNull();
  });

  it("sem token: pede o link inteiro", async () => {
    window.history.replaceState(null, "", "/plataforma/senha");
    render(<PlatformSetPassword />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Link incompleto.");
    expect(screen.queryByLabelText("Senha nova")).toBeNull();
  });
});
