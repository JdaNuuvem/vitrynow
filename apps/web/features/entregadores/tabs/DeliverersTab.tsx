"use client";

import { useState } from "react";
import { BOND_LABEL, PAY_MODE_LABEL, type DelivererProfile } from "@/core/domain/deliveries";
import { Button, StateMessage, StatusBadge } from "@/shared/design/components";
import { formatCents } from "@/shared/format/money";

export type DelivererFilter = "ativos" | "disponiveis" | "em-entrega" | "fora" | "desativados";
const FILTERS: { id: DelivererFilter; label: string; match: (d: DelivererProfile) => boolean }[] = [
  { id: "ativos", label: "Todos ativos", match: (d) => d.active },
  { id: "disponiveis", label: "Disponíveis", match: (d) => d.active && d.available },
  { id: "em-entrega", label: "Com entrega", match: (d) => d.active && d.ongoing > 0 },
  { id: "fora", label: "Fora do turno", match: (d) => d.active && !d.available },
  { id: "desativados", label: "Desativados", match: (d) => !d.active },
];

// Lista dos entregadores em cartões: situação em destaque, o interruptor de turno à mão e o resto no perfil e no menu.
export function DeliverersTab({ deliverers, owner, filter, onFilter, onNew, onEdit, onOpen, onToggle, onRemove }: {
  deliverers: DelivererProfile[];
  owner: boolean;
  filter: DelivererFilter;
  onFilter: (f: DelivererFilter) => void;
  onNew: () => void;
  onEdit: (d: DelivererProfile) => void;
  onOpen: (d: DelivererProfile) => void;
  onToggle: (d: DelivererProfile, field: "available" | "active") => Promise<string | null>;
  onRemove: (d: DelivererProfile) => void;
}) {
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const term = query.trim().toLocaleLowerCase("pt-BR");
  const digits = term.replace(/\D/g, "");
  const current = FILTERS.find((f) => f.id === filter) ?? FILTERS[0];
  const visible = deliverers.filter((d) => current.match(d) && (!term || d.name.toLocaleLowerCase("pt-BR").includes(term) || (!!digits && !!d.phone?.includes(digits))));

  async function toggle(d: DelivererProfile, field: "available" | "active") {
    setBusy(`${d.id}-${field}`);
    setError(await onToggle(d, field));
    setBusy(null);
  }

  if (deliverers.length === 0) {
    return <StateMessage title="Nenhum entregador cadastrado" action={<Button variant="primary" onClick={onNew}>Cadastrar o primeiro entregador</Button>}>
      Cadastre quem faz as entregas da loja. Depois é só escolher o entregador de cada pedido.
    </StateMessage>;
  }
  return <>
    <div className="entregadores__toolbar">
      <label className="entregadores__search">Buscar por nome ou telefone<input type="search" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
    </div>
    <div className="entregadores__chips" role="group" aria-label="Filtrar entregadores">
      {FILTERS.map((f) => <button key={f.id} type="button" className="entregadores__chip" aria-pressed={f.id === current.id} onClick={() => onFilter(f.id)}>{f.label} <span>{deliverers.filter(f.match).length}</span></button>)}
    </div>
    {error && <StateMessage tone="danger" title="Alteração não concluída">{error}</StateMessage>}
    {visible.length === 0 && <StateMessage title="Ninguém neste filtro" />}
    <ul className="entregadores__cards">
      {visible.map((d) => <li key={d.id} className={`entregadores__card${d.active ? "" : " entregadores__card--off"}`}>
        <div className="entregadores__card-head">
          <span className="entregadores__avatar" aria-hidden>{d.name.trim().slice(0, 1).toUpperCase()}</span>
          <div>
            <strong>{d.name}</strong>
            <small className="entregadores__muted">{[d.phone, BOND_LABEL[d.bond], d.vehicle].filter(Boolean).join(" · ")}</small>
          </div>
          {!d.active ? <StatusBadge>Desativado</StatusBadge> : d.ongoing > 0 ? <StatusBadge tone="neutral">{d.ongoing} em andamento</StatusBadge> : d.available ? <StatusBadge tone="success">Livre</StatusBadge> : <StatusBadge tone="warning">Fora do turno</StatusBadge>}
        </div>
        <dl className="entregadores__stats">
          <div><dt>Entregas hoje</dt><dd>{d.deliveredToday}</dd></div>
          {owner && d.payMode && <div><dt>Recebe</dt><dd>{PAY_MODE_LABEL[d.payMode]}</dd></div>}
          {owner && <div><dt>A pagar</dt><dd className={(d.pendingCents ?? 0) > 0 ? "entregadores__due" : undefined}>{formatCents(d.pendingCents ?? 0)}</dd></div>}
        </dl>
        <div className="entregadores__card-actions">
          {d.active && <label className="entregadores__switch">
            <input type="checkbox" role="switch" checked={d.available} disabled={busy === `${d.id}-available`} onChange={() => void toggle(d, "available")} />
            <span>{d.available ? "Disponível" : "Fora do turno"}</span>
          </label>}
          <Button onClick={() => onOpen(d)}>Ver perfil</Button>
          <details className="entregadores__menu">
            <summary aria-label={`Mais ações de ${d.name}`}>Mais</summary>
            <div role="menu">
              {d.active && <button type="button" role="menuitem" onClick={() => onEdit(d)}>Editar cadastro</button>}
              <button type="button" role="menuitem" disabled={!!busy} onClick={() => void toggle(d, "active")}>{d.active ? "Desativar" : "Reativar"}</button>
              {owner && <button type="button" role="menuitem" className="entregadores__danger" onClick={() => onRemove(d)}>Excluir</button>}
            </div>
          </details>
        </div>
      </li>)}
    </ul>
  </>;
}
