import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OrderCancelRequestView } from "@meucardapio/shared-types";
import type { AllowedTransition, BlockedReasonCode, Order } from "@/core/domain/orders";
import { CancelRequestBox } from "./CancelRequestBox";
import { CancelRequestDialog } from "../components/CancelRequestDialog";

const answerCancelRequest = vi.fn();
const rejectCancelRequest = vi.fn();
vi.mock("@/core/services/PanelServices", () => ({ usePanelServices: () => ({ orders: { answerCancelRequest, rejectCancelRequest } }) }));
vi.mock("@/features/shell/useStoreTimezone", () => ({ useStoreTimezone: () => "America/Sao_Paulo" }));

// P7 (auditoria de exceções): o bloco do detalhe e a folha de pedir.
const request: OrderCancelRequestView = { id: "r1", at: "2026-12-15T15:05:00Z", by: "Ana", reasonCode: "CLIENTE_DESISTIU", reasonText: null, kitchenAnswer: "PREPARADO", kitchenAnsweredAt: "2026-12-15T15:06:00Z" };
const cancel: AllowedTransition = { to: "CANCELADO", label: "Cancelar", kind: "CANCEL", requires: { reason: true } };
const order = (over: Partial<Order> = {}): Order => ({
  id: "o1", code: "0042", type: "BALCAO", status: "EM_PREPARO", customerName: "Bia", totalCents: 3000, items: [], delivererId: null, payment: null,
  cancelRequest: request, ...over,
});

beforeEach(() => {
  answerCancelRequest.mockReset();
  rejectCancelRequest.mockReset();
});

describe("CancelRequestBox (detalhe)", () => {
  it("quem não decide vê o pedido, a resposta da cozinha e que o dono ou o gerente decide; sem Cancelar/Recusar", () => {
    render(<CancelRequestBox order={order({ blocked: [{ to: "CANCELADO", reason: "CANCEL_AFTER_PREP_OWNER_ONLY" as BlockedReasonCode }] })} onOpenCancel={vi.fn()} onChanged={vi.fn()} />);
    expect(screen.getByText("Ana pediu às 12:05. Motivo: Cliente desistiu.")).toBeInTheDocument();
    expect(screen.getByText("Cozinha: Já preparado")).toBeInTheDocument();
    expect(screen.getByText("O dono ou o gerente decide se cancela.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Recusar" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancelar o pedido" })).not.toBeInTheDocument();
  });

  it("quem decide: 'Cancelar o pedido' abre a folha normal com a ação do servidor", async () => {
    const onOpenCancel = vi.fn();
    const target = order({ allowedTransitions: [cancel], canDecideCancelRequest: true });
    render(<CancelRequestBox order={target} onOpenCancel={onOpenCancel} onChanged={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Cancelar o pedido" }));
    expect(onOpenCancel).toHaveBeenCalledWith(target, expect.objectContaining({ to: "CANCELADO", kind: "CANCEL", disabledReason: null }));
  });

  it("gerente em pedido pago: não cancela (o motivo aparece), mas pode recusar com motivo", async () => {
    const onChanged = vi.fn();
    rejectCancelRequest.mockResolvedValue({ ok: true, data: { order: {} } });
    render(
      <CancelRequestBox
        order={order({ canDecideCancelRequest: true, blocked: [{ to: "CANCELADO", reason: "REFUND_REQUIRES_OWNER" as BlockedReasonCode }] })}
        onOpenCancel={vi.fn()}
        onChanged={onChanged}
      />,
    );
    expect(screen.getByText("Só o dono pode cancelar pedido pago.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancelar o pedido" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Recusar" }));
    await userEvent.click(screen.getByRole("button", { name: "Recusar o pedido de cancelamento" }));
    expect(rejectCancelRequest).not.toHaveBeenCalled(); // sem motivo não envia
    expect(screen.getByText("Escreva o motivo da recusa para continuar")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Por que o pedido segue? (quem pediu vê)"), "  Já está saindo  ");
    await userEvent.click(screen.getByRole("button", { name: "Recusar o pedido de cancelamento" }));
    expect(rejectCancelRequest).toHaveBeenCalledWith("o1", "Já está saindo");
    expect(onChanged).toHaveBeenCalled();
  });

  it("resposta da cozinha pelo detalhe; erro do servidor aparece em texto", async () => {
    answerCancelRequest.mockResolvedValue({ ok: false, status: 409, error: "Não há pedido de cancelamento em aberto neste pedido.", code: "CANCEL_REQUEST_NOT_FOUND" });
    render(<CancelRequestBox order={order({ cancelRequest: { ...request, kitchenAnswer: null, kitchenAnsweredAt: null } })} onOpenCancel={vi.fn()} onChanged={vi.fn()} />);
    expect(screen.getByText("Cozinha: A cozinha ainda não respondeu.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Ainda não começou" }));
    expect(answerCancelRequest).toHaveBeenCalledWith("o1", "NAO_COMECEI");
    expect(await screen.findByRole("alert")).toHaveTextContent("Não há pedido de cancelamento em aberto neste pedido.");
  });
});

describe("CancelRequestDialog (pedir)", () => {
  it("só envia com motivo; nota em Outro; fecha quando deu certo", async () => {
    const onConfirm = vi.fn(async () => null);
    const onClose = vi.fn();
    render(<CancelRequestDialog order={order({ cancelRequest: null })} onConfirm={onConfirm} onClose={onClose} />);
    expect(screen.getByRole("heading", { name: "Pedir cancelamento #0042" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Pedir cancelamento" }));
    expect(onConfirm).not.toHaveBeenCalled();
    await userEvent.click(screen.getByLabelText("Outro"));
    await userEvent.type(screen.getByLabelText("Escreva o motivo (só a loja vê)"), "Foi embora");
    await userEvent.click(screen.getByRole("button", { name: "Pedir cancelamento" }));
    expect(onConfirm).toHaveBeenCalledWith({ code: "OUTRO", text: "Foi embora" });
    expect(onClose).toHaveBeenCalled();
  });

  it("erro (já pediram): a folha fica aberta com o texto", async () => {
    const onClose = vi.fn();
    render(<CancelRequestDialog order={order({ cancelRequest: null })} onConfirm={async () => "Já pediram o cancelamento deste pedido."} onClose={onClose} />);
    await userEvent.click(screen.getByLabelText("Cliente desistiu"));
    await userEvent.click(screen.getByRole("button", { name: "Pedir cancelamento" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Já pediram o cancelamento deste pedido.");
    expect(onClose).not.toHaveBeenCalled();
  });
});
