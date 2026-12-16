import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OrderDetail } from "@/core/domain/orderDetail";
import type { Deliverer } from "@/core/domain/orders";
import type { HttpResult } from "@/core/http/HttpClient";
import { PanelServicesProvider, type PanelServices } from "@/core/services/PanelServices";
import { SecurityConfirmProvider } from "@/features/seguranca/SecurityConfirmProvider";
import { errorMessages } from "@meucardapio/shared-types/errors";
import { OrderDetailPanel } from "./OrderDetailPanel";

// Id no formato real da API (cuid): o detalhe recusa qualquer outro formato sem fazer requisição.
const OID = "c" + "0".repeat(23) + "1";

const router = { push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const NOW = Date.parse("2026-11-17T20:00:00.000Z");

const detail = (over: Partial<OrderDetail> = {}): OrderDetail =>
  ({
    id: OID,
    code: "0123",
    type: "DELIVERY",
    status: "EM_PREPARO",
    awaitingPayment: false,
    customerName: "Ana Souza",
    customerPhone: "(11) 91234-5678",
    hasPhone: true,
    address: "Rua das Flores, 10\napto 4\nVila Nova",
    hasAddress: true,
    contactMasked: false,
    notes: "Alergia a amendoim. Sem cebola, por favor.",
    subtotalCents: 9700,
    discountCents: 970,
    deliveryFeeCents: 600,
    tipCents: 200,
    totalCents: 9530,
    paymentMethod: "DINHEIRO",
    changeForCents: 10000,
    delivererId: null,
    deliverer: null,
    printedAt: "2026-11-17T19:03:00.000Z",
    createdAt: "2026-11-17T19:00:00.000Z",
    updatedAt: "2026-11-17T19:20:00.000Z",
    canceledAt: null,
    items: [
      { id: "i1", productName: "Calabresa", quantity: 2, unitPriceCents: 4500, notes: "sem cebola" },
      { id: "i2", productName: "Guaraná 350 ml", quantity: 1, unitPriceCents: 700, notes: null },
    ],
    payment: null,
    allowedTransitions: [{ to: "PRONTO", label: "Marcar pronto", kind: "ADVANCE", primary: true }],
    blocked: [],
    canUndo: false,
    undoUntil: null,
    cancel: null,
    ...over,
  }) as OrderDetail;

const ok = <T,>(data: T): HttpResult<T> => ({ ok: true, data });
const fail = (status: number): HttpResult<never> => ({ ok: false, status, error: "x" });

const deliverers: Deliverer[] = [{ id: "d1", name: "Carlos Lima", phone: null, active: true }];

function setup(get: ReturnType<typeof vi.fn>, over: Partial<React.ComponentProps<typeof OrderDetailPanel>> = {}) {
  const handlers = { onClose: vi.fn(), onAdvance: vi.fn(), onOpenCancel: vi.fn(), onUndo: vi.fn(), onRetryRefund: vi.fn(), onAssignDeliverer: vi.fn() };
  render(
    <PanelServicesProvider services={{ orders: { get } } as unknown as PanelServices}>
      <SecurityConfirmProvider>
        <OrderDetailPanel orderId={OID} listOrder={undefined} refreshKey="a" deliverers={deliverers} nowMs={NOW} busy={false} canRetryRefund desktop {...handlers} {...over} />
      </SecurityConfirmProvider>
    </PanelServicesProvider>,
  );
  return { get, ...handlers };
}

const section = (name: string) => screen.getByRole("region", { name }) as HTMLElement;

beforeEach(() => router.push.mockReset());

describe("OrderDetailPanel: entrega com tudo (UI-D-02, UI-D-03)", () => {
  it("mostra cliente, endereço, observação inteira, itens, valores, pagamento com troco e entregador", async () => {
    setup(vi.fn().mockResolvedValue(ok({ order: detail() })));
    expect(await screen.findByRole("heading", { level: 2, name: "Pedido #0123" })).toBeInTheDocument();
    expect(within(section("Cliente")).getByText("Ana Souza")).toBeInTheDocument();
    expect(within(section("Cliente")).getByText("(11) 91234-5678")).toBeInTheDocument();
    expect(within(section("Entrega")).getByText(/Rua das Flores, 10/)).toBeInTheDocument();
    expect(within(section("Observação do cliente")).getByText("Alergia a amendoim. Sem cebola, por favor.")).toBeInTheDocument();
    const items = within(section("Itens"));
    expect(items.getByText("2× Calabresa")).toBeInTheDocument();
    expect(items.getByText(/R\$\s?90,00/)).toBeInTheDocument(); // 2 × 45,00
    expect(items.getByText("Obs.: sem cebola")).toBeInTheDocument();
    const values = within(section("Valores"));
    expect(values.getByText(/Gorjeta/)).toBeInTheDocument();
    expect(values.getByText(/fora do faturamento/)).toBeInTheDocument();
    expect(values.getByText(/R\$\s?95,30/)).toBeInTheDocument();
    const pagamento = within(section("Pagamento"));
    expect(pagamento.getByText("Cobrar R$ 95,30 em dinheiro")).toBeInTheDocument();
    expect(pagamento.getByText(/Troco para R\$\s?100,00 → levar R\$\s?4,70/)).toBeInTheDocument();
    expect(within(section("Entregador")).getByRole("combobox")).toBeInTheDocument();
  });

  it("observação com alergia aparece INTEIRA, mesmo muito longa (CA-DET-13)", async () => {
    const longo = `Alergia grave a amendoim e castanhas. ${"Sem traços de nozes. ".repeat(30)}`.trim();
    setup(vi.fn().mockResolvedValue(ok({ order: detail({ notes: longo }) })));
    await screen.findByRole("heading", { level: 2, name: "Pedido #0123" });
    expect(within(section("Observação do cliente")).getByText(longo)).toBeInTheDocument();
  });

  it("Ligar e WhatsApp com o telefone certo; WhatsApp abre fora, com texto só 'Pedido #0123' (UI-D-05)", async () => {
    setup(vi.fn().mockResolvedValue(ok({ order: detail() })));
    const ligar = await screen.findByRole("link", { name: "Ligar para Ana Souza" });
    expect(ligar).toHaveAttribute("href", "tel:+5511912345678");
    const whats = screen.getByRole("link", { name: /Abrir o WhatsApp de Ana Souza/ });
    expect(whats.getAttribute("href")).toBe("https://wa.me/5511912345678?text=Pedido%20%230123");
    expect(whats).toHaveAttribute("target", "_blank");
    expect(whats).toHaveAttribute("rel", expect.stringContaining("noopener"));
  });

  it("Copiar endereço copia e anuncia 'Endereço copiado' (UI-D-06)", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    setup(vi.fn().mockResolvedValue(ok({ order: detail() })));
    await userEvent.click(await screen.findByRole("button", { name: "Copiar endereço" }));
    expect(writeText).toHaveBeenCalledWith("Rua das Flores, 10\napto 4\nVila Nova");
    expect(await screen.findByText("Endereço copiado")).toBeInTheDocument();
  });

  it("Abrir no mapa abre fora, só por clique, com o aviso de serviço externo", async () => {
    setup(vi.fn().mockResolvedValue(ok({ order: detail() })));
    const mapa = await screen.findByRole("link", { name: /Abrir o endereço no mapa/ });
    expect(mapa).toHaveAttribute("target", "_blank");
    expect(mapa.getAttribute("href")).toMatch(/^https:\/\/www\.google\.com\/maps\/search\//);
    expect(screen.getByText("Abre um serviço de mapas externo.")).toBeInTheDocument();
  });
});

describe("OrderDetailPanel: tipos de pedido e máscara do servidor (UI-D-04, CA-DET-06)", () => {
  it("retirada: sem bloco de Entrega nem de Entregador", async () => {
    setup(vi.fn().mockResolvedValue(ok({ order: detail({ type: "BALCAO", address: null, hasAddress: false, deliveryFeeCents: 0 }) })));
    await screen.findByRole("heading", { level: 2, name: "Pedido #0123" });
    expect(screen.queryByRole("region", { name: "Entrega" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Entregador" })).not.toBeInTheDocument();
  });

  it("mesa sem telefone: nenhum botão de contato", async () => {
    setup(vi.fn().mockResolvedValue(ok({ order: detail({ type: "MESA", customerPhone: null, hasPhone: false, address: null, hasAddress: false }) })));
    await screen.findByRole("heading", { level: 2, name: "Pedido #0123" });
    expect(screen.queryByRole("link", { name: /Ligar|WhatsApp/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Entrega" })).not.toBeInTheDocument();
  });

  it("contato mascarado pelo servidor: mostra o que veio, sem Ligar/WhatsApp, e diz para pedir ao dono", async () => {
    setup(vi.fn().mockResolvedValue(ok({ order: detail({ customerPhone: "*******5678", contactMasked: true, address: null, hasAddress: true }) })));
    await screen.findByRole("heading", { level: 2, name: "Pedido #0123" });
    expect(screen.getByText("*******5678")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Ligar|WhatsApp/ })).not.toBeInTheDocument();
    expect(screen.getByText("Contato protegido. Peça ao dono para ver o número.")).toBeInTheDocument();
    expect(screen.getByText("Endereço protegido. Peça ao dono para ver.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Copiar endereço" })).not.toBeInTheDocument();
  });

  const unavailable = () => detail({ customerPhone: "*******5678", contactMasked: true, address: null, hasAddress: true, contactUnavailable: "AUDIT_UNAVAILABLE" });
  const banner = () => screen.getByText(/Contato indisponível agora\. Tente de novo\./).closest(".pedido-detalhe__alert") as HTMLElement;

  it("UI-D-19 falha fechada (contactUnavailable): faixa em role=status, 'Endereço indisponível agora.', sem contato, e MANTÉM o resto do pedido", async () => {
    setup(vi.fn().mockResolvedValue(ok({ order: unavailable() })));
    await screen.findByText(/Contato indisponível agora\. Tente de novo\./);
    expect(within(banner()).getByRole("button", { name: "Tentar de novo" })).toBeInTheDocument();
    expect(banner()).toHaveAttribute("role", "status");
    expect(screen.getByText("Endereço indisponível agora.")).toBeInTheDocument();
    // o resto do pedido segue na tela
    expect(within(section("Itens")).getByText("2× Calabresa")).toBeInTheDocument();
    expect(within(section("Pagamento")).getByText("Cobrar R$ 95,30 em dinheiro")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Marcar pronto" })).toBeInTheDocument();
    // sem contato e sem "peça ao dono" (não é questão de papel); o código de erro nunca aparece
    expect(screen.queryByRole("link", { name: /Ligar|WhatsApp/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Copiar endereço/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /mapa/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/Peça ao dono/)).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/AUDIT_UNAVAILABLE/);
  });

  it("UI-D-20 'Tentar de novo' com sucesso: 'Tentando…' sem sair do botão, depois o contato aparece, o foco vai ao título Cliente e anuncia 'Contato carregado.'", async () => {
    let release: (value: HttpResult<{ order: OrderDetail }>) => void = () => {};
    const get = vi
      .fn()
      .mockResolvedValueOnce(ok({ order: unavailable() }))
      .mockReturnValueOnce(new Promise((resolve) => (release = resolve)));
    setup(get);
    await screen.findByText(/Contato indisponível agora\. Tente de novo\./);
    const button = within(banner()).getByRole("button", { name: "Tentar de novo" });
    button.focus();
    await userEvent.click(button);
    const trying = await screen.findByRole("button", { name: "Tentando…" });
    expect(trying).toHaveAttribute("aria-disabled", "true");
    expect(trying).toHaveFocus();
    // tocar de novo enquanto busca não dispara outra busca
    await userEvent.click(trying);
    expect(get).toHaveBeenCalledTimes(2);
    release(ok({ order: detail() }));
    expect(await screen.findByRole("link", { name: "Ligar para Ana Souza" })).toBeInTheDocument();
    expect(screen.queryByText(/Contato indisponível/)).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("heading", { level: 3, name: "Cliente" })).toHaveFocus());
    expect(screen.getByText("Contato carregado.")).toBeInTheDocument();
  });

  it("UI-D-21 falha repetida: a faixa permanece, o foco volta ao botão e não há laço automático", async () => {
    const get = vi.fn().mockResolvedValue(ok({ order: unavailable() }));
    setup(get);
    await screen.findByText(/Contato indisponível agora\. Tente de novo\./);
    await userEvent.click(within(banner()).getByRole("button", { name: "Tentar de novo" }));
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    const again = await screen.findByRole("button", { name: "Tentar de novo" });
    await waitFor(() => expect(again).toHaveFocus());
    expect(screen.getByText(/Contato indisponível agora\. Tente de novo\./)).toBeInTheDocument();
    expect(screen.queryByText("Contato carregado.")).not.toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("pedido cancelado mostra quem, quando, o motivo interno e a frase que o cliente viu, em linhas separadas (CA-DET-11)", async () => {
    const cancelled = detail({
      status: "CANCELADO",
      allowedTransitions: [],
      cancel: { reasonCode: "ITEM_EM_FALTA", reasonText: null, customerMessage: "Item indisponível no momento.", at: "2026-11-17T19:30:00.000Z", by: "OWNER" },
    });
    setup(vi.fn().mockResolvedValue(ok({ order: cancelled })));
    const cancel = within(await screen.findByRole("region", { name: "Cancelamento" }));
    expect(cancel.getByText(/Pelo dono às 16:30/)).toBeInTheDocument();
    expect(cancel.getByText("Motivo (só a loja vê): Item em falta")).toBeInTheDocument();
    expect(cancel.getByText("O cliente viu: “Item indisponível no momento.”")).toBeInTheDocument();
  });

  it("não vaza id do provedor, token nem e-mail em lugar nenhum da tela (UI-D-11)", async () => {
    const dirty = { ...detail({ payment: { status: "APROVADO", amountCents: 9530, expiresAt: null, refundPending: false, reconcileRequired: false }, paymentMethod: "PIX" }), providerPaymentId: "mp_998877", payerEmail: "pagador@mp.com" };
    setup(vi.fn().mockResolvedValue(ok({ order: dirty })));
    await screen.findByRole("heading", { level: 2, name: "Pedido #0123" });
    expect(document.body.textContent).not.toMatch(/mp_998877|pagador@mp\.com/);
    expect(screen.getByText("Pago online (PIX)")).toBeInTheDocument();
  });
});

describe("OrderDetailPanel: pagamento com divergência (P5 da auditoria de exceções)", () => {
  it("reconcileRequired mostra 'Pagamento para conferir'; sem ele, nada", async () => {
    const pay = (reconcileRequired: boolean) => ({ status: "APROVADO", amountCents: 9530, expiresAt: null, refundPending: false, reconcileRequired });
    setup(vi.fn().mockResolvedValue(ok({ order: detail({ payment: pay(true), paymentMethod: "PIX" } as Partial<OrderDetail>) })));
    const notice = await screen.findByText("Pagamento para conferir");
    expect(notice.closest("[role=status]")).toHaveTextContent("Confira no app do provedor e com o cliente");
  });

  it("pagamento sem divergência não mostra o aviso", async () => {
    setup(vi.fn().mockResolvedValue(ok({ order: detail({ payment: { status: "APROVADO", amountCents: 9530, expiresAt: null, refundPending: false, reconcileRequired: false }, paymentMethod: "PIX" } as Partial<OrderDetail>) })));
    await screen.findByRole("heading", { level: 2, name: "Pedido #0123" });
    expect(screen.queryByText("Pagamento para conferir")).not.toBeInTheDocument();
  });
});

describe("OrderDetailPanel: histórico do pedido (P1 da auditoria de exceções)", () => {
  const entry = (over: Record<string, unknown>) => ({ at: "2026-11-17T19:00:00.000Z", status: "PENDENTE", kind: "ADVANCE", source: "SYSTEM", by: null, byRole: null, reasonCode: null, reasonText: null, ...over });
  it("mostra cada mudança com hora, o que foi, quem fez (nome e papel, ou só o papel) e o motivo", async () => {
    const timeline = [
      entry({}),
      entry({ at: "2026-11-17T19:02:00.000Z", status: "CONFIRMADO", source: "PANEL", by: "Rafa", byRole: "STAFF" }),
      entry({ at: "2026-11-17T19:05:00.000Z", status: "PENDENTE", kind: "UNDO", source: "PANEL", byRole: "OWNER", reasonCode: "OUTRO", reasonText: "cliente pediu para esperar" }),
      entry({ at: "2026-11-18T13:10:00.000Z", status: "CANCELADO", kind: "CANCEL", source: "PANEL", byRole: "OWNER", reasonCode: "ITEM_EM_FALTA" }),
    ];
    setup(vi.fn().mockResolvedValue(ok({ order: detail({ timeline } as Partial<OrderDetail>) })));
    const history = within(await screen.findByRole("region", { name: "Histórico do pedido" }));
    const rows = history.getAllByRole("listitem").map((li) => li.textContent);
    expect(rows).toEqual([
      "16:00Pedido recebido · Sistema",
      "16:02Confirmado · Rafa (equipe)",
      "16:05Desfeito: voltou para Pendente · DonoMotivo: Outro · cliente pediu para esperar",
      "18/11, 10:10Cancelado · DonoMotivo: Item em falta",
    ]);
  });

  it("API antiga sem histórico: a seção não aparece", async () => {
    setup(vi.fn().mockResolvedValue(ok({ order: detail() })));
    await screen.findByRole("heading", { level: 2, name: "Pedido #0123" });
    expect(screen.queryByRole("region", { name: "Histórico do pedido" })).not.toBeInTheDocument();
  });
});

describe("OrderDetailPanel: ações do servidor (UI-D-14)", () => {
  it("o rodapé mostra o botão principal vindo de allowedTransitions e ele avança o pedido", async () => {
    const { onAdvance } = setup(vi.fn().mockResolvedValue(ok({ order: detail() })));
    await userEvent.click(await screen.findByRole("button", { name: "Marcar pronto" }));
    expect(onAdvance).toHaveBeenCalledTimes(1);
  });

  it("escolher o entregador chama a atribuição", async () => {
    const { onAssignDeliverer } = setup(vi.fn().mockResolvedValue(ok({ order: detail() })));
    await userEvent.selectOptions(await screen.findByRole("combobox"), "d1");
    expect(onAssignDeliverer).toHaveBeenCalledWith(expect.objectContaining({ id: OID }), "d1");
  });
});

describe("OrderDetailPanel: estados de tela (spec 11 §6)", () => {
  it("carregando: título do que o quadro já sabe e 'Carregando pedido…' (não vazio)", () => {
    setup(vi.fn().mockReturnValue(new Promise(() => {})), { listOrder: { code: "0123" } as never });
    expect(screen.getByRole("heading", { level: 2, name: "Pedido #0123" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Carregando pedido…");
    expect(screen.queryByRole("button", { name: "Marcar pronto" })).not.toBeInTheDocument();
  });

  // Parecer de segurança R1 (Nightingale): o id de ?pedido= vem da URL e pode ter sido montado por outra pessoa.
  it.each([["../auth/me"], ["x?code=1"], ["..%2F..%2Fauth%2Fme"], ["o1"], ["C" + "0".repeat(24)], ["c" + "0".repeat(24) + "/transition"]])(
    "id fora do formato da API (%j): 'Pedido não encontrado.' SEM nenhuma requisição",
    async (badId) => {
      const { get } = setup(vi.fn().mockResolvedValue(ok({ order: detail() })), { orderId: badId });
      expect(await screen.findByRole("alert")).toHaveTextContent("Pedido não encontrado.");
      expect(get).not.toHaveBeenCalled();
      expect(router.push).not.toHaveBeenCalled();
    },
  );

  it("id no formato da API faz a requisição normalmente", async () => {
    const { get } = setup(vi.fn().mockResolvedValue(ok({ order: detail() })));
    await screen.findByRole("heading", { level: 2, name: "Pedido #0123" });
    expect(get).toHaveBeenCalledWith(OID);
  });

  it("pedido inexistente ou de outra loja (404): a mesma frase 'Pedido não encontrado.'", async () => {
    setup(vi.fn().mockResolvedValue(fail(404)));
    expect(await screen.findByRole("alert")).toHaveTextContent("Pedido não encontrado.");
  });

  it("erro de rede: alerta com 'Tentar de novo' que busca outra vez", async () => {
    const get = vi.fn().mockResolvedValueOnce(fail(500)).mockResolvedValueOnce(ok({ order: detail() }));
    setup(get);
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível abrir o pedido.");
    await userEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByRole("heading", { level: 2, name: "Pedido #0123" })).toBeInTheDocument();
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("falha ao recarregar com o pedido já na tela: mantém o pedido e avisa", async () => {
    const get = vi.fn().mockResolvedValueOnce(ok({ order: detail() })).mockResolvedValueOnce(fail(500));
    const { rerender } = (() => {
      const handlers = { onClose: vi.fn(), onAdvance: vi.fn(), onOpenCancel: vi.fn(), onUndo: vi.fn(), onRetryRefund: vi.fn(), onAssignDeliverer: vi.fn() };
      const ui = (key: string) => (
        <PanelServicesProvider services={{ orders: { get } } as unknown as PanelServices}>
          <OrderDetailPanel orderId={OID} listOrder={undefined} refreshKey={key} deliverers={deliverers} nowMs={NOW} busy={false} canRetryRefund desktop {...handlers} />
        </PanelServicesProvider>
      );
      return render(ui("a")) && { rerender: (key: string) => render(ui(key)) };
    })();
    await screen.findAllByRole("heading", { level: 2, name: "Pedido #0123" });
    rerender("b");
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    expect((await screen.findAllByRole("alert"))[0]).toHaveTextContent("Não foi possível abrir o pedido.");
  });

  it("mudou no quadro (refreshKey novo): recarrega o detalhe sozinho", async () => {
    const get = vi.fn().mockResolvedValue(ok({ order: detail() }));
    const handlers = { onClose: vi.fn(), onAdvance: vi.fn(), onOpenCancel: vi.fn(), onUndo: vi.fn(), onRetryRefund: vi.fn(), onAssignDeliverer: vi.fn() };
    const services = { orders: { get } } as unknown as PanelServices;
    const view = (key: string) => (
      <PanelServicesProvider services={services}>
        <OrderDetailPanel orderId={OID} listOrder={undefined} refreshKey={key} deliverers={deliverers} nowMs={NOW} busy={false} canRetryRefund desktop {...handlers} />
      </PanelServicesProvider>
    );
    const { rerender } = render(view("a"));
    await screen.findByRole("heading", { level: 2, name: "Pedido #0123" });
    rerender(view("b"));
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
  });
});

describe("OrderDetailPanel: teclado e foco (UI-D-15)", () => {
  it("desktop: o foco entra no título e Esc fecha", async () => {
    const { onClose } = setup(vi.fn().mockResolvedValue(ok({ order: detail() })));
    const title = await screen.findByRole("heading", { level: 2, name: "Pedido #0123" });
    expect(title).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("desktop: é um painel (aside) NÃO modal, com nome do pedido", async () => {
    setup(vi.fn().mockResolvedValue(ok({ order: detail() })));
    await screen.findByRole("heading", { level: 2, name: "Pedido #0123" });
    expect(screen.getByRole("complementary", { name: "Detalhe do pedido 0123" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("desktop: com outra janela aberta por cima (cancelar), o Esc NÃO fecha o painel", async () => {
    const { onClose } = setup(vi.fn().mockResolvedValue(ok({ order: detail() })));
    await screen.findByRole("heading", { level: 2, name: "Pedido #0123" });
    const overlay = document.createElement("div");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    document.body.appendChild(overlay);
    await userEvent.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    overlay.remove();
  });

  it("celular/tablet: é um diálogo modal e o botão Fechar tem 44 px de nome acessível", async () => {
    const { onClose } = setup(vi.fn().mockResolvedValue(ok({ order: detail() })), { desktop: false });
    await screen.findAllByRole("heading", { level: 2, name: "Pedido #0123" });
    expect(screen.getByRole("dialog")).toHaveAttribute("aria-modal", "true");
    await userEvent.click(screen.getByRole("button", { name: "Fechar detalhe do pedido" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

// P6 (auditoria de exceções, D6): cancelar UM item e acrescentar itens. O servidor diz quem pode (`itemEdit`); a tela só mostra.
describe("OrderDetailPanel: cancelar item e acrescentar (P6)", () => {
  const editable = (over: Partial<OrderDetail> = {}) =>
    detail({
      itemEdit: { block: null, canCancel: true, canAdd: true },
      items: [
        { id: "i1", productName: "Calabresa", quantity: 2, unitPriceCents: 4500, notes: null },
        { id: "i2", productName: "Guaraná 350 ml", quantity: 1, unitPriceCents: 700, notes: null, addedAt: "2026-11-17T19:10:00.000Z" },
        { id: "i3", productName: "Batata", quantity: 1, unitPriceCents: 1500, notes: null, canceled: { at: "2026-11-17T19:05:00.000Z", by: "Ana", reasonCode: "ITEM_EM_FALTA", reasonText: null, stockWasted: true } },
      ],
      ...over,
    });

  function mount(get: ReturnType<typeof vi.fn>, cancelItem = vi.fn()) {
    render(
      <PanelServicesProvider services={{ orders: { get, cancelItem } } as unknown as PanelServices}>
        <SecurityConfirmProvider>
          <OrderDetailPanel orderId={OID} listOrder={undefined} refreshKey="a" deliverers={deliverers} nowMs={NOW} busy={false} canRetryRefund desktop
            onClose={vi.fn()} onAdvance={vi.fn()} onOpenCancel={vi.fn()} onUndo={vi.fn()} onRetryRefund={vi.fn()} onAssignDeliverer={vi.fn()} />
        </SecurityConfirmProvider>
      </PanelServicesProvider>,
    );
    return { get, cancelItem };
  }

  it("item cancelado fica riscado com quem, motivo e desperdício; acrescentado mostra a hora; botões só nos itens ativos", async () => {
    mount(vi.fn().mockResolvedValue(ok({ order: editable() })));
    await screen.findByRole("heading", { level: 2, name: "Pedido #0123" });
    const items = section("Itens");
    const batata = within(items).getByText(/1× Batata/).closest("li")!;
    expect(batata).toHaveClass("is-canceled");
    expect(within(batata).getByText("Item cancelado:", { exact: false })).toBeInTheDocument();
    expect(within(batata).getByText(/^Cancelado por Ana às \d{2}:\d{2} · Item em falta · desperdício$/)).toBeInTheDocument();
    expect(within(batata).queryByRole("button", { name: /Cancelar item/ })).toBeNull();
    const guarana = within(items).getByText(/1× Guaraná/).closest("li")!;
    expect(within(guarana).getByText(/^Acrescentado às \d{2}:\d{2}$/)).toBeInTheDocument();
    expect(within(items).getAllByRole("button", { name: /Cancelar item/ })).toHaveLength(2);
    expect(within(items).getByRole("link", { name: "Acrescentar item" })).toHaveAttribute("href", `/dashboard/pedidos/novo?acrescentar=${OID}`);
  });

  it("com um só item ativo não há 'Cancelar item' (o último = cancelar o pedido)", async () => {
    mount(vi.fn().mockResolvedValue(ok({ order: editable({ items: [editable().items[0], editable().items[2]] }) })));
    await screen.findByRole("heading", { level: 2, name: "Pedido #0123" });
    expect(within(section("Itens")).queryByRole("button", { name: /Cancelar item/ })).toBeNull();
  });

  it("bloqueado: mostra o porquê do catálogo de erros e nenhum botão; pedido encerrado não mostra aviso", async () => {
    mount(vi.fn().mockResolvedValue(ok({ order: editable({ itemEdit: { block: "ITEM_EDIT_COUPON", canCancel: false, canAdd: false } }) })));
    await screen.findByRole("heading", { level: 2, name: "Pedido #0123" });
    const items = within(section("Itens"));
    expect(items.getByText(errorMessages.ITEM_EDIT_COUPON.message)).toBeInTheDocument();
    expect(items.queryByRole("button", { name: /Cancelar item/ })).toBeNull();
    expect(items.queryByRole("link", { name: "Acrescentar item" })).toBeNull();
  });

  it("cancela um item em preparo marcando 'já foi feito': manda motivo e desperdício, fecha e recarrega o detalhe", async () => {
    const get = vi.fn().mockResolvedValue(ok({ order: editable() }));
    const cancelItem = vi.fn().mockResolvedValue(ok({ order: editable() }));
    mount(get, cancelItem);
    await screen.findByRole("heading", { level: 2, name: "Pedido #0123" });
    await userEvent.click(within(section("Itens")).getByRole("button", { name: "Cancelar item Calabresa" }));
    const sheet = await screen.findByRole("dialog", { name: "Cancelar item do pedido #0123" });
    expect(within(sheet).getByText(/2× Calabresa/)).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole("radio", { name: "Cliente desistiu" }));
    await userEvent.click(within(sheet).getByRole("checkbox", { name: /já\s+foi feito/ }));
    await userEvent.click(within(sheet).getByRole("button", { name: "Cancelar item" }));
    await waitFor(() => expect(cancelItem).toHaveBeenCalledWith(OID, "i1", { reason: { code: "CLIENTE_DESISTIU" }, stockWasted: true }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Cancelar item do pedido #0123" })).toBeNull());
    await waitFor(() => expect(get.mock.calls.length).toBeGreaterThan(1));
  });

  it("recusado pelo servidor: a folha fica aberta com o texto do erro", async () => {
    const cancelItem = vi.fn().mockResolvedValue({ ok: false, status: 409, error: errorMessages.ITEM_EDIT_PAID.message, code: "ITEM_EDIT_PAID" });
    mount(vi.fn().mockResolvedValue(ok({ order: editable({ status: "CONFIRMADO" }) })), cancelItem);
    await screen.findByRole("heading", { level: 2, name: "Pedido #0123" });
    await userEvent.click(within(section("Itens")).getByRole("button", { name: "Cancelar item Calabresa" }));
    const sheet = await screen.findByRole("dialog", { name: "Cancelar item do pedido #0123" });
    expect(within(sheet).queryByRole("checkbox")).toBeNull(); // confirmado: ainda não foi feito
    await userEvent.click(within(sheet).getByRole("radio", { name: "Item em falta" }));
    await userEvent.click(within(sheet).getByRole("button", { name: "Cancelar item" }));
    expect(await within(sheet).findByRole("alert")).toHaveTextContent(errorMessages.ITEM_EDIT_PAID.message);
  });
});
