import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PrintHealthBanner } from "./PrintHealthBanner";
import type { PrintHealth } from "./printHealth";

const health = (over: Partial<PrintHealth> = {}): PrintHealth => ({
  mode: "QUEUE", printers: 1, printersOnline: 1, failed: 0, stale: 0, waiting: 0, problemOrderIds: [], status: "OK", ...over,
});

describe("PrintHealthBanner (P13)", () => {
  it.each([
    ["sem dado", null],
    ["tudo certo", health()],
    ["loja sem impressora", health({ printers: 0, printersOnline: 0, status: "NO_PRINTER" })],
  ])("%s: não desenha nada", (_label, value) => {
    const { container } = render(<PrintHealthBanner health={value} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("tíquete falho: alerta com a contagem e o caminho para a fila", () => {
    render(<PrintHealthBanner health={health({ failed: 1, waiting: 1, problemOrderIds: ["a", "b"], status: "FAILING" })} owner />);
    expect(screen.getByRole("alert")).toHaveTextContent("2 pedidos não foram impressos. Confira na fila de impressão.");
    expect(screen.getByRole("link", { name: "Ver fila de impressão" })).toHaveAttribute("href", "/dashboard/impressoras/fila");
  });

  it("só esperando: aviso (status), sem tom de erro", () => {
    render(<PrintHealthBanner health={health({ waiting: 1, problemOrderIds: ["a"], status: "FAILING" })} />);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("1 pedido não foi impresso.");
  });

  it("impressora sem resposta: o dono vai para Impressoras; a equipe, para a fila", () => {
    const offline = health({ printersOnline: 0, status: "OFFLINE" });
    const { rerender } = render(<PrintHealthBanner health={offline} owner />);
    expect(screen.getByRole("alert")).toHaveTextContent("A impressora não responde. Os pedidos aparecem só aqui na tela.");
    expect(screen.getByRole("link", { name: "Ver impressoras" })).toHaveAttribute("href", "/dashboard/impressoras");
    rerender(<PrintHealthBanner health={offline} />);
    expect(screen.getByRole("link", { name: "Ver fila de impressão" })).toHaveAttribute("href", "/dashboard/impressoras/fila");
  });
});
