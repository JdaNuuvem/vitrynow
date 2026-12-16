"use client";

import "@/features/plataforma/saude/health.css";
import "@/features/fluxos/fluxos.css";
import "./excecoes.css";
import { useMemo, useState } from "react";
import { DataTable, PageHeading, Panel, StateMessage, StatusBadge } from "@/shared/design/components";
import { Tabs } from "@/shared/design/Tabs";
import { FlowChart, LevelChip } from "@/features/plataforma/saude/FlowChart";
import type { ChartLevel } from "@/features/plataforma/saude/flowModel";
import { GRAVIDADE_LABEL, VERIFICACAO_LABEL } from "@/features/fluxos/achados";
import { CENARIOS, LEGENDA_CENARIO, type Cenario, type Ficha } from "./cenarios";
import { FALHAS, FASE_LABEL, PROPOSTAS, REGRAS, falhasDe, propostasDe, type Falha, type Proposta } from "./falhas";
import { ACESSO_LABEL, ACOES, DECISOES, ESTADOS, PAPEIS, acessoProposto, type Acao, type Acesso, type Papel } from "./matriz";

// Auditoria de exceções da operação (15/12/2026). Só em desenvolvimento (/dev/excecoes); os fluxos do sistema ficam em /plataforma/fluxos.
// Documenta o que existe, as falhas e as propostas; NADA no sistema foi alterado por ela.
const MATRIZ = "matriz";
const LISTA = "falhas";

const TONE_GRAVIDADE: Record<Falha["gravidade"], "danger" | "warning" | "neutral"> = { alta: "danger", media: "warning", baixa: "neutral" };
const TONE_ACESSO: Record<Acesso, "success" | "warning" | "neutral" | "info" | "danger"> = {
  sim: "success", limite: "warning", nao: "neutral", pede: "info", aprova: "info", inexistente: "danger",
};
const FICHA: readonly [keyof Ficha, string][] = [
  ["quem", "Quem pode"], ["permissao", "Permissão"], ["avisos", "Quem fica sabendo"],
  ["pedido", "No pedido"], ["cozinha", "Na cozinha"], ["financeiro", "No financeiro"],
];

const cenariosQueCitam = (campo: "falhas" | "propostas", id: string) => CENARIOS.filter((c) => c[campo].includes(id)).map((c) => c.label);

function Ids({ ids }: { ids: readonly string[] }) {
  return <span className="excecoes__ids">{ids.map((id) => <StatusBadge key={id}>{id}</StatusBadge>)}</span>;
}

function TabelaFalhas({ itens, label }: { itens: readonly Falha[]; label: string }) {
  if (!itens.length) return <StateMessage tone="success" title="Nenhuma falha registrada aqui." />;
  return <DataTable label={label} headers={["#", "O que acontece", "Onde", "Gravidade", "Regras", "Situação", "Resolvida por"]}>
    {itens.map((f) => <tr key={f.id}>
      <td><strong>{f.id}</strong></td>
      <td className="excecoes__texto"><strong>{f.titulo}</strong><p className="fluxos__efeito">{f.efeito}</p></td>
      <td><code className="fluxos__onde">{f.onde}</code></td>
      <td><StatusBadge tone={TONE_GRAVIDADE[f.gravidade]}>{GRAVIDADE_LABEL[f.gravidade]}</StatusBadge></td>
      <td>{f.regras.join(", ")}</td>
      <td><StatusBadge tone={f.verificacao === "conferido" ? "success" : "info"}>{VERIFICACAO_LABEL[f.verificacao]}</StatusBadge></td>
      <td><Ids ids={PROPOSTAS.filter((p) => p.resolve.includes(f.id)).map((p) => p.id)} /></td>
    </tr>)}
  </DataTable>;
}

function TabelaPropostas({ itens, label }: { itens: readonly Proposta[]; label: string }) {
  return <DataTable label={label} headers={["#", "Proposta", "Fase", "Resolve", "Cenários"]}>
    {itens.map((p) => <tr key={p.id}>
      <td><strong>{p.id}</strong></td>
      <td className="excecoes__texto"><strong>{p.titulo}</strong><p className="fluxos__efeito">{p.descricao}</p>
        {p.aplicada ? <p className="fluxos__efeito"><strong>Aplicada:</strong> {p.aplicada}</p> : null}</td>
      <td>{FASE_LABEL[p.fase]}{p.aplicada ? <><br /><StatusBadge tone="success">Aplicada</StatusBadge></> : null}</td>
      <td><Ids ids={p.resolve} /></td>
      <td className="excecoes__texto">{cenariosQueCitam("propostas", p.id).join(", ") || "Matriz de permissões"}</td>
    </tr>)}
  </DataTable>;
}

function LinhaMatriz({ acao, acesso, extra }: { acao: Acao; acesso: Record<Papel, Acesso>; extra: React.ReactNode }) {
  return <tr>
    <td><strong>{acao.acao}</strong><p className="fluxos__efeito">{acao.grupo} · {acao.estados}{acao.area !== "—" ? ` · área ${acao.area}` : ""}</p></td>
    {PAPEIS.map((p) => <td key={p.id}><StatusBadge tone={TONE_ACESSO[acesso[p.id]]}>{ACESSO_LABEL[acesso[p.id]]}</StatusBadge></td>)}
    {extra}
  </tr>;
}

function MatrizView() {
  const cabecalho = ["Ação", ...PAPEIS.map((p) => p.label)];
  const mudam = ACOES.filter((a) => a.proposto);
  return <div className="fluxos__fluxo">
    <Panel title="Quem pode o quê: hoje">
      <p className="hc-note">Conferido nas áreas de cada rota, na máquina de estados e nas rotas de mesa. Funções: {PAPEIS.map((p) => `${p.label} (${p.areas})`).join("; ")}. Funcionário sem função recebe todas as áreas.</p>
      <div className="excecoes__matriz">
        <DataTable label="Matriz de permissões hoje" headers={[...cabecalho, "Limite", "O que fica registrado", "Quem fica sabendo", "Falhas"]}>
          {ACOES.map((a) => <LinhaMatriz key={a.id} acao={a} acesso={a.hoje} extra={<>
            <td className="excecoes__texto">{a.limite ?? "—"}</td>
            <td className="excecoes__texto">{a.registro}</td>
            <td className="excecoes__texto">{a.avisa}</td>
            <td><Ids ids={a.falhas} /></td>
          </>} />)}
        </DataTable>
      </div>
    </Panel>
    <Panel title="Quem pode o quê: proposta (para decidir)">
      <p className="hc-note">Só as ações que mudam. &quot;Pede&quot; registra o pedido com motivo e avisa quem aprova; &quot;Aprova&quot; decide e o histórico guarda as duas pontas.</p>
      <div className="excecoes__matriz">
        <DataTable label="Matriz de permissões proposta" headers={[...cabecalho, "O que muda", "Propostas"]}>
          {mudam.map((a) => <LinhaMatriz key={a.id} acao={a} acesso={acessoProposto(a)} extra={<>
            <td className="excecoes__texto">{a.propostoTexto ?? "—"}</td>
            <td><Ids ids={a.propostas} /></td>
          </>} />)}
        </DataTable>
      </div>
    </Panel>
    <Panel title="Estados do pedido e ações">
      <div className="excecoes__matriz">
        <DataTable label="Estados do pedido e ações" headers={["Estado", "Avança para", "Desfazer", "Funcionário cancela", "Dono cancela", "Cliente cancela", "Proposta"]}>
          {ESTADOS.map((e) => <tr key={e.id}>
            <td><strong>{e.label}</strong></td>
            <td>{e.avancar}</td>
            <td className="excecoes__texto">{e.desfazer}</td>
            <td>{e.funcionarioCancela}</td>
            <td>{e.donoCancela}</td>
            <td>{e.clienteCancela}</td>
            <td className="excecoes__texto">{e.proposta}</td>
          </tr>)}
        </DataTable>
      </div>
    </Panel>
    <Panel title="Decisões do dono (respondidas em 15/12/2026)">
      <DataTable label="Decisões do dono" headers={["#", "Pergunta", "Resposta do dono", "O que muda"]}>
        {DECISOES.map((d) => <tr key={d.id}>
          <td><strong>{d.id}</strong></td>
          <td className="excecoes__texto">{d.pergunta}</td>
          <td className="excecoes__texto"><strong>{d.resposta}</strong></td>
          <td className="excecoes__texto">{d.efeito}</td>
        </tr>)}
      </DataTable>
    </Panel>
  </div>;
}

function ListaView() {
  const fases = [1, 2, 3] as const;
  return <div className="fluxos__fluxo">
    <Panel title="Falhas encontradas">
      <TabelaFalhas itens={FALHAS} label="Todas as falhas" />
    </Panel>
    {fases.map((fase) => <Panel key={fase} title={`Propostas: ${FASE_LABEL[fase]}`}>
      <TabelaPropostas itens={PROPOSTAS.filter((p) => p.fase === fase)} label={`Propostas da ${FASE_LABEL[fase]}`} />
    </Panel>)}
  </div>;
}

function CenarioView({ cenario }: { cenario: Cenario }) {
  const [selected, setSelected] = useState<string | null>(null);
  const node = selected ? cenario.model.nodes.find((n) => n.id === selected) : undefined;
  const detalhe = selected ? cenario.detalhes[selected] : undefined;

  return <div className="fluxos__fluxo">
    <Panel title={cenario.titulo}>
      <p className="hc-note">{cenario.resumo}</p>
      <ul className="fluxos__legenda" aria-label="Como ler este fluxo">
        {(Object.entries(LEGENDA_CENARIO) as [ChartLevel, string][]).map(([level, texto]) => <li key={level}><LevelChip level={level} /> {texto}</li>)}
      </ul>
      <FlowChart model={cenario.model} label={`Fluxograma: ${cenario.titulo}`} selected={selected} onSelect={(id) => setSelected((cur) => (cur === id ? null : id))} />
    </Panel>
    {node && detalhe
      ? <Panel title={node.title} actions={<LevelChip level={node.level} />}>
        <p>{detalhe.texto}</p>
        <p className="fluxos__onde-linha">Onde no código: <code className="fluxos__onde">{detalhe.onde}</code></p>
      </Panel>
      : <StateMessage title="Clique numa caixa para ver o que ela faz hoje e onde está no código." />}
    <Panel title="Como é hoje">
      <div className="excecoes__ficha">
        <DataTable label={`Como é hoje: ${cenario.titulo}`} headers={["", "Hoje no sistema"]}>
          {FICHA.map(([campo, rotulo]) => <tr key={campo}><th scope="row">{rotulo}</th><td>{cenario.ficha[campo]}</td></tr>)}
        </DataTable>
      </div>
    </Panel>
    <Panel title="Falhas deste cenário">
      <TabelaFalhas itens={falhasDe(cenario.falhas)} label={`Falhas: ${cenario.titulo}`} />
    </Panel>
    <Panel title="Melhorias propostas">
      <TabelaPropostas itens={propostasDe(cenario.propostas)} label={`Propostas: ${cenario.titulo}`} />
    </Panel>
  </div>;
}

export function ExcecoesPage() {
  const items = useMemo(() => [
    { id: MATRIZ, label: "Matriz" },
    { id: LISTA, label: "Falhas e propostas" },
    ...CENARIOS.map((c) => ({ id: c.id, label: c.label })),
  ], []);
  const [tab, setTab] = useState<string>(MATRIZ);
  const cenario = CENARIOS.find((c) => c.id === tab);
  const contagem = useMemo(() => ({
    alta: FALHAS.filter((f) => f.gravidade === "alta").length,
    media: FALHAS.filter((f) => f.gravidade === "media").length,
    baixa: FALHAS.filter((f) => f.gravidade === "baixa").length,
    fases: ([1, 2, 3] as const).map((fase) => PROPOSTAS.filter((p) => p.fase === fase).length),
  }), []);

  return <main className="excecoes">
    <PageHeading
      title="Exceções da operação"
      description="Auditoria de 15/12/2026: erros e exceções do restaurante, quem pode tratar cada um, quem fica sabendo e o que muda no pedido, na cozinha e no financeiro. A fase 1 foi aplicada em 15/12/2026 e o dono respondeu as decisões D1 a D6; a fase 2 foi aplicada no mesmo dia, a P11 em parte (cada proposta feita tem a marca Aplicada), e a fase 3 espera o sinal." />

    <Panel title="Resumo">
      <ul className="excecoes__numeros">
        <li><strong>{CENARIOS.length}</strong> cenários</li>
        <li><strong>{FALHAS.length}</strong> falhas: {contagem.alta} altas, {contagem.media} médias, {contagem.baixa} baixas</li>
        <li><strong>{PROPOSTAS.length}</strong> propostas: {contagem.fases[0]} na fase 1, {contagem.fases[1]} na fase 2, {contagem.fases[2]} na fase 3</li>
        <li><strong>{DECISOES.length}</strong> decisões do dono</li>
      </ul>
      <ol className="excecoes__regras" aria-label="As 5 regras">
        {Object.entries(REGRAS).map(([n, texto]) => {
          const total = FALHAS.filter((f) => f.regras.includes(Number(n))).length;
          return <li key={n}>{texto} <span>({total} {total === 1 ? "falha" : "falhas"})</span></li>;
        })}
      </ol>
    </Panel>

    <Tabs label="Auditoria de exceções" items={items} selected={tab} onSelect={setTab}>
      {cenario ? <CenarioView key={cenario.id} cenario={cenario} /> : tab === LISTA ? <ListaView /> : <MatrizView />}
    </Tabs>
  </main>;
}
