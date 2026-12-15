import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PartnerForgot } from "./PartnerForgot";
import { PartnerLogin } from "./PartnerLogin";
import { PartnerSetPassword } from "./PartnerSetPassword";

const mocks = vi.hoisted(() => ({ login: vi.fn(), verify: vi.fn(), setPassword: vi.fn(), forgot: vi.fn(), replace: vi.fn() }));
vi.mock("./portalApi", () => ({ portalApi: mocks }));
// Roteador estável, como o do Next (um objeto novo por render refaria a busca em laço).
const router = { replace: (href: string) => mocks.replace(href) };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const TOKEN = "pp_" + "a".repeat(40);

describe("entrada do parceiro (senha → código do e-mail)", () => {
  beforeEach(() => {
    Object.values(mocks).forEach((fn) => fn.mockReset());
    mocks.login.mockResolvedValue({ ok: true, data: { challengeId: "qa-challenge", maskedEmail: "ma***@parceira.test" } });
  });

  async function untilCode(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText("E-mail"), "maria@parceira.test");
    await user.type(screen.getByLabelText("Senha"), "senha-descartavel");
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    expect(await screen.findByText("Digite o código enviado para ma***@parceira.test.")).toBeInTheDocument();
  }

  it("senha errada mostra frase clara; o código certo abre o portal; a senha some do formulário", async () => {
    mocks.login.mockResolvedValueOnce({ ok: false, status: 401, error: "credenciais inválidas" });
    mocks.verify.mockResolvedValueOnce({ ok: false, status: 400, error: "Código incorreto. Confira e tente de novo.", code: "MFA_INVALID" });
    mocks.verify.mockResolvedValueOnce({ ok: true, data: { ok: true } });
    const user = userEvent.setup();
    render(<PartnerLogin />);
    expect(screen.getByRole("link", { name: "Esqueci a senha" })).toHaveAttribute("href", "/parceiro/esqueci");

    await user.type(screen.getByLabelText("E-mail"), "maria@parceira.test");
    await user.type(screen.getByLabelText("Senha"), "errada-123");
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("E-mail ou senha incorretos. Confira e tente de novo.");
    expect(screen.getByLabelText("Senha")).toHaveValue("");

    await user.clear(screen.getByLabelText("Senha")); // o user-event guarda o valor antigo mesmo depois do form.reset()
    await user.type(screen.getByLabelText("Senha"), "senha-descartavel");
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    expect(await screen.findByText("Digite o código enviado para ma***@parceira.test.")).toBeInTheDocument();
    expect(mocks.login).toHaveBeenLastCalledWith("maria@parceira.test", "senha-descartavel");
    expect(screen.queryByLabelText("Senha")).not.toBeInTheDocument();

    const code = screen.getByLabelText("Código de segurança");
    await user.type(code, "000000");
    await user.click(screen.getByRole("button", { name: "Entrar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Código incorreto. Confira e tente de novo.");
    expect(mocks.replace).not.toHaveBeenCalled();
    await user.clear(code);
    await user.type(code, "123456");
    await user.click(screen.getByRole("button", { name: "Entrar" }));
    expect(mocks.verify).toHaveBeenLastCalledWith("qa-challenge", "123456");
    expect(mocks.replace).toHaveBeenCalledWith("/parceiro");
  });

  it("código vencido ou acesso tirado no meio volta para a senha", async () => {
    mocks.verify.mockResolvedValueOnce({ ok: false, status: 400, error: "O código expirou. Peça um novo.", code: "MFA_EXPIRED" });
    mocks.verify.mockResolvedValueOnce({ ok: false, status: 401, error: "credenciais inválidas" });
    const user = userEvent.setup();
    render(<PartnerLogin />);
    await untilCode(user);
    await user.type(screen.getByLabelText("Código de segurança"), "123456");
    await user.click(screen.getByRole("button", { name: "Entrar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("O código expirou. Peça um novo.");
    expect(screen.getByLabelText("Senha")).toBeInTheDocument();

    await user.clear(screen.getByLabelText("E-mail"));
    await untilCode(user);
    await user.type(screen.getByLabelText("Código de segurança"), "123456");
    await user.click(screen.getByRole("button", { name: "Entrar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("E-mail ou senha incorretos.");
    expect(screen.getByLabelText("Senha")).toBeInTheDocument();
    expect(mocks.replace).not.toHaveBeenCalled();
  });
});

describe("esqueci a senha do parceiro", () => {
  beforeEach(() => Object.values(mocks).forEach((fn) => fn.mockReset()));

  it("a resposta não conta se o e-mail tem acesso", async () => {
    mocks.forgot.mockResolvedValue({ ok: true, data: { ok: true } });
    const user = userEvent.setup();
    render(<PartnerForgot />);
    await user.type(screen.getByLabelText("E-mail"), " maria@parceira.test ");
    await user.click(screen.getByRole("button", { name: "Mandar link" }));
    expect(mocks.forgot).toHaveBeenCalledWith("maria@parceira.test");
    expect(await screen.findByRole("status")).toHaveTextContent("Se este e-mail tiver acesso ao portal, o link chega em alguns minutos. Ele vale por 24 horas.");
    expect(screen.getByRole("link", { name: "Voltar para a entrada" })).toHaveAttribute("href", "/parceiro/entrar");
  });
});

describe("criar a senha do parceiro pelo link", () => {
  beforeEach(() => {
    mocks.setPassword.mockReset();
    window.history.replaceState(null, "", `/parceiro/senha#token=${TOKEN}`);
  });
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("lê o token do fragmento, tira da barra de endereço, confere a senha (10+) e manda", async () => {
    const user = userEvent.setup();
    mocks.setPassword.mockResolvedValue({ ok: true, data: { ok: true } });
    render(<StrictMode><PartnerSetPassword /></StrictMode>);
    const password = await screen.findByLabelText("Senha nova");
    expect(window.location.hash).toBe("");
    expect(window.location.pathname).toBe("/parceiro/senha");

    await user.type(password, "curta");
    await user.type(screen.getByLabelText("Repita a senha"), "curta");
    await user.click(screen.getByRole("button", { name: "Criar senha" }));
    expect(screen.getByRole("alert")).toHaveTextContent("A senha precisa ter pelo menos 10 caracteres.");

    await user.clear(password);
    await user.type(password, "uma frase comprida");
    await user.click(screen.getByRole("button", { name: "Criar senha" }));
    expect(screen.getByRole("alert")).toHaveTextContent("As duas senhas não são iguais.");
    expect(mocks.setPassword).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText("Repita a senha"));
    await user.type(screen.getByLabelText("Repita a senha"), "uma frase comprida");
    await user.click(screen.getByRole("button", { name: "Criar senha" }));
    expect(mocks.setPassword).toHaveBeenCalledWith(TOKEN, "uma frase comprida");
    expect(await screen.findByRole("heading", { name: "Senha criada" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ir para a entrada" })).toHaveAttribute("href", "/parceiro/entrar");
  });

  it("link que não vale mais some com o formulário e leva ao \"Esqueci a senha\"", async () => {
    const user = userEvent.setup();
    mocks.setPassword.mockResolvedValue({ ok: false, status: 400, error: "Este link não vale mais.", code: "PARTNER_LINK_INVALID" });
    render(<PartnerSetPassword />);
    await user.type(await screen.findByLabelText("Senha nova"), "uma frase comprida");
    await user.type(screen.getByLabelText("Repita a senha"), "uma frase comprida");
    await user.click(screen.getByRole("button", { name: "Criar senha" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Este link não vale mais.");
    expect(screen.queryByLabelText("Senha nova")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Pedir um link novo" })).toHaveAttribute("href", "/parceiro/esqueci");
  });

  it("sem token no endereço explica e não mostra o formulário", async () => {
    window.history.replaceState(null, "", "/parceiro/senha");
    render(<PartnerSetPassword />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Link incompleto.");
    expect(screen.queryByLabelText("Senha nova")).not.toBeInTheDocument();
  });
});
