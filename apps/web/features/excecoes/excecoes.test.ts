// @vitest-environment node
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CENARIOS } from "./cenarios";
import { FALHAS, PROPOSTAS, REGRAS } from "./falhas";
import { ACOES, PAPEIS, acessoProposto } from "./matriz";

const ROOT = resolve(fileURLToPath(new URL("../../../../", import.meta.url)));
const caminhos = (onde: string) => onde.split(";").map((p) => p.trim().replace(/\s*\(.*\)$/, "").replace(/:[~\d,-]+$/, "")).filter(Boolean);
const falhas = new Set(FALHAS.map((f) => f.id));
const propostas = new Set(PROPOSTAS.map((p) => p.id));

describe("auditoria de exceções", () => {
  it("são os 15 cenários pedidos, com ids únicos", () => {
    expect(CENARIOS).toHaveLength(15);
    expect(new Set(CENARIOS.map((c) => c.id)).size).toBe(CENARIOS.length);
  });

  it("cada fluxograma tem caixas únicas, sem duas na mesma célula, e setas entre caixas que existem", () => {
    for (const c of CENARIOS) {
      const ids = c.model.nodes.map((n) => n.id);
      expect(new Set(ids).size, c.id).toBe(ids.length);
      const celulas = c.model.nodes.map((n) => `${n.col}:${n.row}`);
      expect(new Set(celulas).size, `${c.id}: duas caixas na mesma célula`).toBe(celulas.length);
      for (const e of c.model.edges) {
        expect(ids, `${c.id}: ${e.from} → ${e.to}`).toContain(e.from);
        expect(ids, `${c.id}: ${e.from} → ${e.to}`).toContain(e.to);
      }
    }
  });

  it("toda caixa tem detalhe, todo detalhe tem caixa e a ficha está completa", () => {
    for (const c of CENARIOS) {
      for (const n of c.model.nodes) expect(c.detalhes[n.id], `${c.id}/${n.id}`).toBeDefined();
      for (const id of Object.keys(c.detalhes)) expect(c.model.nodes.some((n) => n.id === id), `${c.id}: detalhe sem caixa ${id}`).toBe(true);
      for (const [campo, texto] of Object.entries(c.ficha)) expect(texto.trim(), `${c.id}: ficha.${campo}`).not.toBe("");
    }
  });

  it("falhas e propostas têm ids únicos e se apontam corretamente", () => {
    expect(falhas.size).toBe(FALHAS.length);
    expect(propostas.size).toBe(PROPOSTAS.length);
    for (const f of FALHAS) for (const r of f.regras) expect(REGRAS[r], `${f.id}: regra ${r}`).toBeDefined();
    for (const p of PROPOSTAS) {
      expect(p.resolve.length, p.id).toBeGreaterThan(0);
      for (const id of p.resolve) expect(falhas.has(id), `${p.id} resolve ${id}`).toBe(true);
    }
    // Toda falha tem pelo menos uma proposta que a resolve.
    const resolvidas = new Set(PROPOSTAS.flatMap((p) => p.resolve));
    expect(FALHAS.map((f) => f.id).filter((id) => !resolvidas.has(id))).toEqual([]);
  });

  it("cenários e matriz só citam falhas e propostas que existem, e toda falha e proposta aparece em algum lugar", () => {
    const citadasF = new Set<string>();
    const citadasP = new Set<string>();
    for (const fonte of [...CENARIOS, ...ACOES]) {
      for (const id of fonte.falhas) { expect(falhas.has(id), `${fonte.id}: ${id}`).toBe(true); citadasF.add(id); }
      for (const id of fonte.propostas) { expect(propostas.has(id), `${fonte.id}: ${id}`).toBe(true); citadasP.add(id); }
    }
    expect(FALHAS.map((f) => f.id).filter((id) => !citadasF.has(id))).toEqual([]);
    expect(PROPOSTAS.map((p) => p.id).filter((id) => !citadasP.has(id))).toEqual([]);
  });

  it("a matriz cobre todos os papéis em cada ação e só muda o que a proposta diz", () => {
    expect(new Set(ACOES.map((a) => a.id)).size).toBe(ACOES.length);
    for (const a of ACOES) {
      for (const p of PAPEIS) expect(a.hoje[p.id], `${a.id}/${p.id}`).toBeDefined();
      // "pede" e "aprova" só valem HOJE nas ações do pedido de cancelamento (P7, aplicada na fase 2); nas outras, só como proposta.
      const p7 = Boolean(PROPOSTAS.find((p) => p.id === "P7")?.aplicada) && a.propostas.includes("P7") && !a.proposto;
      if (!p7) expect(Object.values(a.hoje).some((v) => v === "pede" || v === "aprova"), a.id).toBe(false);
      if (Object.values(a.hoje).includes("limite")) expect(a.limite, `${a.id}: "limite" sem explicação`).toBeTruthy();
      if (a.proposto) expect(acessoProposto(a), a.id).not.toEqual(a.hoje);
    }
  });

  it("os arquivos citados ainda existem (a auditoria não fica para trás do código)", () => {
    const faltando: string[] = [];
    const todos = [
      ...FALHAS.map((f) => f.onde),
      ...CENARIOS.flatMap((c) => Object.values(c.detalhes).map((d) => d.onde)),
    ];
    for (const onde of todos) for (const p of caminhos(onde)) if (!existsSync(resolve(ROOT, p))) faltando.push(p);
    expect([...new Set(faltando)]).toEqual([]);
  });
});
