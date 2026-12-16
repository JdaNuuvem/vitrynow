import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OrderTimelineEntry } from "@meucardapio/shared-types";
import type { OrderDetail } from "@/core/domain/orderDetail";
import { timelineLines } from "./OrderTimeline";

const post = vi.fn();
vi.mock("@/core/http/FetchHttpClient", () => ({ FetchHttpClient: class { post = post; } }));

const { RemakeAction, remadeText, remakeWastedByDefault, validateRemake } = await import("./RemakeAction");

const detail = (over: Partial<OrderDetail> = {}) =>
  ({
    id: "o1",
    code: "0042",
    status: "CONCLUIDO",
    items: [
      { id: "i1", productName: "Pastel", quantity: 1, unitPriceCents: 1200, notes: null },
      { id: "i2", productName: "Suco", quantity: 2, unitPriceCents: 800, notes: null },
      { id: "i3", productName: "Coxinha", quantity: 1, unitPriceCents: 900, notes: null, canceled: { at: "2026-12-15T12:00:00Z", by: "Ana", reasonCode: "ITEM_EM_FALTA", reasonText: null, stockWasted: false } },
    ],
    canRemake: true,
    ...over,
  }) as unknown as OrderDetail;

describe("P10: refazer prato de mesa", () => {
  beforeEach(() => post.mockReset());

  it("só aparece quando o servidor deixa (canRemake)", () => {
    const { container } = render(<RemakeAction order={detail({ canRemake: false })} onRemade={vi.fn()} />);
    expect(container.innerHTML).toBe("");
    render(<RemakeAction order={detail({ canRemake: undefined })} onRemade={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Refazer prato" })).toBeNull();
  });

  it("escolhe os pratos (sem os cancelados) e o motivo; 'devolveu' já marca o prato perdido; manda para o servidor", async () => {
    post.mockResolvedValue({ ok: true, data: { remake: { items: "2× Suco", kitchenTicket: true, kitchenNotice: false, stockWasted: true } } });
    const onRemade = vi.fn();
    render(<RemakeAction order={detail()} onRemade={onRemade} />);
    fireEvent.click(screen.getByRole("button", { name: "Refazer prato" }));
    expect(screen.queryByLabelText(/Coxinha/)).toBeNull();
    const submit = screen.getByRole("button", { name: "Mandar refazer" });
    fireEvent.click(submit);
    expect(screen.getByText("Escolha o que refazer para continuar")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("2× Suco"));
    expect(screen.getByText("Escolha um motivo para continuar")).toBeTruthy();
    const perdido = screen.getByLabelText(/O prato feito se perdeu/) as HTMLInputElement;
    expect(perdido.checked).toBe(false);
    fireEvent.click(screen.getByLabelText("O cliente devolveu"));
    expect(perdido.checked).toBe(true);
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(submit);
    await waitFor(() => expect(onRemade).toHaveBeenCalled());
    expect(post).toHaveBeenCalledWith("/api/orders/o1/remake", { itemIds: ["i2"], reason: { code: "VOLTOU" }, stockWasted: true });
    expect(screen.getByRole("status").textContent).toBe("Voltou para a cozinha: 2× Suco. A cozinha recebe o tíquete REFAZER. Os insumos do prato perdido entraram como desperdício.");
  });

  it("'Outro' pede texto; erro do servidor fica na folha", async () => {
    post.mockResolvedValue({ ok: false, status: 409, error: "Só prato pronto ou entregue, de mesa ainda não recebida, volta para refazer." });
    const onRemade = vi.fn();
    render(<RemakeAction order={detail({ items: [{ id: "i1", productName: "Pastel", quantity: 1, unitPriceCents: 1200, notes: null }] } as Partial<OrderDetail>)} onRemade={onRemade} />);
    fireEvent.click(screen.getByRole("button", { name: "Refazer prato" }));
    expect((screen.getByLabelText("1× Pastel") as HTMLInputElement).checked).toBe(true); // um prato só: já vem marcado
    fireEvent.click(screen.getByLabelText("Outro"));
    expect(screen.getByText("Escreva o motivo para continuar")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Escreva o motivo/), { target: { value: " caiu no chão " } });
    fireEvent.click(screen.getByRole("button", { name: "Mandar refazer" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Só prato pronto ou entregue, de mesa ainda não recebida, volta para refazer.");
    expect(post).toHaveBeenCalledWith("/api/orders/o1/remake", { itemIds: ["i1"], reason: { code: "OUTRO", text: "caiu no chão" } });
    expect(onRemade).not.toHaveBeenCalled();
  });

  it("regras e textos", () => {
    expect([remakeWastedByDefault("PRATO_FALTOU"), remakeWastedByDefault("MESA_ERRADA"), remakeWastedByDefault("VOLTOU"), remakeWastedByDefault("OUTRO")]).toEqual([false, true, true, false]);
    expect(validateRemake(["i1"], "OUTRO", "  ")).toEqual({ ok: false, hint: "Escreva o motivo para continuar" });
    expect(validateRemake(["i1"], "PRATO_FALTOU", "")).toEqual({ ok: true });
    expect(remadeText({ items: "1× Pastel", kitchenTicket: false, kitchenNotice: true, stockWasted: false })).toBe("Voltou para a cozinha: 1× Pastel. Avise a cozinha para refazer.");
    expect(remadeText({ items: "1× Pastel", kitchenTicket: false, kitchenNotice: false, stockWasted: false })).toBe("Voltou para a cozinha: 1× Pastel. A cozinha vê REFAZER no Modo cozinha.");
  });

  it("linha do tempo do pedido: o que foi refeito e o motivo", () => {
    const entry: OrderTimelineEntry = { at: "2026-12-15T12:00:00Z", status: "EM_PREPARO", kind: "REMAKE", source: "PANEL", by: "Caio", byRole: "STAFF", reasonCode: "MESA_ERRADA", reasonText: null, item: "1× Pastel" };
    const [line] = timelineLines([entry], (iso) => iso.slice(11, 16));
    expect([line.what, line.who, line.reason, line.tone]).toEqual(["Refazer: 1× Pastel", "Caio (equipe)", "Foi para a mesa errada", "undo"]);
  });
});
