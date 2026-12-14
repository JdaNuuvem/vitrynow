import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ManualPaymentDialog } from "./ManualPaymentDialog";

// `request` estável, como o do PlatformShell (useCallback): uma função nova por render refaria a busca em laço.
const mocks = vi.hoisted(() => ({
  request: (action: () => Promise<unknown>) => action(),
  api: { plans: vi.fn(), challenge: vi.fn(), verify: vi.fn(), registerPayment: vi.fn(), changePlan: vi.fn(), cancel: vi.fn(), resume: vi.fn() },
}));
vi.mock("./billingApi", () => ({ billingApi: mocks.api }));
vi.mock("../PlatformShell", () => ({
  usePlatform: () => ({ session: { email: "equipe@vitry.test", role: "ADMIN" }, request: mocks.request }),
}));

async function fillAndReview(user: ReturnType<typeof userEvent.setup>) {
  const months = screen.getByLabelText("Meses pagos");
  await user.clear(months);
  await user.type(months, "3");
  await waitFor(() => expect(screen.getByLabelText(/Valor recebido/)).toHaveValue("297,00"));
  await user.type(screen.getByLabelText("Referência opcional"), "E2026121400001");
  await user.type(screen.getByLabelText("Observação"), "Pix recebido na conta da empresa");
  await user.click(screen.getByRole("button", { name: "Revisar pagamento" }));
}

describe("registrar pagamento manual da assinatura", () => {
  beforeEach(() => {
    Object.values(mocks.api).forEach((fn) => fn.mockReset());
    mocks.api.plans.mockResolvedValue({ ok: true, data: { plans: [
      { code: "BASICO", name: "Básico", priceCents: 9900, active: true },
      { code: "PRO", name: "Pro", priceCents: 19900, active: true },
      { code: "ANTIGO", name: "Antigo", priceCents: 4900, active: false },
    ] } });
    mocks.api.challenge.mockResolvedValue({ ok: true, data: { challengeId: "qa-billing", maskedEmail: "eq***@vitry.test" } });
    mocks.api.verify.mockResolvedValue({ ok: true });
  });

  it("sugere preço × meses, pede código e senha e repete com a MESMA chave depois de resultado incerto", async () => {
    mocks.api.registerPayment.mockResolvedValueOnce({ ok: false, status: 503, error: "Conexão indisponível." });
    mocks.api.registerPayment.mockResolvedValueOnce({ ok: true, data: { payment: {}, currentPeriodEnd: "2027-03-14T15:00:00.000Z" } });
    const done = vi.fn();
    const user = userEvent.setup();
    render(<ManualPaymentDialog storeId="loja-1" storeName="Pizzaria Teste" currentPlanCode="BASICO" onClose={vi.fn()} onDone={done} />);
    const plan = await screen.findByLabelText("Plano");
    await waitFor(() => expect(plan).toHaveValue("BASICO"));
    expect(screen.queryByRole("option", { name: /Antigo/ })).not.toBeInTheDocument();
    await fillAndReview(user);

    expect(screen.getByRole("heading", { name: "Confirmar pagamento" })).toBeInTheDocument();
    expect(screen.getByLabelText("Resumo do pagamento")).toHaveTextContent("Básico · 3 meses");
    expect(mocks.api.registerPayment).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Enviar código de segurança" }));
    await user.type(await screen.findByLabelText(/Código enviado/), "123456");
    await user.type(screen.getByLabelText("Sua senha"), "senha-descartavel");
    await user.click(screen.getByRole("button", { name: "Confirmar pagamento" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/MESMO pagamento/);
    expect(screen.getByRole("button", { name: "Voltar" })).toBeDisabled();
    expect(screen.getByLabelText("Sua senha")).toHaveValue("");

    await user.type(screen.getByLabelText("Sua senha"), "senha-descartavel");
    await user.click(screen.getByRole("button", { name: "Confirmar pagamento" }));
    await waitFor(() => expect(done).toHaveBeenCalledWith("Pagamento registrado. A assinatura vale até 14/03/2027."));
    expect(mocks.api.verify).toHaveBeenCalledTimes(1);
    const [first, retry] = mocks.api.registerPayment.mock.calls;
    expect(first[0]).toBe("loja-1");
    expect(first[1]).toMatchObject({ planCode: "BASICO", periods: 3, amountCents: 29700, method: "PIX", reference: "E2026121400001", note: "Pix recebido na conta da empresa" });
    expect(first[2]).toEqual(expect.any(String));
    expect(first[3]).toBe("senha-descartavel");
    expect(first[4]).toBe("qa-billing");
    expect(retry).toEqual(first);
  });

  it("mantém o valor digitado à mão ao trocar os meses (desconto combinado)", async () => {
    const user = userEvent.setup();
    render(<ManualPaymentDialog storeId="loja-1" storeName="Pizzaria Teste" currentPlanCode={null} onClose={vi.fn()} onDone={vi.fn()} />);
    const amount = await screen.findByLabelText(/Valor recebido/);
    await waitFor(() => expect(amount).toHaveValue("99,00"));
    await user.clear(amount);
    await user.type(amount, "25000");
    const months = screen.getByLabelText("Meses pagos");
    await user.clear(months);
    await user.type(months, "3");
    expect(amount).toHaveValue("250,00");
  });

  it("recusa observação curta antes de pedir código", async () => {
    const user = userEvent.setup();
    render(<ManualPaymentDialog storeId="loja-1" storeName="Pizzaria Teste" currentPlanCode="BASICO" onClose={vi.fn()} onDone={vi.fn()} />);
    await waitFor(() => expect(screen.getByLabelText("Plano")).toHaveValue("BASICO"));
    await user.type(screen.getByLabelText("Observação"), "ok");
    await user.click(screen.getByRole("button", { name: "Revisar pagamento" }));
    // minLength do navegador não roda no jsdom: quem barra é a validação do formulário.
    expect(await screen.findByRole("alert")).toHaveTextContent(/pelo menos cinco caracteres/);
    expect(mocks.api.challenge).not.toHaveBeenCalled();
  });
});
