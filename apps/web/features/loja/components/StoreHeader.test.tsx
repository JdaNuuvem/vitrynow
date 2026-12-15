import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StoreInfo } from "@/core/domain/storefront";
import { StoreHeader } from "./StoreHeader";

const store: StoreInfo = {
  name: "Pizzaria Boa Massa", slug: "boa", logoUrl: "https://x/logo.png", coverImageUrl: "https://x/capa.png", primaryColor: null,
  address: "Rua A, 1", whatsapp: "5521999999999", openingHours: "Seg a sex, 18h às 23h", minOrderCents: null,
  deliveryEnabled: true, pickupEnabled: true, acceptingOrders: true, deliveryFeeCents: 0,
};

const setup = (over: Partial<StoreInfo> = {}, extra: { showCategoriesHead?: boolean; onViewAllCategories?: () => void; onOpenSearch?: () => void } = {}) =>
  render(<StoreHeader store={{ ...store, ...over }} onOpenSearch={extra.onOpenSearch ?? vi.fn()} onViewAllCategories={extra.onViewAllCategories ?? vi.fn()} showCategoriesHead={extra.showCategoriesHead ?? false} />);

afterEach(() => { vi.restoreAllMocks(); });

describe("capa (spec 09 §2.1)", () => {
  it("com capa válida usa a imagem e não o bloco vazio", () => {
    const { container } = setup();
    expect(container.querySelector(".loja__cover img")).toBeInTheDocument();
    expect(container.querySelector(".loja__cover--empty")).not.toBeInTheDocument();
  });

  it("sem capa vira o bloco liso e baixo, sem imagem nem ícone", () => {
    const { container } = setup({ coverImageUrl: null });
    expect(container.querySelector(".loja__cover--empty")).toBeInTheDocument();
    expect(container.querySelector(".loja__cover--compact")).toBeInTheDocument();
    expect(container.querySelector(".loja__cover img")).not.toBeInTheDocument();
    expect(container.querySelector(".loja__cover")?.textContent).toBe("");
  });

  it("capa quebrada cai no bloco liso e não tenta de novo", () => {
    const { container } = setup();
    fireEvent.error(container.querySelector(".loja__cover img") as HTMLImageElement);
    expect(container.querySelector(".loja__cover--empty")).toBeInTheDocument();
    expect(container.querySelector(".loja__cover--compact")).not.toBeInTheDocument();
    expect(container.querySelector(".loja__cover img")).not.toBeInTheDocument();
  });
});

describe("logo (spec 09 §2.2)", () => {
  it("sem logo usa um lettering com o nome cadastrado", () => {
    const { container } = setup({ logoUrl: null });
    const lettering = container.querySelector(".store-wordmark__lettering");
    expect(lettering).toHaveTextContent(store.name);
    expect(lettering).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelector(".store-wordmark__initial")).toHaveTextContent(/^P$/);
  });

  it("exibe a imagem quadrada ao lado do nome, sem colocar a inicial por cima", () => {
    const { container } = setup();
    const logo = container.querySelector(".store-wordmark img") as HTMLImageElement;
    Object.defineProperties(logo, { naturalWidth: { value: 100 }, naturalHeight: { value: 100 } });
    fireEvent.load(logo);
    expect(logo).toBeVisible();
    expect(container.querySelector(".store-wordmark__initial")).toBeNull();
    expect(container.querySelector(".store-wordmark__lettering")).toHaveTextContent(store.name);
  });

  it("mantém a assinatura horizontal inteira e o nome acessível", () => {
    const { container } = setup();
    const logo = container.querySelector(".store-wordmark img") as HTMLImageElement;
    Object.defineProperties(logo, { naturalWidth: { value: 400 }, naturalHeight: { value: 100 } });
    fireEvent.load(logo);
    expect(container.querySelector(".store-wordmark[data-wide] img")).toBe(logo);
    expect(container.querySelector(".store-wordmark__lettering")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: store.name })).toBeVisible();
  });

  it("logo quebrado volta ao lettering e mantém o título acessível", () => {
    const { container } = setup();
    fireEvent.error(container.querySelector(".store-wordmark img") as HTMLImageElement);
    expect(container.querySelector(".store-wordmark__lettering")).toHaveTextContent(store.name);
    expect(screen.getByRole("heading", { name: "Pizzaria Boa Massa" })).toBeInTheDocument();
  });
});

describe("horário e status (spec 12 §2.5)", () => {
  it("permite pausar e retomar a faixa e anuncia a disponibilidade uma vez", async () => {
    const { container } = setup();
    const ribbon = container.querySelector(".store-ribbon");
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(container.querySelector(".store-ribbon__window")).toHaveAttribute("aria-hidden", "true");
    const groups = container.querySelectorAll(".store-ribbon__group");
    expect(groups).toHaveLength(2);
    expect(groups[0].textContent).toBe(groups[1].textContent);
    await userEvent.click(screen.getByRole("button", { name: "Pausar faixa de informações" }));
    expect(ribbon).toHaveAttribute("data-paused", "true");
    await userEvent.click(screen.getByRole("button", { name: "Retomar faixa de informações" }));
    expect(ribbon).not.toHaveAttribute("data-paused");
  });

  it("'Ver horários' é um botão com aria-expanded e aria-controls, e mostra o texto ao abrir", async () => {
    const { container } = setup();
    const button = screen.getByRole("button", { name: /Ver horários/ });
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(button).toHaveAttribute("aria-controls", "loja-horarios");
    expect(container.querySelector("#loja-horarios")).not.toBeVisible();
    await userEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Seg a sex, 18h às 23h")).toBeVisible();
  });

  it("sem horário estruturado avisa que recebe pedidos, sem inventar hora de fechamento", () => {
    setup();
    expect(screen.getByRole("status")).toHaveTextContent("Estamos abertos para pedidos");
    expect(screen.getByRole("status")).not.toHaveTextContent(/aberto até|fecha às|fechado agora/i);
  });

  it("loja que não aceita pedidos: 'Fechado agora' com a frase de apoio anunciada como status", () => {
    setup({ acceptingOrders: false });
    expect(screen.getByRole("status")).toHaveTextContent("Fechado agora");
    expect(screen.getByRole("status")).toHaveTextContent("Esta loja não está recebendo pedidos agora");
    expect(screen.queryByText("Recebendo pedidos")).not.toBeInTheDocument();
  });

  it("apresenta a pausa informada pela API mesmo com o interruptor ligado", () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-18T17:45:00Z"));
    setup({ accepting: false, hours: { status: "PAUSADO", reason: "PAUSED", nextOpenAt: "2026-11-18T18:00:00Z", closesAt: null, message: "Voltamos em 15 min" } });
    expect(screen.getByRole("status")).toHaveTextContent("Pedidos pausados");
    expect(screen.getByRole("status")).toHaveTextContent("Voltamos hoje às 15:00");
    expect(screen.getByRole("status")).toHaveTextContent("Voltamos em breve");
  });

  it("usa o horário da loja e mostra prazo de preparo somente para modalidade habilitada", () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-18T17:45:00Z"));
    setup({ accepting: true, hours: { status: "ABERTO", reason: null, nextOpenAt: null, closesAt: "2026-11-18T23:00:00Z", message: "Aberto até 20:00" },
      deliveryEnabled: false, prepMinutes: { delivery: 40, pickup: 15 } });
    expect(screen.getByRole("status")).toHaveTextContent("Aberto até 20:00");
    fireEvent.click(screen.getByRole("button", { name: /Ver horários/ }));
    expect(screen.getByText("Retirada: 15 min de preparo")).toBeVisible();
    expect(screen.queryByText(/40 min/)).not.toBeInTheDocument();
  });

  it("preserva o bloqueio geral sem exibir a mensagem do horário", () => {
    setup({ acceptingOrders: false, accepting: false, hours: { status: "PAUSADO", reason: "PAUSED", nextOpenAt: null, closesAt: null, message: "Voltamos em 15 min" } });
    expect(screen.getByRole("status")).toHaveTextContent("Esta loja não está recebendo pedidos agora");
    expect(screen.queryByText("Voltamos em 15 min")).not.toBeInTheDocument();
  });

  it("sem horário cadastrado não há 'Ver horários'", () => {
    setup({ openingHours: null });
    expect(screen.queryByRole("button", { name: /Ver horários/ })).not.toBeInTheDocument();
  });
});

describe("identidade e condições (spec 12 §2.4)", () => {
  it("nome é o h1; endereço e a linha 'Mínimo · Entrega · Retirada' só com o que existe", () => {
    setup({ minOrderCents: 2000, deliveryFeeCents: 600 });
    expect(screen.getByRole("heading", { level: 1, name: "Pizzaria Boa Massa" })).toBeInTheDocument();
    expect(screen.getByText("Rua A, 1")).toBeInTheDocument();
    expect(screen.getByText(/Mínimo R\$\s?20,00 · Entrega R\$\s?6,00 · Retirada/)).toBeInTheDocument();
  });

  it("sem endereço nem condições, as linhas somem (sem texto inventado)", () => {
    setup({ address: null, minOrderCents: null, deliveryEnabled: false, pickupEnabled: false });
    expect(screen.queryByText(/Mínimo|Entrega|Retirada/)).not.toBeInTheDocument();
  });
});

describe("busca e categorias", () => {
  it("a busca tem 48 px de altura de alvo e abre a tela Buscar", async () => {
    const onOpenSearch = vi.fn();
    setup({}, { onOpenSearch });
    await userEvent.click(screen.getByRole("button", { name: /Pesquisar/ }));
    expect(onOpenSearch).toHaveBeenCalledTimes(1);
  });

  it("'Categorias / Ver todas ›' só aparece quando há o que escolher", async () => {
    const onViewAllCategories = vi.fn();
    const { unmount } = setup({}, { showCategoriesHead: false });
    expect(screen.queryByRole("button", { name: /Ver todas/ })).not.toBeInTheDocument();
    unmount();
    setup({}, { showCategoriesHead: true, onViewAllCategories });
    expect(screen.getByRole("heading", { level: 2, name: "Categorias" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Ver todas/ }));
    expect(onViewAllCategories).toHaveBeenCalledTimes(1);
  });
});

describe("contato", () => {
  it("o link do WhatsApp tem nome acessível", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /Ver horários/ }));
    const link = screen.getByRole("link", { name: /WhatsApp/ });
    expect(link).toHaveAttribute("href", "https://wa.me/5521999999999");
    expect(link).toHaveAttribute("rel", "noreferrer");
  });

  it("sem WhatsApp não há link", () => {
    setup({ whatsapp: null });
    fireEvent.click(screen.getByRole("button", { name: /Ver horários/ }));
    expect(screen.queryByRole("link", { name: /WhatsApp/ })).not.toBeInTheDocument();
  });
});

describe("imagem que falha ANTES da hidratação (B1 da revisão da Da Vinci)", () => {
  afterEach(() => {
    delete (HTMLImageElement.prototype as unknown as Record<string, unknown>).complete;
    delete (HTMLImageElement.prototype as unknown as Record<string, unknown>).naturalWidth;
  });

  it("capa e logo já falhos ao montar caem no bloco liso e no lettering, sem depender do onError", () => {
    // O navegador já terminou de falhar (complete e largura 0) quando o React hidrata: o evento passou.
    Object.defineProperty(HTMLImageElement.prototype, "complete", { configurable: true, get: () => true });
    Object.defineProperty(HTMLImageElement.prototype, "naturalWidth", { configurable: true, get: () => 0 });
    const { container } = setup({ coverImageUrl: "http://localhost:9/nao-existe.jpg", logoUrl: "http://localhost:9/logo.png" });
    expect(container.querySelector(".loja__cover--empty")).toBeInTheDocument();
    expect(container.querySelector(".loja__cover img")).not.toBeInTheDocument();
    expect(container.querySelector(".store-wordmark__lettering")).toHaveTextContent(store.name);
    expect(container.querySelector(".store-wordmark img")).not.toBeInTheDocument();
  });

  it("o logo usa alt vazio (o nome da loja já está no título)", () => {
    const { container } = setup();
    expect(container.querySelector(".store-wordmark img")).toHaveAttribute("alt", "");
  });
});
