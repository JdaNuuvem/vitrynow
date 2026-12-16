// @vitest-environment node
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ACHADOS, achadosDe, emAberto } from "./achados";
import { FLUXOS, nivelDaCaixa } from "./fluxos";

const ROOT = resolve(fileURLToPath(new URL("../../../../", import.meta.url)));
const caminhos = (onde: string) => onde.split(";").map((p) => p.trim().replace(/\s*\(.*\)$/, "").replace(/:[~\d,-]+$/, "")).filter(Boolean);

describe("fluxos da auditoria", () => {
  it("cada fluxo tem id único, caixas únicas, sem duas caixas na mesma célula e setas entre caixas que existem", () => {
    expect(new Set(FLUXOS.map((f) => f.id)).size).toBe(FLUXOS.length);
    for (const fluxo of FLUXOS) {
      const ids = fluxo.model.nodes.map((n) => n.id);
      expect(new Set(ids).size, fluxo.id).toBe(ids.length);
      const celulas = fluxo.model.nodes.map((n) => `${n.col}:${n.row}`);
      expect(new Set(celulas).size, `${fluxo.id}: duas caixas na mesma célula`).toBe(celulas.length);
      for (const edge of fluxo.model.edges) {
        expect(ids, `${fluxo.id}: ${edge.from} → ${edge.to}`).toContain(edge.from);
        expect(ids, `${fluxo.id}: ${edge.from} → ${edge.to}`).toContain(edge.to);
      }
    }
  });

  it("toda caixa tem detalhe e todo detalhe aponta para achados que existem", () => {
    const achados = new Set(ACHADOS.map((a) => a.id));
    for (const fluxo of FLUXOS) {
      for (const node of fluxo.model.nodes) expect(fluxo.detalhes[node.id], `${fluxo.id}/${node.id}`).toBeDefined();
      for (const [id, detalhe] of Object.entries(fluxo.detalhes)) {
        expect(fluxo.model.nodes.some((n) => n.id === id), `${fluxo.id}: detalhe sem caixa ${id}`).toBe(true);
        for (const a of detalhe.achados ?? []) expect(achados.has(a), `${fluxo.id}/${id}: ${a}`).toBe(true);
      }
    }
  });

  it("cada achado aparece em pelo menos um fluxo e tem id único", () => {
    expect(new Set(ACHADOS.map((a) => a.id)).size).toBe(ACHADOS.length);
    const usados = new Set(FLUXOS.flatMap((f) => Object.values(f.detalhes).flatMap((d) => d.achados ?? [])));
    const soltos = ACHADOS.map((a) => a.id).filter((id) => !usados.has(id));
    // Achados sem caixa própria (só na lista geral) ficam registrados aqui de propósito.
    expect(soltos).toEqual(["A14", "A31"]);
  });

  it("nível derivado: achado em aberto de gravidade alta ⇒ fail; outro em aberto ⇒ warn; encerrados (corrigido, mantido) mantêm o nível base", () => {
    expect(nivelDaCaixa("ok", [])).toBe("ok");
    expect(nivelDaCaixa("note")).toBe("note");
    expect(nivelDaCaixa("ok", ["A2", "A24"])).toBe("ok"); // alta corrigido + baixa mantido
    expect(nivelDaCaixa("note", ["A13"])).toBe("note"); // corrigido
    expect(nivelDaCaixa("ok", ["A22"])).toBe("warn"); // média em parte
    expect(nivelDaCaixa("ok", ["A18"])).toBe("warn"); // baixa proposta
    expect(nivelDaCaixa("ok", ["A32"])).toBe("warn"); // baixa adiado
    expect(nivelDaCaixa("note", ["A3", "A1"])).toBe("fail"); // alta em parte vence o corrigido
  });

  it("as cores das caixas saem dos achados: warn/fail só com achado em aberto, nunca escritos à mão", () => {
    for (const fluxo of FLUXOS) {
      if (fluxo.legenda) continue; // fluxo com legenda própria usa as cores com outro sentido
      for (const node of fluxo.model.nodes) {
        const abertos = achadosDe(fluxo.detalhes[node.id]?.achados ?? []).filter(emAberto);
        const esperado = abertos.some((a) => a.gravidade === "alta") ? ["fail"] : abertos.length ? ["warn"] : ["ok", "note"];
        expect(esperado, `${fluxo.id}/${node.id}`).toContain(node.level);
      }
    }
  });

  it("decisões do dono: iFood suspenso (A29 adiado) e implementação sem estorno (A22)", () => {
    const a29 = ACHADOS.find((a) => a.id === "A29");
    expect(a29?.situacao).toBe("adiado");
    expect(a29?.resolucao).toBe("Integração com iFood suspensa; fica para o futuro.");
    expect(FLUXOS.find((f) => f.id === "integracoes")?.resumo).toMatch(/suspensa/i);
    expect(ACHADOS.find((a) => a.id === "A22")?.resolucao).toMatch(/não terá estorno/);
  });

  it("os arquivos citados ainda existem (a documentação não fica para trás do código)", () => {
    const faltando: string[] = [];
    const todos = [
      ...ACHADOS.map((a) => a.onde),
      ...FLUXOS.flatMap((f) => Object.values(f.detalhes).map((d) => d.onde)),
    ];
    for (const onde of todos) for (const p of caminhos(onde)) if (!existsSync(resolve(ROOT, p))) faltando.push(p);
    expect([...new Set(faltando)]).toEqual([]);
  });
});
