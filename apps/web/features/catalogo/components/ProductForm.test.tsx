import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ProductForm } from "./ProductForm";

function setup() {
  const onSave = vi.fn().mockResolvedValue(null);
  const onClose = vi.fn();
  render(<ProductForm categoryId="c1" onSave={onSave} onClose={onClose} />);
  return { onSave, onClose };
}

async function fill(imageUrl: string) {
  await userEvent.type(screen.getByLabelText("Nome do produto"), "Suco");
  await userEvent.type(screen.getByPlaceholderText("00,00"), "1200");
  if (imageUrl) await userEvent.type(screen.getByLabelText("Link da foto na internet (opcional)"), imageUrl);
  await userEvent.click(screen.getByRole("button", { name: "Salvar" }));
}

describe("ProductForm: foto só em https (WEB-22, SEC-14/ST-17)", () => {
  it("http:// não salva: mostra a mensagem no campo e leva o foco até ele", async () => {
    const { onSave } = setup();
    await fill("http://exemplo.com/suco.png");
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Use um endereço que comece com https://");
    const field = screen.getByLabelText("Link da foto na internet (opcional)");
    expect(field).toHaveFocus();
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveAccessibleDescription("Use um endereço que comece com https://");
    expect(onSave).not.toHaveBeenCalled();
  });

  it("corrigir para https salva e some com a mensagem", async () => {
    const { onSave, onClose } = setup();
    await fill("http://exemplo.com/suco.png");
    const field = screen.getByLabelText("Link da foto na internet (opcional)");
    await userEvent.clear(field);
    await userEvent.type(field, "https://exemplo.com/suco.png");
    await userEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalled();
  });

  it("foto vazia continua valendo (campo opcional)", async () => {
    const { onSave } = setup();
    await fill("");
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("altera o preço preservando a foto local cadastrada", async () => {
    const onSave = vi.fn().mockResolvedValue(null);
    const product = { id: "p", name: "Miso ramen", active: true, featured: false, description: null,
      imageUrl: "/local-ramenku/miso.webp", priceCents: 3890, additionals: [] };
    render(<ProductForm categoryId="c" initial={product} onSave={onSave} onClose={vi.fn()} />);
    const price = screen.getByPlaceholderText("00,00");
    await userEvent.clear(price);
    await userEvent.type(price, "4200");
    await userEvent.click(screen.getByRole("button", { name: "Salvar" }));
    const [input, id] = onSave.mock.calls[0];
    expect(id).toBe("p");
    expect(input.priceCents).toBe(4200);
    expect(input).not.toHaveProperty("imageUrl");
  });
});

describe("ProductForm: o dono não perde o que digitou nem salva preço errado (FACIL)", () => {
  it("Cancelar com algo digitado pergunta antes de fechar; 'Continuar editando' mantém tudo", async () => {
    const { onClose } = setup();
    await userEvent.type(screen.getByLabelText("Nome do produto"), "X-Burger");
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText("Sair sem salvar? O que você digitou será perdido.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Continuar editando" }));
    expect(screen.getByLabelText("Nome do produto")).toHaveValue("X-Burger");
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await userEvent.click(screen.getByRole("button", { name: "Sair sem salvar" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("sem nada digitado, Cancelar fecha direto", async () => {
    const { onClose } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("preço zerado ou baixo pede confirmação; corrigir ou confirmar", async () => {
    const { onSave } = setup();
    await userEvent.type(screen.getByLabelText("Nome do produto"), "X-Burger");
    await userEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(screen.getByRole("alert")).toHaveTextContent("sem preço (R$ 0,00)");
    expect(onSave).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Corrigir o preço" }));
    await userEvent.type(screen.getByPlaceholderText("00,00"), "25");
    await userEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(screen.getByRole("alert")).toHaveTextContent("O preço ficou R$ 0,25. Está certo?");
    await userEvent.click(screen.getByRole("button", { name: "Está certo, salvar" }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0].priceCents).toBe(25);
  });
});
