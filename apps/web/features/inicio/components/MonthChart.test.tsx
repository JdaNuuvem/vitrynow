import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { buildMonthSeries } from "../services/inicioMetrics";
import { MonthChart } from "./MonthChart";

describe("evolução diária", () => {
  it("mostra a data e o indicador de um dia sem desenhar uma tendência ou revelar valores ocultos", () => {
    const series = [{ date: "2026-11-08", orderCount: 1, revenueCents: 1420 }];
    const { rerender } = render(<MonthChart series={series} trend />);
    expect(screen.getByText("08/11/2026")).toBeInTheDocument();
    expect(screen.getByText("R$ 14,20")).toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Pedidos" }));
    expect(screen.getByText("1 pedido")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Valor" }));
    rerender(<MonthChart series={series} trend hideMoney />);
    expect(screen.getByText("1 pedido")).toBeInTheDocument();
    expect(screen.queryByText(/R\$/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Valor" })).not.toBeInTheDocument();
  });

  it("distingue um dia sem vendas de um dia sem informação", () => {
    const date = "2026-11-08";
    const { rerender } = render(<MonthChart series={[{ date, orderCount: 0, revenueCents: 0 }]} trend />);
    expect(screen.getByText("R$ 0,00")).toBeInTheDocument();
    rerender(<MonthChart series={[{ date, orderCount: null, revenueCents: null }]} trend />);
    expect(screen.getByText("Ainda não há registros para este dia.")).toBeInTheDocument();
  });

  it("preserva o valor zero e distingue dias ausentes do futuro no calendário da loja", () => {
    const series = buildMonthSeries([
      { date: "2026-11-01", orderCount: 1, revenueCents: 0 },
    ], new Date("2026-11-03T01:15:00Z"));
    expect(series).toEqual([
      { date: "2026-11-01", orderCount: 1, revenueCents: 0 },
      { date: "2026-11-02", orderCount: null, revenueCents: null },
    ]);
  });

  it("mantém dias de meses diferentes, informa a unidade e oculta valores também na tabela", () => {
    const series = [
      { date: "2026-10-01", orderCount: 2, revenueCents: 1234 },
      { date: "2026-11-01", orderCount: 1, revenueCents: 9999 },
    ];
    const { rerender } = render(<MonthChart series={series} />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "2026-10" } });
    expect(screen.getByRole("radio", { name: /01\/10\/2026, R\$ 12,34/ })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Pedidos" }));
    expect(screen.getByRole("radio", { name: /2 pedidos/ })).toBeChecked();
    fireEvent.click(screen.getByText("Ver valores por dia"));
    expect(within(screen.getByRole("table")).getByText("R$ 12,34")).toBeInTheDocument();

    rerender(<MonthChart series={series} hideMoney />);
    expect(screen.queryByText(/R\$/)).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Valor dos pedidos" })).not.toBeInTheDocument();
  });
});
