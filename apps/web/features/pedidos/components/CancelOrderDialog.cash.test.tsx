// C5 (auditoria de pedidos): pedido em dinheiro de um caixa JÁ FECHADO. A API pede a confirmação do dono; antes a folha só repetia o erro.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Order } from "@/core/domain/orders";
import type { CancelOutcome } from "../hooks/usePedidos";
import { CancelOrderDialog } from "./CancelOrderDialog";

const order = { id: "o1", code: "0123", type: "BALCAO", status: "CONCLUIDO", customerName: "Ana", totalCents: 6900, items: [], delivererId: null, payment: null } as unknown as Order;

describe("CancelOrderDialog: caixa já fechado (C5)", () => {
  it("pede a confirmação, só envia com a caixa marcada e então manda o aceite junto", async () => {
    const onConfirm = vi
      .fn<(draft: unknown, ack?: boolean) => Promise<CancelOutcome>>()
      .mockResolvedValueOnce({ kind: "needs-cash-ack", message: "Confirme que entende que isso afeta o caixa já fechado." })
      .mockResolvedValueOnce({ kind: "done" });
    const onClose = vi.fn();
    render(<CancelOrderDialog order={order} refund={false} onConfirm={onConfirm} onRetryRefund={vi.fn()} onClose={onClose} />);

    await userEvent.click(screen.getByRole("radio", { name: "Cliente desistiu" }));
    const submit = screen.getByRole("button", { name: /Cancelar/ });
    await userEvent.click(submit);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert")).toHaveTextContent("caixa que já foi fechado");
    expect(onClose).not.toHaveBeenCalled();

    // Sem marcar, não envia de novo.
    await userEvent.click(submit);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(submit).toHaveAttribute("aria-disabled", "true");

    await userEvent.click(screen.getByRole("checkbox", { name: "Entendo que isso altera o caixa já fechado" }));
    await userEvent.click(submit);
    expect(onConfirm).toHaveBeenLastCalledWith(expect.objectContaining({ code: "CLIENTE_DESISTIU" }), true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
