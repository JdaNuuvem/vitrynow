import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { OrderTypesCard } from "./OrderTypesCard";

describe("Vendas por modalidade", () => {
  it("conta fechamentos de mesa como vendas e ajusta o rótulo ao total", () => {
    const card = (table: number) => (
      <OrderTypesCard period="today" orderTypes={{ delivery: 0, table, pickup: 0 }} />
    );
    const { rerender } = render(card(1));
    expect(screen.getByRole("heading", { name: "Vendas por modalidade" })).toBeInTheDocument();
    expect(screen.getByText("venda")).toBeInTheDocument();
    rerender(card(2));
    expect(screen.getByText("vendas")).toBeInTheDocument();
    rerender(card(0));
    expect(screen.getByText("Ainda não há vendas neste período.")).toBeInTheDocument();
  });
});
