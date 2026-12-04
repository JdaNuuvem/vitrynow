import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TwoFactorCard } from "./TwoFactorCard";

const api = vi.hoisted(() => ({ status: vi.fn(), startApp: vi.fn(), confirmApp: vi.fn(), startEmail: vi.fn(), confirmEmail: vi.fn(), disable: vi.fn(), newCodes: vi.fn() }));
vi.mock("./twoFactorApi", () => ({ twoFactorApi: api }));

const OFF = { method: null, enabledAt: null, recoveryCodesLeft: 0 };
const ON = { method: "APP", enabledAt: "2026-12-04T12:00:00.000Z", recoveryCodesLeft: 10 };
const CODES = Array.from({ length: 10 }, (_, i) => `ABCD-23${String(i).padStart(2, "4")}`);

describe("TwoFactorCard (Minha loja)", () => {
  beforeEach(() => {
    Object.values(api).forEach((fn) => fn.mockReset());
    api.status.mockResolvedValue({ ok: true, data: OFF });
  });

  it("liga pelo app: senha → QR + chave → código → códigos de recuperação (concluir só depois de marcar que guardou)", async () => {
    api.startApp.mockResolvedValue({ ok: true, data: { otpauthUrl: "otpauth://totp/Vitry:dono?secret=JBSWY3DPEHPK3PXP&issuer=Vitry", secret: "JBSWY3DPEHPK3PXP" } });
    api.confirmApp.mockResolvedValue({ ok: true, data: { status: ON, recoveryCodes: CODES } });
    render(<TwoFactorCard />);
    fireEvent.click(await screen.findByRole("button", { name: /App autenticador/ }));
    fireEvent.change(screen.getByLabelText(/Sua senha/), { target: { value: "senha" } });
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(await screen.findByRole("img", { name: "QR para o app autenticador" })).toBeInTheDocument();
    expect(screen.getByText("JBSW Y3DP EHPK 3PXP")).toBeInTheDocument();
    expect(api.startApp).toHaveBeenCalledWith("senha");
    fireEvent.change(screen.getByLabelText("Código de 6 números"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Ligar a verificação" }));
    await waitFor(() => expect(api.confirmApp).toHaveBeenCalledWith("123456"));
    expect(await screen.findAllByText(/^ABCD-23/)).toHaveLength(10);
    const done = screen.getByRole("button", { name: "Concluir" });
    expect(done).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/Guardei os códigos/));
    fireEvent.click(done);
    expect(await screen.findByText("Ligada pelo app autenticador")).toBeInTheDocument();
  });

  it("senha errada mostra o erro da API; ligada, desligar pede a senha", async () => {
    api.status.mockResolvedValue({ ok: true, data: ON });
    api.disable.mockResolvedValueOnce({ ok: false, status: 403, error: "Senha incorreta. Não foi possível confirmar sua identidade.", code: "REAUTH_FAILED" })
      .mockResolvedValueOnce({ ok: true, data: OFF });
    render(<TwoFactorCard />);
    fireEvent.click(await screen.findByRole("button", { name: "Desligar" }));
    fireEvent.change(screen.getByLabelText(/Sua senha/), { target: { value: "errada" } });
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Senha incorreta");
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(await screen.findByText(/Verificação desligada/)).toBeInTheDocument();
    expect(screen.getByText("Desligada")).toBeInTheDocument();
  });
});
