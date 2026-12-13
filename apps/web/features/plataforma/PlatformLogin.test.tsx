import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PlatformLogin } from "./PlatformLogin";

const mocks = vi.hoisted(() => ({ login: vi.fn(), verifyLogin: vi.fn(), confirmTotp: vi.fn(), replace: vi.fn() }));
vi.mock("./platformApi", () => ({ platformApi: mocks }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: mocks.replace }) }));

// Entrada da equipe em três etapas (13/12/2026): senha → código do e-mail → código do app autenticador. Só a última abre a área.
describe("entrada da plataforma", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.login.mockResolvedValue({ ok: true, data: { challengeId: "qa-challenge", maskedEmail: "qa***@example.test" } });
  });

  async function untilEmailCode(user: ReturnType<typeof userEvent.setup>) {
    render(<PlatformLogin />);
    await user.type(screen.getByLabelText("E-mail"), "qa@example.test");
    await user.type(screen.getByLabelText("Senha"), "senha-descartavel");
    await user.click(screen.getByRole("button", { name: "Enviar código" }));
    expect(await screen.findByText("Digite o código enviado para qa***@example.test.")).toBeInTheDocument();
  }

  it("primeira entrada: o código do e-mail leva ao QR do app; só o código do app abre a área; a senha some do formulário", async () => {
    mocks.verifyLogin.mockResolvedValueOnce({ ok: false, error: "Pode conferir o código?", status: 400, code: "MFA_INVALID" });
    mocks.verifyLogin.mockResolvedValueOnce({
      ok: true,
      // valores fictícios de baixa entropia (o QR só precisa de um texto qualquer)
      data: { step: "totp_setup", ticket: "pt_qa-ticket", secret: "ABCD".repeat(8), otpauthUrl: "qr-de-teste" },
    });
    mocks.confirmTotp.mockResolvedValueOnce({ ok: false, error: "Código do app incorreto.", status: 401, code: "PLATFORM_TOTP_INVALID" });
    mocks.confirmTotp.mockResolvedValueOnce({ ok: true, data: { role: "SUPPORT" } });
    const user = userEvent.setup();
    await untilEmailCode(user);
    expect(mocks.login).toHaveBeenCalledWith("qa@example.test", "senha-descartavel");
    expect(screen.queryByLabelText("Senha")).not.toBeInTheDocument();

    const emailCode = screen.getByLabelText("Código de segurança");
    await user.type(emailCode, "000000");
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Pode conferir o código?");
    await user.clear(emailCode);
    await user.type(emailCode, "012345");
    await user.click(screen.getByRole("button", { name: "Continuar" }));

    expect(await screen.findByRole("heading", { name: "Ligue o app autenticador" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "QR para o app autenticador" })).toBeInTheDocument();
    expect(screen.getByText("ABCD ABCD ABCD ABCD ABCD ABCD ABCD ABCD")).toBeInTheDocument();
    expect(mocks.verifyLogin).toHaveBeenLastCalledWith("qa-challenge", "012345");
    expect(mocks.replace).not.toHaveBeenCalled();

    const appCode = screen.getByLabelText("Código do app");
    await user.type(appCode, "111111");
    await user.click(screen.getByRole("button", { name: "Confirmar entrada" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Código do app incorreto.");
    expect(mocks.replace).not.toHaveBeenCalled();
    await user.clear(appCode);
    await user.type(appCode, "654321");
    await user.click(screen.getByRole("button", { name: "Confirmar entrada" }));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/plataforma"));
    expect(mocks.confirmTotp).toHaveBeenLastCalledWith("pt_qa-ticket", "654321");
  });

  it("com o app já ligado não mostra QR; ticket vencido volta ao começo com o aviso", async () => {
    mocks.verifyLogin.mockResolvedValue({ ok: true, data: { step: "totp", ticket: "pt_qa-ticket" } });
    mocks.confirmTotp.mockResolvedValueOnce({ ok: false, error: "O tempo para digitar o código acabou.", status: 401, code: "TWO_FACTOR_TICKET_EXPIRED" });
    const user = userEvent.setup();
    await untilEmailCode(user);
    await user.type(screen.getByLabelText("Código de segurança"), "012345");
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    expect(await screen.findByRole("heading", { name: "Código do app autenticador" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "QR para o app autenticador" })).not.toBeInTheDocument();

    await user.type(screen.getByLabelText("Código do app"), "654321");
    await user.click(screen.getByRole("button", { name: "Confirmar entrada" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("O tempo para digitar o código acabou.");
    expect(screen.getByLabelText("Senha")).toBeInTheDocument();
    expect(mocks.replace).not.toHaveBeenCalled();
  });
});
