"use client";

import "@/features/plataforma/saude/health.css";
import "./fluxos.css";
import { useMemo, useState } from "react";
import { DataTable, PageHeading, Panel, StateMessage, StatusBadge } from "@/shared/design/components";
import { Tabs } from "@/shared/design/Tabs";
import { FlowChart, LevelChip } from "@/features/plataforma/saude/FlowChart";
import type { ChartLevel } from "@/features/plataforma/saude/flowModel";
import { ACHADOS, GRAVIDADE_LABEL, SITUACAO_LABEL, achadosDe, emAberto, type Achado, type Situacao } from "./achados";
import { FLUXOS, type Fluxo } from "./fluxos";

// Documentação viva dos fluxos do sistema (estado atual, depois da auditoria de 15/12/2026). Na plataforma (/plataforma/fluxos, só ADMIN). Reaproveita o fluxograma da Saúde do sistema sem alterá-lo.
const TODOS = "achados";
type TabId = string;

const TONE: Record<Achado["gravidade"], "danger" | "warning" | "neutral"> = { alta: "danger", media: "warning", baixa: "neutral" };
const SITUACAO_TONE: Record<Situacao, "success" | "warning" | "info" | "neutral"> = { corrigido: "success", parcial: "warning", proposta: "info", adiado: "neutral", mantido: "neutral" };

export function achadosDoFluxo(fluxo: Fluxo): Achado[] {
  const ids = new Set(Object.values(fluxo.detalhes).flatMap((d) => d.achados ?? []));
  return ACHADOS.filter((a) => ids.has(a.id));
}

function TabelaAchados({ itens, label }: { itens: readonly Achado[]; label: string }) {
  if (!itens.length) return <StateMessage tone="success" title="Nenhum ponto de atenção neste fluxo." />;
  return <DataTable label={label} headers={["#", "O que acontece", "Onde", "Gravidade", "Situação"]}>
    {itens.map((a) => <tr key={a.id}>
      <td><strong>{a.id}</strong></td>
      <td><strong>{a.titulo}</strong><p className="fluxos__efeito">{a.efeito}</p></td>
      <td><code className="fluxos__onde">{a.onde}</code></td>
      <td><StatusBadge tone={TONE[a.gravidade]}>{GRAVIDADE_LABEL[a.gravidade]}</StatusBadge></td>
      <td><StatusBadge tone={SITUACAO_TONE[a.situacao]}>{SITUACAO_LABEL[a.situacao]}</StatusBadge><p className="fluxos__efeito">{a.resolucao}</p></td>
    </tr>)}
  </DataTable>;
}

function FluxoView({ fluxo }: { fluxo: Fluxo }) {
  const [selected, setSelected] = useState<string | null>(null);
  const node = selected ? fluxo.model.nodes.find((n) => n.id === selected) : undefined;
  const detalhe = selected ? fluxo.detalhes[selected] : undefined;
  const itens = useMemo(() => achadosDoFluxo(fluxo), [fluxo]);

  return <div className="fluxos__fluxo">
    <Panel title={fluxo.titulo}>
      <p className="hc-note">{fluxo.resumo}</p>
      {fluxo.legenda && <ul className="fluxos__legenda" aria-label="Como ler este fluxo">
        {(Object.entries(fluxo.legenda) as [ChartLevel, string][]).map(([level, texto]) => <li key={level}><LevelChip level={level} /> {texto}</li>)}
      </ul>}
      <FlowChart model={fluxo.model} label={`Fluxograma: ${fluxo.titulo}`} selected={selected} onSelect={(id) => setSelected((cur) => (cur === id ? null : id))} />
    </Panel>
    {node && detalhe
      ? <Panel title={node.title} actions={<LevelChip level={node.level} />}>
        <p>{detalhe.texto}</p>
        <p className="fluxos__onde-linha">Onde no código: <code className="fluxos__onde">{detalhe.onde}</code></p>
        {detalhe.achados?.length ? <TabelaAchados itens={achadosDe(detalhe.achados)} label={`Pontos de atenção de ${node.title}`} /> : null}
      </Panel>
      : <StateMessage title="Clique numa caixa para ver o que ela faz e onde está no código." />}
    {fluxo.legenda
      ? <Panel title="O que falta para este roteiro funcionar">
        <DataTable label={`O que falta: ${fluxo.titulo}`} headers={["Passo", "Hoje no sistema", "Situação"]}>
          {fluxo.model.nodes.filter((n) => n.level === "warn" || n.level === "fail").map((n) => <tr key={n.id}>
            <td><strong>{n.title}</strong></td>
            <td><p className="fluxos__efeito">{fluxo.detalhes[n.id]?.texto}</p></td>
            <td><StatusBadge tone={n.level === "fail" ? "danger" : "warning"}>{n.metric}</StatusBadge></td>
          </tr>)}
        </DataTable>
      </Panel>
      : <Panel title="Pontos de atenção deste fluxo">
        <TabelaAchados itens={itens} label={`Pontos de atenção: ${fluxo.titulo}`} />
      </Panel>}
  </div>;
}

export function FluxosPage() {
  const items = useMemo(() => [...FLUXOS.map((f) => ({ id: f.id, label: f.label })), { id: TODOS, label: "Todos os achados" }], []);
  const [tab, setTab] = useState<TabId>(FLUXOS[0].id);
  const fluxo = FLUXOS.find((f) => f.id === tab);
  const contagem = useMemo(() => ({
    alta: ACHADOS.filter((a) => a.gravidade === "alta").length,
    media: ACHADOS.filter((a) => a.gravidade === "media").length,
    baixa: ACHADOS.filter((a) => a.gravidade === "baixa").length,
    corrigido: ACHADOS.filter((a) => a.situacao === "corrigido").length,
    abertos: ACHADOS.filter(emAberto).length,
  }), []);

  return <div className="fluxos">
    <PageHeading
      title="Fluxos do sistema"
      description="Como o sistema funciona hoje (16/12/2026): cada caixa é um passo que existe no código, já com as correções da auditoria de 15/12/2026. A cor da caixa vem dos pontos de atenção que seguem em aberto; a coluna Situação diz o que foi feito com cada um." />

    {!fluxo?.legenda && <Panel title="Como ler">
      <ul className="fluxos__legenda">
        <li><LevelChip level="ok" /> passo do caminho normal</li>
        <li><LevelChip level="note" /> desvio previsto (erro esperado ou ramo alternativo)</li>
        <li><LevelChip level="warn" /> passo com ponto de atenção em aberto</li>
        <li><LevelChip level="fail" /> passo com ponto de gravidade alta em aberto</li>
      </ul>
      <p className="hc-note">{ACHADOS.length} pontos de atenção: {contagem.alta} de gravidade alta, {contagem.media} média e {contagem.baixa} baixa. {contagem.corrigido} já corrigidos e {contagem.abertos} em aberto (em parte, proposta ou adiado).</p>
    </Panel>}

    <Tabs label="Fluxos" items={items} selected={tab} onSelect={setTab}>
      {fluxo
        ? <FluxoView key={fluxo.id} fluxo={fluxo} />
        : <Panel title="Todos os pontos de atenção"><TabelaAchados itens={ACHADOS} label="Todos os pontos de atenção" /></Panel>}
    </Tabs>
  </div>;
}
