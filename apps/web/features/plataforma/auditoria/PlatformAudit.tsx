"use client";

import type { PlatformAuditAction, PlatformAuditEntry, PlatformAuditPage } from "@meucardapio/shared-types";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo, useState, type FormEvent } from "react";
import { Button, DataTable, StateMessage } from "@/shared/design/components";
import { Tabs } from "@/shared/design/Tabs";
import { usePlatform } from "../PlatformShell";
import { platformDate, PlatformHeading, PlatformPagination, PlatformState } from "../PlatformUi";
import { usePlatformResource } from "../usePlatformResource";
import { auditApi } from "./auditApi";
import {
  actionLabel,
  actionOptionLabel,
  actionsForKind,
  auditDetails,
  auditFiltersSearch,
  KIND_HINT,
  KIND_TABS,
  readAuditFilters,
  reasonCaption,
  ROLE_LABEL,
  type AuditFilters,
  type AuditKindFilter,
} from "./auditModel";
import "./auditoria.css";

// AUDITORIA DA PLATAFORMA (só ADMIN): o que a equipe fez, quando e com que motivo. Os registros são imutáveis (trigger no banco).

export function PlatformAudit() {
  const { session } = usePlatform();
  if (session.role !== "ADMIN") {
    return <>
      <PlatformHeading title="Auditoria" />
      <StateMessage tone="warning" title="Só administradores da plataforma veem a auditoria da equipe." />
    </>;
  }
  return <AuditLog />;
}

function AuditLog() {
  const router = useRouter();
  const search = useSearchParams().toString();
  const filters = useMemo(() => readAuditFilters(new URLSearchParams(search)), [search]);
  const load = useCallback(() => auditApi.list(filters), [filters]);
  const { data, error, loading, reload } = usePlatformResource(load);

  const go = (next: AuditFilters) => {
    const query = auditFiltersSearch(next);
    router.replace(query ? `/plataforma/auditoria?${query}` : "/plataforma/auditoria", { scroll: false });
  };

  return <>
    <PlatformHeading title="Auditoria"
      description="Tudo o que a equipe fez na plataforma: quem, quando, em qual loja e com que motivo. Estes registros não podem ser alterados nem apagados, e abrir esta tela também fica registrado." />
    <section className="platform-panel au-panel">
      <Tabs label="Tipo de registro" items={KIND_TABS} selected={filters.kind}
        onSelect={(kind: AuditKindFilter) => go({ ...filters, kind, action: undefined, page: 1 })}>
        <div className="au-tab">
          <p className="au-hint">{KIND_HINT[filters.kind]}</p>
          {filters.storeId && <p className="au-store" role="status">
            Só a loja <strong>{data?.filteredStore?.name ?? (data ? "removida" : "…")}</strong>
            <Button variant="quiet" onClick={() => go({ ...filters, storeId: undefined, page: 1 })}>Ver todas as lojas</Button>
          </p>}
          <AuditFiltersForm key={search} filters={filters} staff={data?.staff ?? []} onApply={go} />
          <AuditResults filters={filters} data={data} loading={loading} error={error} retry={reload} onPage={(page) => go({ ...filters, page })} />
        </div>
      </Tabs>
    </section>
  </>;
}

function AuditFiltersForm({ filters, staff, onApply }: { filters: AuditFilters; staff: PlatformAuditPage["staff"]; onApply: (next: AuditFilters) => void }) {
  const [adminId, setAdminId] = useState(filters.adminId ?? "");
  const [action, setAction] = useState<PlatformAuditAction | "">(filters.action ?? "");
  const [from, setFrom] = useState(filters.from ?? "");
  const [to, setTo] = useState(filters.to ?? "");
  const [problem, setProblem] = useState("");
  const actions = actionsForKind(filters.kind);
  const filtered = Boolean(filters.adminId || filters.action || filters.from || filters.to);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (from && to && from > to) { setProblem("A data inicial vem depois da final."); return; }
    setProblem("");
    onApply({ ...filters, adminId: adminId || undefined, action: action || undefined, from: from || undefined, to: to || undefined, page: 1 });
  }

  return <form className="au-filters" onSubmit={submit} aria-label="Filtros da auditoria">
    <label className="platform-field">Pessoa<select value={adminId} onChange={(event) => setAdminId(event.target.value)}>
      <option value="">Toda a equipe</option>
      {staff.map((person) => <option key={person.id} value={person.id}>{person.email}{person.disabled ? " (desativado)" : ""}</option>)}
      {filters.adminId && !staff.some((person) => person.id === filters.adminId) && <option value={filters.adminId}>Pessoa escolhida</option>}
    </select></label>
    <label className="platform-field">Ação<select value={action} onChange={(event) => setAction(event.target.value as PlatformAuditAction | "")}>
      <option value="">Todas desta aba</option>
      {actions.map((item) => <option key={item} value={item}>{actionOptionLabel(item)}</option>)}
    </select></label>
    <label className="platform-field">De<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
    <label className="platform-field">Até<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
    <div className="au-filters__buttons">
      <Button variant="primary" type="submit">Filtrar</Button>
      {filtered && <Button type="button" onClick={() => onApply({ kind: filters.kind, storeId: filters.storeId, page: 1 })}>Limpar filtros</Button>}
    </div>
    {problem && <p className="platform-message platform-message--error au-filters__problem" role="alert">{problem}</p>}
  </form>;
}

function AuditResults({ filters, data, loading, error, retry, onPage }: {
  filters: AuditFilters; data: PlatformAuditPage | null; loading: boolean; error: string | null; retry: () => void; onPage: (page: number) => void;
}) {
  if (loading || error || !data) return <PlatformState loading={loading} error={error} retry={retry} />;
  const narrowed = Boolean(filters.adminId || filters.action || filters.from || filters.to || filters.storeId);
  return <>
    <p className="platform-results" role="status">{data.total.toLocaleString("pt-BR")} {data.total === 1 ? "registro" : "registros"}</p>
    {data.entries.length === 0
      ? <PlatformState>{narrowed ? "Nenhum registro com estes filtros." : "Nenhum registro deste tipo ainda."}</PlatformState>
      : <DataTable label="Registros da equipe" headers={["Quando", "Quem", "O que fez", "Loja", "Detalhes"]}>
        {data.entries.map((entry) => <AuditRow key={entry.id} entry={entry} planNames={data.planNames} />)}
      </DataTable>}
    <PlatformPagination page={data.page} pageSize={data.pageSize} total={data.total} onChange={onPage} />
  </>;
}

function AuditRow({ entry, planNames }: { entry: PlatformAuditEntry; planNames: Record<string, string> }) {
  const details = auditDetails(entry, planNames);
  return <tr>
    <th scope="row" className="au-when">{platformDate(entry.createdAt)}</th>
    <td>{entry.admin.email}<small>{ROLE_LABEL[entry.admin.role]}</small></td>
    <td className="au-what">{actionLabel(entry.action)}</td>
    <td>{entry.store
      ? <><Link href={`/plataforma/lojas/${encodeURIComponent(entry.store.id)}`}>{entry.store.name}</Link><small>{entry.store.slug}</small></>
      : entry.storeId ? <small>loja removida</small> : "—"}</td>
    <td className="au-details">
      {details && <span>{details}</span>}
      {entry.reason && <span><strong>{reasonCaption(entry.action)}:</strong> {entry.reason}</span>}
      {!details && !entry.reason && "—"}
    </td>
  </tr>;
}
