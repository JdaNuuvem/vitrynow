import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { HistoryResponse, HistoryRow } from "@/core/domain/orderHistory";
import { CurrentOrdersCard } from "./CurrentOrdersCard";

vi.mock("@/features/shell/useStoreTimezone", () => ({ useStoreTimezone: () => "America/Sao_Paulo" }));

const row = (over: Partial<HistoryRow>): HistoryRow => ({
  id: "o1",
  code: "#0002",
  createdAt: "2026-12-16T16:15:00.000Z",
  customerName: null,
  customerPhone: null,
  hasPhone: false,
  type: "MESA",
  totalCents: 7397,
  status: "CONFIRMADO",
  display: "ABERTO",
  paymentMethod: null,
  paymentStatus: null,
  refundPending: false,
  notPrinted: false,
  ...over,
});

const data = (rows: HistoryRow[]): HistoryResponse => ({ rows, total: rows.length, nextCursor: null, period: null, timezone: "America/Sao_Paulo" });

describe("CurrentOrdersCard: fila do Início", () => {
  it("mostra o nome da mesa no pedido de mesa, como o quadro de Pedidos", () => {
    render(<CurrentOrdersCard title="Em andamento" error={null} hidden={false} data={data([row({ tableLabel: "Mesa 1" })])} />);
    expect(screen.getByText("#0002 · Mesa 1")).toBeInTheDocument();
  });

  it("sem o nome da mesa (API antiga), continua dizendo o tipo", () => {
    render(<CurrentOrdersCard title="Em andamento" error={null} hidden={false} data={data([row({ tableLabel: null }), row({ id: "o2", code: "#0003", type: "BALCAO" })])} />);
    expect(screen.getByText("#0002 · Mesa")).toBeInTheDocument();
    expect(screen.getByText(/^#0003 · /)).not.toHaveTextContent("Mesa");
  });
});
