import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthGateway } from "@/core/gateways/AuthGateway";
import { AuthServicesProvider } from "@/core/services/AuthServices";
import { LoginPage } from "./LoginPage";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));

const PENDING = { twoFactorRequired: true as const, ticket: "lt_ticket-de-teste-1234567890", method: "APP" as const, maskedEmail: "do***@loja.com", emailSent: false };

function renderLogin(auth: Partial<AuthGateway>) {
  render(<AuthServicesProvider auth={auth as AuthGateway}><LoginPage /></AuthServicesProvider>);
  fireEvent.change(screen.getByPlaceholderText("E-mail"), { target: { value: "dono@loja.com" } });
  fireEvent.change(screen.getByPlaceholderText("Senha"), { target: { value: "senha-certa" } });
  fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
}

describe("LoginPage: verificação em duas etapas", () => {
  beforeEach(() => push.mockReset());

  it("senha certa com verificação ligada pede o código do app; código certo entra", async () => {
    const loginSecondStep = vi.fn().mockResolvedValue({ ok: true, data: { ok: true } });
    renderLogin({ login: vi.fn().mockResolvedValue({ ok: true, data: PENDING }), loginSecondStep });
    expect(await screen.findByText(/Abra o app autenticador/)).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Código de 6 números"), { target: { value: "12a3456" } });
    expect((screen.getByLabelText("Código de 6 números") as HTMLInputElement).value).toBe("123456");
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    await waitFor(() => expect(loginSecondStep).toHaveBeenCalledWith({ kind: "code", ticket: PENDING.ticket, code: "123456" }));
    expect(push).toHaveBeenCalledWith("/dashboard");
  });

  it("sem o celular: pede o código por e-mail; também aceita código de recuperação", async () => {
    const loginEmailCode = vi.fn().mockResolvedValue({ ok: true, data: { sent: true, maskedEmail: "do***@loja.com" } });
    const loginSecondStep = vi.fn().mockResolvedValue({ ok: false, status: 401, error: "Código incorreto. Confira no app (ou no e-mail) e tente de novo.", code: "TWO_FACTOR_CODE_INVALID" });
    renderLogin({ login: vi.fn().mockResolvedValue({ ok: true, data: PENDING }), loginEmailCode, loginSecondStep });
    fireEvent.click(await screen.findByRole("button", { name: /receber o código por e-mail/ }));
    expect(await screen.findByText(/Mandamos um código de 6 números para do\*\*\*@loja.com/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Usar um código de recuperação" }));
    fireEvent.change(screen.getByLabelText("Código de recuperação"), { target: { value: "abcd-2345" } });
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    await waitFor(() => expect(loginSecondStep).toHaveBeenCalledWith({ kind: "recovery", ticket: PENDING.ticket, code: "ABCD-2345" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Código incorreto");
  });

  it("tempo esgotado volta para a senha com o aviso", async () => {
    const loginSecondStep = vi.fn().mockResolvedValue({ ok: false, status: 401, error: "O tempo para digitar o código acabou. Entre de novo com e-mail e senha.", code: "TWO_FACTOR_TICKET_EXPIRED" });
    renderLogin({ login: vi.fn().mockResolvedValue({ ok: true, data: PENDING }), loginSecondStep });
    fireEvent.change(await screen.findByLabelText("Código de 6 números"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    expect(await screen.findByText(/O tempo para digitar o código acabou/)).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Senha")).toBeInTheDocument();
  });
});
