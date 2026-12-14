"use client";

import { BUSINESS_GROUP_KEYS, type BusinessGroup, type PlatformAccountRow, type PlatformAccountsPage } from "@meucardapio/shared-types";
import Link from "next/link";
import { useState } from "react";
import { Button, DataTable } from "@/shared/design/components";
import { formatCents } from "@/shared/format/money";
import { Icon } from "@/shared/icons/Icon";
import { PlatformPagination, PlatformState } from "../PlatformUi";
import { SituationChip } from "./BusinessPanels";
import { contactHref, dueCaption, formatDay, GROUP_LABEL, groupHint } from "./businessModel";

type Props = {
  group: BusinessGroup;
  query: string;
  dueDays: number;
  counts: Record<BusinessGroup, number> | null;
  data: PlatformAccountsPage | null;
  loading: boolean;
  error: string | null;
  retry: () => void;
  onGroup: (group: BusinessGroup) => void;
  onSearch: (query: string) => void;
  onPage: (page: number) => void;
  /** Abre o registro de pagamento manual da loja (Cobrança). */
  onPay?: (row: PlatformAccountRow) => void;
};

/** Clientes por aba (Devendo, Perto de vencer, …): quem é, situação, plano, vencimento, pagamentos, contato e registro de pagamento. */
export function BusinessAccounts({ group, query, dueDays, counts, data, loading, error, retry, onGroup, onSearch, onPage, onPay }: Props) {
  const [draft, setDraft] = useState(query);
  return <section className="platform-panel gs-accounts" aria-label="Clientes">
    <h2>Clientes</h2>
    <div className="gs-tabs" role="tablist" aria-label="Situação dos clientes">
      {BUSINESS_GROUP_KEYS.map((g) => <button key={g} type="button" role="tab" id={`gs-tab-${g}`} aria-controls="gs-accounts-panel" aria-selected={group === g}
        className="gs-tab" onClick={() => onGroup(g)}>
        {GROUP_LABEL[g]}{" "}{counts && <span className="gs-tab__count">{counts[g].toLocaleString("pt-BR")}</span>}
      </button>)}
    </div>
    <div role="tabpanel" id="gs-accounts-panel" aria-labelledby={`gs-tab-${group}`} className="gs-accounts__panel">
      <p className="gs-note">{groupHint(group, dueDays)}</p>
      <form className="platform-filter" onSubmit={(event) => { event.preventDefault(); onSearch(draft.trim()); }}>
        <label className="platform-field">Buscar cliente<input type="search" value={draft} maxLength={100} placeholder="Nome, slug ou e-mail do dono"
          onChange={(event) => setDraft(event.target.value)} /></label>
        <Button variant="primary" type="submit">Buscar</Button>
        {query && <Button type="button" onClick={() => { setDraft(""); onSearch(""); }}>Limpar</Button>}
      </form>
      {loading || error ? <PlatformState loading={loading} error={error} retry={retry} /> : data && <>
        <p className="platform-results" role="status">{data.total} {data.total === 1 ? "loja" : "lojas"}{query ? ` para “${query}”` : ""}</p>
        {data.accounts.length === 0 ? <PlatformState>{query ? "Nenhuma loja desta aba corresponde à busca." : "Nenhuma loja nesta situação agora."}</PlatformState>
          : <DataTable label={`Clientes: ${GROUP_LABEL[group]}`} headers={["Loja", "Situação", "Plano", "Vencimento", "Último pagamento", "Total pago", "Contato e cobrança"]}>
            {data.accounts.map((row) => {
              const whatsapp = contactHref(row);
              return <tr key={row.storeId}>
                <th scope="row"><Link href={`/plataforma/lojas/${encodeURIComponent(row.storeId)}`}>{row.name}</Link><small>{row.slug}</small>
                  {row.ownerEmail && <small>{row.ownerEmail}</small>}<small>cliente desde {formatDay(row.createdAt)}</small></th>
                <td><SituationChip situation={row.situation} /></td>
                <td>{row.planName ?? "—"}{row.priceCents !== null && <small>{formatCents(row.priceCents)} por mês</small>}</td>
                <td>{formatDay(row.dueAt)}{row.daysToDue !== null && <small>{dueCaption(row)}</small>}</td>
                <td>{row.lastPaymentAt ? <>{formatDay(row.lastPaymentAt)}{row.lastPaymentCents !== null && <small>{formatCents(row.lastPaymentCents)}</small>}</> : "nunca pagou"}</td>
                <td className="gs-num">{formatCents(row.paidTotalCents)}</td>
                <td><div className="gs-row-actions">{whatsapp
                  ? <a className="gs-contact" href={whatsapp} target="_blank" rel="noreferrer" aria-label={`WhatsApp de ${row.name}`}><Icon name="whatsapp" size={16} />WhatsApp</a>
                  : <small>sem WhatsApp</small>}
                  {onPay && <Button variant="quiet" className="gs-pay" onClick={() => onPay(row)} aria-label={`Registrar pagamento de ${row.name}`}>Registrar pagamento</Button>}
                </div></td>
              </tr>;
            })}
          </DataTable>}
        <PlatformPagination page={data.page} pageSize={data.pageSize} total={data.total} onChange={onPage} />
      </>}
    </div>
  </section>;
}
