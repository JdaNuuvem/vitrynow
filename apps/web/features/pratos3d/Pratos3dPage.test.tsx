import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Dish3dList, Dish3dProductRow } from "@/core/domain/dish3d";

const api = vi.hoisted(() => ({ list: vi.fn(), generate: vi.fn(), publish: vi.fn(), unpublish: vi.fn(), setSize: vi.fn(), remove: vi.fn(), buyCredits: vi.fn(), purchaseStatus: vi.fn() }));
vi.mock("@/core/gateways/http/dish3d", () => ({ dish3dApi: api }));
vi.mock("@/core/session/useCurrentRole", () => ({ useCurrentRole: () => "OWNER" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/features/onboarding/SetupHints", () => ({ SetupHints: () => null }));
vi.mock("@/features/onboarding/HowTo", () => ({ HowTo: () => null }));
vi.mock("@/shared/dish3d/Dish3dViewer", () => ({ Dish3dViewer: () => <div>viewer</div>, formatRealSize: (mm: number) => `${mm / 10} cm` }));

import { Pratos3dPage } from "./Pratos3dPage";
import { toCheckoutStatus } from "./useCreditPurchase";

const row = (o: Partial<Dish3dProductRow> & { id: string; name: string }): Dish3dProductRow => ({
  category: "Ramen", imageUrl: null, model3dUrl: null, published: false, widthMm: null, heightMm: null, generating: false, lastError: null, ...o,
});
const ok = <T,>(data: T) => ({ ok: true as const, status: 200, data });
const list = (products: Dish3dProductRow[], balance = 400): Dish3dList => ({ available: true, credits: { cost: 300, balance }, products });

describe("Pratos 3D", () => {
  beforeEach(() => Object.values(api).forEach((f) => f.mockReset()));

  it("mostra créditos, etapas e UM próximo passo por prato", async () => {
    api.list.mockResolvedValue(ok(list([
      row({ id: "1", name: "Miso ramen" }),
      row({ id: "2", name: "Tonkotsu", model3dUrl: "m", widthMm: 200 }),
      row({ id: "3", name: "Gyoza", model3dUrl: "m", widthMm: 200, published: true }),
      row({ id: "4", name: "Shoyu", generating: true }),
    ])));
    render(<Pratos3dPage />);
    expect(await screen.findByText("Miso ramen")).toBeTruthy();
    expect(screen.getByText(/Dá para criar 1 prato\./)).toBeTruthy();
    const item = (name: string) => screen.getByText(name).closest("li")!;
    expect(within(item("Miso ramen")).getByRole("button", { name: /Criar 3D/ })).toBeTruthy();
    expect(within(item("Tonkotsu")).getByRole("button", { name: "Publicar no cardápio" })).toBeTruthy();
    expect(within(item("Gyoza")).getByText("No cardápio")).toBeTruthy();
    expect(within(item("Shoyu")).getByText("Montando o 3D")).toBeTruthy();
    expect(within(item("Shoyu")).queryByRole("button")).toBeNull();
  });

  it("filtro mostra só os do estado; publicar avisa o resultado", async () => {
    api.list.mockResolvedValue(ok(list([row({ id: "1", name: "Miso ramen" }), row({ id: "2", name: "Tonkotsu", model3dUrl: "m", widthMm: 200 })])));
    api.publish.mockResolvedValue(ok({}));
    render(<Pratos3dPage />);
    await screen.findByText("Miso ramen");
    fireEvent.click(screen.getByRole("button", { name: /Para revisar/ }));
    expect(screen.queryByText("Miso ramen")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Publicar no cardápio" }));
    await waitFor(() => expect(api.publish).toHaveBeenCalledWith("2"));
    expect(await screen.findByText(/já aparece em 3D no cardápio/)).toBeTruthy();
  });

  it("sem créditos: botão desligado e aviso com quanto falta", async () => {
    api.list.mockResolvedValue(ok(list([row({ id: "1", name: "Miso ramen" })], 100)));
    render(<Pratos3dPage />);
    await screen.findByText("Miso ramen");
    expect(screen.getByText("Créditos insuficientes")).toBeTruthy();
    expect(screen.getByText(/Faltam 200 para criar um prato\./)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Criar 3D/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("criar 3D em 3 passos: fotos → tamanho → confirmar, e envia o mesmo de antes", async () => {
    api.list.mockResolvedValue(ok(list([row({ id: "1", name: "Miso ramen" })])));
    api.generate.mockResolvedValue(ok({}));
    globalThis.URL.createObjectURL = vi.fn(() => "blob:x");
    globalThis.URL.revokeObjectURL = vi.fn();
    render(<Pratos3dPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Criar 3D/ }));
    const dialog = screen.getByRole("dialog");
    expect((within(dialog).getByRole("button", { name: "Continuar" }) as HTMLButtonElement).disabled).toBe(true);
    const photo = new File(["x"], "a.jpg", { type: "image/jpeg" });
    fireEvent.change(within(dialog).getByLabelText("Fotos do prato"), { target: { files: [photo] } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Continuar" }));
    fireEvent.change(within(dialog).getByPlaceholderText("Ex.: 18"), { target: { value: "2" } });
    expect(within(dialog).getByText("Informe de 3 a 80 cm.")).toBeTruthy();
    fireEvent.change(within(dialog).getByPlaceholderText("Ex.: 18"), { target: { value: "18,5" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Continuar" }));
    expect(within(dialog).getByText("100 créditos")).toBeTruthy(); // saldo depois
    fireEvent.click(within(dialog).getByRole("button", { name: "Gerar 3D por 300 créditos" }));
    await waitFor(() => expect(api.generate).toHaveBeenCalledWith("1", [photo], 18.5));
    expect(await within(dialog).findByText(/Estamos montando o seu prato em 3D/)).toBeTruthy();
  });

  it("apagar pede confirmação explicando que os créditos não voltam", async () => {
    api.list.mockResolvedValue(ok(list([row({ id: "3", name: "Gyoza", model3dUrl: "m", widthMm: 200, published: true })])));
    api.remove.mockResolvedValue(ok({}));
    render(<Pratos3dPage />);
    await screen.findByText("Gyoza");
    fireEvent.click(screen.getByRole("menuitem", { name: "Apagar o 3D" }));
    const confirm = screen.getByRole("alertdialog");
    expect(within(confirm).getByText(/Os créditos usados não voltam/)).toBeTruthy();
    fireEvent.click(within(confirm).getByRole("button", { name: "Apagar o 3D" }));
    await waitFor(() => expect(api.remove).toHaveBeenCalledWith("3"));
  });
  it("compra de créditos: escolhe o pacote, o que passa do máximo fica desligado, e o Pix abre na janela de pagamento", async () => {
    const packages = [{ credits: 300, priceCents: 3990 }, { credits: 1500, priceCents: 17990 }];
    api.list.mockResolvedValue(ok({ ...list([row({ id: "1", name: "Miso ramen" })], 100), credits: { cost: 300, balance: 100, max: 20_000, room: 1000, packages } }));
    api.buyCredits.mockResolvedValue(ok({ purchase: { id: "c1", credits: 300, amountCents: 3990, status: "PENDENTE", pixQrCode: "000201pix", pixQrCodeBase64: null, expiresAt: null } }));
    api.purchaseStatus.mockResolvedValue(ok({ status: "PENDENTE", credits: 300, balance: 100 }));
    render(<Pratos3dPage />);
    await screen.findByText("Miso ramen");
    expect(screen.getByText(/Compre créditos aqui mesmo, por Pix\./)).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Comprar créditos" })[0]);
    const dialog = await screen.findByRole("dialog");
    expect((within(dialog).getByRole("radio", { name: /1\.500 créditos/ }) as HTMLButtonElement).disabled).toBe(true); // passa do máximo
    expect(within(dialog).getByRole("radio", { name: /300 créditos/ }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(within(dialog).getByRole("button", { name: /Pagar R\$\s?39,90 com Pix/ }));
    await waitFor(() => expect(api.buyCredits).toHaveBeenCalledWith(300));
    expect(await screen.findByText("Pague com Pix")).toBeTruthy();
    expect((screen.getByLabelText("Pix copia e cola") as HTMLInputElement).value).toBe("000201pix");
  });

  it("sem pacotes à venda: nada de botão de compra, continua \"fale com o suporte\"", async () => {
    api.list.mockResolvedValue(ok(list([row({ id: "1", name: "Miso ramen" })], 100)));
    render(<Pratos3dPage />);
    await screen.findByText("Miso ramen");
    expect(screen.queryByRole("button", { name: "Comprar créditos" })).toBeNull();
    expect(screen.getByText(/Fale com o suporte para comprar créditos\./)).toBeTruthy();
  });

  it("estado do Pix: os do servidor viram os que a janela sabe mostrar", () => {
    expect(toCheckoutStatus("EM_ANALISE")).toBe("PENDENTE");
    expect(toCheckoutStatus("APROVADO")).toBe("APROVADO");
    expect(toCheckoutStatus("CANCELADO")).toBe("REJEITADO");
    expect(toCheckoutStatus("CONTESTADO")).toBe("REEMBOLSADO");
    expect(toCheckoutStatus("EXPIRADO")).toBe("EXPIRADO");
  });
});
