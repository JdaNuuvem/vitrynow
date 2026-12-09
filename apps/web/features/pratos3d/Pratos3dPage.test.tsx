import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Dish3dList, Dish3dProductRow } from "@/core/domain/dish3d";

const api = vi.hoisted(() => ({ list: vi.fn(), generate: vi.fn(), publish: vi.fn(), unpublish: vi.fn(), setSize: vi.fn(), remove: vi.fn() }));
vi.mock("@/core/gateways/http/dish3d", () => ({ dish3dApi: api }));
vi.mock("@/core/session/useCurrentRole", () => ({ useCurrentRole: () => "OWNER" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/features/onboarding/SetupHints", () => ({ SetupHints: () => null }));
vi.mock("@/features/onboarding/HowTo", () => ({ HowTo: () => null }));
vi.mock("@/shared/dish3d/Dish3dViewer", () => ({ Dish3dViewer: () => <div>viewer</div>, formatRealSize: (mm: number) => `${mm / 10} cm` }));

import { Pratos3dPage } from "./Pratos3dPage";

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
});
