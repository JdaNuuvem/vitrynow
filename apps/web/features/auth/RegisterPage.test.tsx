import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SETUP_WIZARD_HREF } from "@/features/onboarding/comecar/SetupWizardGate";
import { RegisterPage } from "./RegisterPage";

const { replace, post } = vi.hoisted(() => ({ replace: vi.fn(), post: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace }) }));
vi.mock("@/core/http/FetchHttpClient", () => ({
  FetchHttpClient: class {
    get = vi.fn(async () => ({ ok: true, data: { available: true } }));
    post = post;
  },
}));

function fill() {
  fireEvent.change(screen.getByLabelText("Nome da loja"), { target: { value: "Loja Teste" } });
  fireEvent.change(screen.getByLabelText(/Endereço do cardápio/), { target: { value: "loja-teste" } });
  fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: "dono@example.test" } });
  fireEvent.change(screen.getByLabelText("Senha"), { target: { value: crypto.randomUUID() } });
  fireEvent.click(screen.getByRole("button", { name: "Criar loja" }));
}

describe("RegisterPage: depois do cadastro", () => {
  beforeEach(() => {
    replace.mockReset();
    post.mockReset();
  });

  it("leva o dono novo direto ao assistente Começar (sem passar pelos primeiros passos)", async () => {
    post.mockResolvedValue({ ok: true, data: {} });
    render(<RegisterPage />);
    fill();
    await waitFor(() => expect(replace).toHaveBeenCalledWith(SETUP_WIZARD_HREF));
    expect(SETUP_WIZARD_HREF).toBe("/dashboard/comecar");
    expect(post).toHaveBeenCalledWith("/auth/register", expect.objectContaining({ storeName: "Loja Teste", slug: "loja-teste", email: "dono@example.test" }));
  });

  it("cadastro recusado fica na tela com o erro e não navega", async () => {
    post.mockResolvedValue({ ok: false, code: "STORE_IN_USE", error: "em uso" });
    render(<RegisterPage />);
    fill();
    expect(await screen.findByRole("alert")).toHaveTextContent("Esse endereço já está em uso. Escolha outro.");
    expect(replace).not.toHaveBeenCalled();
  });

  it("orienta a correção do endereço e limpa a confirmação se o dono editar o link", async () => {
    render(<RegisterPage />);
    const field = screen.getByLabelText("Endereço do cardápio");
    const check = screen.getByRole("button", { name: "Verificar endereço" });
    fireEvent.change(field, { target: { value: "Café da Vila" } });
    expect(check).toBeDisabled();
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveAccessibleDescription(/Retire espaços, acentos e outros símbolos/);
    fireEvent.change(field, { target: { value: "Cafe-da-Vila" } });
    expect(field).toHaveValue("cafe-da-vila");
    expect(field).not.toHaveAttribute("aria-invalid");
    fireEvent.click(check);
    expect(await screen.findByText("Endereço disponível.")).toBeInTheDocument();
    fireEvent.change(field, { target: { value: "outro-link" } });
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(post).not.toHaveBeenCalled();
  });
});
