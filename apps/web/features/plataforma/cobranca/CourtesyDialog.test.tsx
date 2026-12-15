import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addYearsInput, todayInput } from "./billingModel";
import { CourtesyDialog } from "./CourtesyDialog";

// `request` estável, como o do PlatformShell (useCallback): uma função nova por render refaria a busca em laço.
const mocks = vi.hoisted(() => ({
  request: (action: () => Promise<unknown>) => action(),
  api: { plans: vi.fn(), challenge: vi.fn(), verify: vi.fn(), grantCourtesy: vi.fn() },
}));
vi.mock("./billingApi", () => ({ billingApi: mocks.api }));
vi.mock("../PlatformShell", () => ({
  usePlatform: () => ({ session: { email: "equipe@vitry.test", role: "ADMIN" }, request: mocks.request }),
}));

const inTwoYears = () => addYearsInput(todayInput(), 2);

describe("conceder cortesia", () => {
  beforeEach(() => {
    Object.values(mocks.api).forEach((fn) => fn.mockReset());
    mocks.api.plans.mockResolvedValue({ ok: true, data: { plans: [
      { code: "BASICO", name: "Básico", priceCents: 9900, active: true },
      { code: "PRO", name: "Premium", priceCents: 19900, active: true },
      { code: "ANTIGO", name: "Antigo", priceCents: 4900, active: false },
    ] } });
    mocks.api.challenge.mockResolvedValue({ ok: true, data: { challengeId: "qa-courtesy", maskedEmail: "eq***@vitry.test" } });
    mocks.api.verify.mockResolvedValue({ ok: true });
  });

  it("só oferece planos à venda, pede motivo, código e senha e manda o fim do dia escolhido", async () => {
    mocks.api.grantCourtesy.mockResolvedValue({ ok: true, data: { ok: true, planCode: "PRO", currentPeriodEnd: "2028-12-16T02:59:59.000Z" } });
    const onDone = vi.fn();
    const user = userEvent.setup();
    render(<CourtesyDialog storeId="s1" storeName="Jaloul" currentPlanCode={null} periodEnd={null} onClose={vi.fn()} onDone={onDone} />);

    await waitFor(() => expect(screen.getByLabelText("Plano")).toHaveValue("PRO"));
    expect(screen.queryByRole("option", { name: "Antigo" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Sem cobrança até"), { target: { value: inTwoYears() } });
    await user.type(screen.getByLabelText("Motivo"), "loja parceira de lançamento");
    await user.click(screen.getByRole("button", { name: "Revisar cortesia" }));
    expect(screen.getByRole("heading", { name: "Confirmar cortesia" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Enviar código de segurança" }));
    await user.type(await screen.findByLabelText(/Código enviado/), "123456");
    await user.type(screen.getByLabelText("Sua senha"), "senha-da-equipe");
    await user.click(screen.getByRole("button", { name: "Conceder cortesia" }));

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(mocks.api.verify).toHaveBeenCalledWith("qa-courtesy", "123456");
    const [storeId, draft, password, challengeId] = mocks.api.grantCourtesy.mock.calls[0];
    expect([storeId, password, challengeId]).toEqual(["s1", "senha-da-equipe", "qa-courtesy"]);
    expect(draft).toMatchObject({ planCode: "PRO", reason: "loja parceira de lançamento" });
    expect(new Date(draft.until).getTime()).toBeGreaterThan(Date.now() + 700 * 86_400_000);
    expect(onDone.mock.calls[0][0]).toMatch(/^Cortesia concedida: plano Premium sem cobrança até /);
  });

  it("recusa data além de 5 anos sem chamar a API", async () => {
    const user = userEvent.setup();
    render(<CourtesyDialog storeId="s1" storeName="Jaloul" currentPlanCode="BASICO" periodEnd={null} onClose={vi.fn()} onDone={vi.fn()} />);
    await waitFor(() => expect(screen.getByLabelText("Plano")).toHaveValue("BASICO"));
    const field = screen.getByLabelText("Sem cobrança até");
    expect(field).toHaveAttribute("max", addYearsInput(todayInput(), 5));
    fireEvent.change(field, { target: { value: addYearsInput(todayInput(), 6) } });
    await user.type(screen.getByLabelText("Motivo"), "teste longo demais");
    fireEvent.submit(field.closest("form")!); // passa por cima da validação do navegador: a do formulário também recusa
    expect(screen.getByRole("alert")).toHaveTextContent("Escolha uma data entre");
    expect(mocks.api.challenge).not.toHaveBeenCalled();
  });
});
