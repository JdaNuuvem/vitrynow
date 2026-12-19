import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DeviceToken } from "@/core/domain/deviceTokens";
import { PanelServicesProvider, type PanelServices } from "@/core/services/PanelServices";
import { takeReturnAfterLogin } from "@/features/auth/returnAfterLogin";
import { ConnectPrinterPage } from "./ConnectPrinterPage";
import { parsePrinterLogin } from "./printerLogin";

const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/features/seguranca/SecurityConfirmProvider", () => ({
  useSecurityConfirm: () => ({ runProtected: async (_purpose: string, action: (options?: unknown) => Promise<unknown>) => action() }),
}));

const challenge = "a".repeat(43);
const state = "estado-do-programa-123";
const query = `?porta=50123&estado=${state}&desafio=${challenge}&computador=PC-BALCAO`;
const key = (id: string, label: string, extra: Partial<DeviceToken> = {}): DeviceToken => ({ id, label, revokedAt: null, lastSeenAt: null, online: false, ...extra });
const ok = (data: unknown) => ({ ok: true, data });

function setup({ search = query, me = ok({ user: { role: "OWNER" } }) as unknown, tokens = [] as DeviceToken[], link = ok({ code: "codigo-unico" }) as unknown } = {}) {
  window.history.replaceState(null, "", `/conectar-impressora${search}`);
  const authorizeLink = vi.fn().mockResolvedValue(link);
  const leave = vi.fn();
  const services = {
    auth: { me: vi.fn().mockResolvedValue(me) },
    store: { getSettings: vi.fn().mockResolvedValue(ok({ name: "Jaloul" })) },
    deviceTokens: { list: vi.fn().mockResolvedValue(ok({ tokens })), authorizeLink },
  } as unknown as PanelServices;
  render(<PanelServicesProvider services={services}><ConnectPrinterPage leave={leave} /></PanelServicesProvider>);
  return { authorizeLink, leave };
}

beforeEach(() => { vi.clearAllMocks(); sessionStorage.clear(); });

describe("login do programa da impressora: página de autorização", () => {
  it("mostra a loja e o computador e só devolve o código ao próprio computador depois de Autorizar", async () => {
    const { authorizeLink, leave } = setup();
    expect(await screen.findByText(/pedidos da loja Jaloul/)).toBeInTheDocument();
    expect(screen.getByText("PC-BALCAO")).toBeInTheDocument();
    expect(authorizeLink).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Autorizar" }));
    expect(authorizeLink).toHaveBeenCalledWith({ challenge, label: "PC-BALCAO", replaceTokenId: undefined }, undefined);
    expect(leave).toHaveBeenCalledWith(`http://127.0.0.1:50123/retorno?code=codigo-unico&state=${state}`);
  });

  it("sem sessão: manda entrar e guarda o pedido para voltar", async () => {
    setup({ me: { ok: false, status: 401, error: "x" } });
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/login"));
    expect(takeReturnAfterLogin()).toBe(`/conectar-impressora${query}`);
  });

  it("servidor fora do ar não manda para o login: explica e deixa tentar de novo", async () => {
    setup({ me: { ok: false, status: 503, error: "Servidor fora." } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Servidor fora.");
    expect(router.replace).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeInTheDocument();
  });

  it("funcionário não autoriza; Cancelar avisa o programa para parar de esperar", async () => {
    const staff = setup({ me: ok({ user: { role: "STAFF" } }) });
    expect(await screen.findByRole("heading", { name: "Só o dono da loja pode conectar" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Autorizar" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Voltar ao programa" }));
    expect(staff.leave).toHaveBeenCalledWith(`http://127.0.0.1:50123/retorno?error=access_denied&state=${state}`);
    expect(staff.authorizeLink).not.toHaveBeenCalled();
  });

  it("mesmo computador de novo: já vem marcado para trocar a chave dele; revogada não aparece", async () => {
    const { authorizeLink } = setup({ tokens: [key("t1", "Cozinha"), key("t2", "pc-balcao"), key("t3", "Antiga", { revokedAt: "2026-01-01" })] });
    expect(await screen.findByRole("radio", { name: /Substitui pc-balcao/ })).toBeChecked();
    expect(screen.queryByRole("radio", { name: /Antiga/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Autorizar" }));
    expect(authorizeLink).toHaveBeenCalledWith(expect.objectContaining({ replaceTokenId: "t2" }), undefined);
  });

  it("plano sem vaga: explica e não sai da página", async () => {
    const { leave } = setup({ tokens: [key("t1", "Cozinha")], link: { ok: false, status: 402, code: "LIMIT_REACHED", error: "limite" } });
    await userEvent.click(await screen.findByRole("button", { name: "Autorizar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/não tem vaga para mais uma impressora/);
    expect(leave).not.toHaveBeenCalled();
  });

  it("endereço sem o pedido do programa, ou adulterado, não oferece Autorizar", async () => {
    setup({ search: "" });
    expect(await screen.findByRole("heading", { name: "Abra pelo programa da impressora" })).toBeInTheDocument();
    expect(parsePrinterLogin(query.replace("50123", "80"))).toBeNull();
    expect(parsePrinterLogin(query.replace("50123", "50123@golpe.com"))).toBeNull();
    expect(parsePrinterLogin(query.replace(challenge, "curto"))).toBeNull();
    expect(parsePrinterLogin(query.replace("PC-BALCAO", encodeURIComponent("<b>PC</b>")))?.computer).toBe("bPCb");
  });
});
