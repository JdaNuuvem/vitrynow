import { describe, expect, it } from "vitest";
import { COL_GAP, NODE_H, NODE_W, ROW_GAP, layout, route } from "./FlowChart";
import { nodeMetric, orderFlowModel, requestPipeline, type ChartModel } from "./flowModel";
import { healthFixture, outcomes } from "./healthFixture";

describe("requestPipeline (aba Requisição)", () => {
  it("cada etapa passa adiante o que sobrou e cada ramo mostra o que desviou", () => {
    const model = requestPipeline(healthFixture());
    const metric = (id: string) => model.nodes.find((n) => n.id === id)!.metric;
    expect(metric("in")).toBe("1.000");
    expect(metric("route")).toBe("970"); // menos 30 rotas inexistentes
    expect(metric("edge")).toBe("968"); // menos 2 barradas
    expect(metric("auth")).toBe("948"); // menos 20 sem login
    expect(metric("authz")).toBe("940"); // menos 8 negadas
    expect(metric("valid")).toBe("910"); // menos 30 recusadas
    expect(metric("logic")).toBe("904"); // menos 6 com 5xx
    expect(metric("out")).toBe("900"); // respostas 2xx/3xx
    expect(metric("5xx")).toBe("6");
  });

  it("ramo dentro do normal fica neutro; acima do limite vira atenção; 5xx frequente vira falha", () => {
    const calm = requestPipeline(healthFixture());
    const level = (m: ChartModel, id: string) => m.nodes.find((n) => n.id === id)!.level;
    expect(level(calm, "login")).toBe("note"); // 2% de falhas de login
    expect(level(calm, "5xx")).toBe("warn");
    const base = healthFixture();
    const bad = requestPipeline({ ...base, metrics: { ...base.metrics, totals: { count: 100, outcomes: outcomes({ ok: 60, auth_failed: 30, server_error: 10 }), p95Ms: 50 } } });
    expect(level(bad, "login")).toBe("warn");
    expect(level(bad, "5xx")).toBe("fail");
    expect(level(bad, "logic")).toBe("fail");
    const empty = requestPipeline({ ...base, metrics: { ...base.metrics, totals: { count: 0, outcomes: outcomes(), p95Ms: null } } });
    expect(empty.nodes.filter((n) => n.id !== "db").every((n) => n.level === "idle")).toBe(true);
  });

  it("banco fora do ar pinta o passo do banco de falha", () => {
    const base = healthFixture();
    const model = requestPipeline({ ...base, server: { ...base.server, database: { ok: false, latencyMs: null } } });
    expect(model.nodes.find((n) => n.id === "db")).toMatchObject({ level: "fail", metric: "sem conexão" });
  });
});

describe("orderFlowModel (aba Caminho do pedido)", () => {
  it("uma coluna por etapa, passos empilhados, números de negócio e tráfego no rodapé", () => {
    const { stages, edges } = healthFixture().flow;
    const model = orderFlowModel(stages, edges);
    expect(model.columns?.map((c) => c.title)).toEqual(["1. Cliente monta", "2. Pedido chega", "4. Painel recebe"]);
    expect(model.nodes.map((n) => [n.id, n.col, n.row])).toEqual([["menu", 0, 0], ["createStorefront", 1, 0], ["panelLive", 2, 0]]);
    expect(nodeMetric(stages[1].nodes[0])).toBe("12 pedidos criados · 10 chamadas · p95 40 ms");
    expect(nodeMetric(stages[2].nodes[0])).toBe("0 conectados");
    expect(model.nodes[2].subtitle).toBe("WS /ws/panel");
  });
});

describe("setas do fluxograma", () => {
  // Nenhum trecho de seta pode atravessar uma caixa que não é a de origem nem a de destino.
  function crosses(model: ChartModel) {
    const { boxes } = layout(model);
    const hits: string[] = [];
    for (const edge of model.edges) {
      const pts = route(boxes.get(edge.from)!, boxes.get(edge.to)!);
      for (let i = 0; i < pts.length - 1; i++) {
        const [x1, y1] = pts[i];
        const [x2, y2] = pts[i + 1];
        for (const [id, b] of boxes) {
          if (id === edge.from || id === edge.to) continue;
          const minX = Math.min(x1, x2), maxX = Math.max(x1, x2), minY = Math.min(y1, y2), maxY = Math.max(y1, y2);
          if (maxX > b.x + 1 && minX < b.x + NODE_W - 1 && maxY > b.y + 1 && minY < b.y + NODE_H - 1) hits.push(`${edge.from}→${edge.to} cruza ${id}`);
        }
      }
    }
    return hits;
  }

  it("grade cheia (8 colunas × 5 linhas): setas entre quaisquer passos andam pelos corredores", () => {
    const nodes = Array.from({ length: 40 }, (_, i) => ({ id: `n${i}`, col: i % 8, row: Math.floor(i / 8), title: "", subtitle: "", metric: "", level: "ok" as const, icon: "check" as const }));
    const pairs: [number, number][] = [[0, 1], [0, 9], [0, 3], [3, 0], [9, 2], [26, 39], [33, 7], [8, 24], [24, 8], [5, 37], [17, 19], [12, 14], [2, 34]];
    const model: ChartModel = { nodes, edges: pairs.map(([a, b]) => ({ from: `n${a}`, to: `n${b}`, kind: "main" })), columns: [] };
    expect(crosses(model)).toEqual([]);
  });

  it("aba Requisição: nenhuma seta atravessa caixa", () => {
    expect(crosses(requestPipeline(healthFixture()))).toEqual([]);
  });

  it("o tamanho do desenho comporta o corredor abaixo da última linha", () => {
    const model: ChartModel = { nodes: [{ id: "a", col: 0, row: 0, title: "", subtitle: "", metric: "", level: "ok", icon: "check" }], edges: [] };
    expect(layout(model).height).toBeGreaterThanOrEqual(NODE_H + ROW_GAP / 2);
    expect(layout({ ...model, nodes: [...model.nodes, { ...model.nodes[0], id: "b", col: 1 }] }).width).toBe(32 + 2 * NODE_W + COL_GAP);
  });
});
