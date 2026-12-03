"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { TABLE_STATUS_LABEL, type TableStatus } from "@meucardapio/shared-types";
import { statusLabel } from "@/core/domain/orderLabels";
import { usePanelServices } from "@/core/services/PanelServices";
import { useCurrentRole } from "@/core/session/useCurrentRole";
import { formatCents } from "@/shared/format/money";
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog";
import { PageHeading, StatusBadge } from "@/shared/design/components";
import { operationRequest } from "./storeOperations";
import type { ReceiveBody } from "./tableClose";
import { TableCloseForm, type CloseAccount } from "./TableCloseForm";
import { TableQr } from "./TableQr";
import "./operacao.css";
import { SetupHints } from "@/features/onboarding/SetupHints";
import { HowTo } from "@/features/onboarding/HowTo";

// MESAS: visão geral (resumo + todas as mesas com o status de cada uma) e, ao escolher uma mesa, a CONTA organizada
// (pedidos com os itens, fechamento com divisão calculada sozinha em TableCloseForm) e os ajustes da mesa (QR, nome).

type Table = {
  id: string; label: string; active: boolean; position: number; qrPath: string; free: boolean;
  pendingOrders: number; accountOrders: number; accountCents: number;
  status?: TableStatus; openedAt?: string | null; joinedToId?: string | null;
};
type Settings = { qrOrderingEnabled: boolean; qrOrdersNeedApproval: boolean; serviceFeePercent?: number };
type Confirmation = { kind: "approval" } | { kind: "rotate"; table: Table };
type Tables = { tables: Table[]; settings: Settings };
type Account = CloseAccount;
type Filter = "ALL" | "BUSY" | "FREE";

const STATUS_TONE: Record<TableStatus, "neutral" | "success" | "warning" | "danger" | "info"> = {
  FREE: "success", OCCUPIED: "danger", WAITING: "info", RESERVED: "warning", CALL_WAITER: "warning", ASK_BILL: "warning", INACTIVE: "neutral",
};
const statusOf = (t: Table): TableStatus => t.status ?? (!t.active ? "INACTIVE" : t.free ? "FREE" : t.pendingOrders > 0 ? "WAITING" : "OCCUPIED");
const busyStatus = (s: TableStatus) => s !== "FREE" && s !== "INACTIVE" && s !== "RESERVED";

function since(iso: string | null | undefined) {
  if (!iso) return null;
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 60) return `${min} min`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} h ${min % 60} min`;
  const days = Math.floor(min / (24 * 60));
  return `${days} ${days === 1 ? "dia" : "dias"}`;
}

export function MesasPage() {
  const owner = useCurrentRole() === "OWNER";
  const { realtime } = usePanelServices();
  const [data, setData] = useState<Tables | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [tableId, setTableId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [label, setLabel] = useState("");
  const [rename, setRename] = useState("");
  const [feeInput, setFeeInput] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [receipts, setReceipts] = useState(0); // recomeça o formulário de fechamento depois de receber
  const [printedQr, setPrintedQr] = useState<{ label: string; href: string } | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [confirmationError, setConfirmationError] = useState<string | null>(null);
  const [request, setRequest] = useState<{ tableId: string; text: string } | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [closeNotice, setCloseNotice] = useState("");
  const listRequest = useRef(0);
  const accountRequest = useRef(0);
  const accountCard = useRef<HTMLElement>(null);
  const selected = data?.tables.find(table => table.id === tableId);
  const accountPath = tableId ? `/api/tables/${encodeURIComponent(tableId)}` : null;

  const reload = useCallback(async () => {
    const version = ++listRequest.current;
    const result = await operationRequest<Tables>("/api/tables");
    if (version !== listRequest.current) return;
    if (result.ok) setData(result.data);
    else setError(result.error);
  }, []);

  const loadAccount = useCallback(async () => {
    if (!accountPath) return;
    const version = ++accountRequest.current;
    const result = await operationRequest<Account>(`${accountPath}/account`);
    if (version !== accountRequest.current) return;
    if (result.ok) setAccount(result.data);
    else setError(result.error);
  }, [accountPath]);

  useEffect(() => {
    void reload();
    return () => { listRequest.current += 1; };
  }, [reload]);
  // Salão 3D: "Fechar conta" abre esta tela já com a mesa escolhida (?mesa=<id>).
  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("mesa");
    if (fromUrl) setTableId(fromUrl);
  }, []);
  useEffect(() => {
    void loadAccount();
    return () => { accountRequest.current += 1; };
  }, [loadAccount]);
  useEffect(() => realtime.subscribe(event => {
    if (event?.type === "table.alert" && event.tableId) {
      const text = event.kind === "CALL_WAITER" ? "chamou o atendente"
        : event.kind === "ASK_BILL" ? "pediu a conta" : "tem vários pedidos pendentes";
      setRequest({ tableId: event.tableId, text });
    }
    if (!event?.type || event.type.startsWith("order.") || event.type === "table.updated" || event.type === "table.alert") {
      void reload();
      void loadAccount();
    }
  }), [realtime, reload, loadAccount]);

  async function mutate(path: string, method: string, body: unknown, message: string, inDialog = false) {
    if (busy) return false;
    setBusy(true);
    setError("");
    setNotice("");
    const result = await operationRequest(path, method, body);
    if (result.ok) {
      setNotice(message);
      await reload();
    } else if (inDialog) setConfirmationError(result.error);
    else setError(result.error);
    setBusy(false);
    return result.ok;
  }

  // Receber: o resultado aparece ali mesmo, junto da conta (não lá no topo da página).
  async function receive(body: ReceiveBody) {
    if (!accountPath || busy) return;
    setBusy(true);
    setCloseNotice("");
    const result = await operationRequest<{ receipt?: { totalCents?: number; changeDueCents?: number | null; payments?: { changeDueCents: number | null }[] } }>(`${accountPath}/receive`, "POST", body);
    if (result.ok) {
      const receipt = result.data?.receipt;
      const due = (receipt?.payments ?? []).reduce((sum, p) => sum + (p.changeDueCents ?? 0), 0) || receipt?.changeDueCents || 0;
      setCloseNotice(`Pagamento registrado${receipt?.totalCents !== undefined ? `: ${formatCents(receipt.totalCents)}` : ""}.${due > 0 ? ` Troco de ${formatCents(due)}.` : ""}`);
      setReceipts(n => n + 1);
      setError("");
    } else setError(result.error);
    await Promise.all([reload(), loadAccount()]);
    setBusy(false);
  }

  function confirm(action: Confirmation | null) {
    setConfirmation(action);
    setConfirmationError(null);
  }

  async function runConfirmation() {
    if (!confirmation) return;
    const ok = confirmation.kind === "approval"
      ? await mutate("/api/store/qr-settings", "POST", { qrOrdersNeedApproval: false, confirmNoApproval: true }, "Configuração salva.", true)
      : await mutate(`/api/tables/${encodeURIComponent(confirmation.table.id)}/regenerate-qr`, "POST", undefined, "Novo link gerado.", true);
    if (ok) confirm(null);
  }

  function select(table: Table) {
    if (table.id !== tableId) setAccount(null);
    setTableId(table.id);
    setRename(table.label);
    setError("");
    setNotice("");
    setCloseNotice("");
    // no celular a conta fica embaixo da lista: leva até ela
    if (window.matchMedia("(max-width: 800px)").matches) window.setTimeout(() => accountCard.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }

  async function copyLink(path: string) {
    try {
      await navigator.clipboard.writeText(new URL(path, window.location.origin).href);
      setNotice("Link copiado.");
      setError("");
    } catch {
      setError("Não foi possível copiar o link. Use Abrir cardápio para copiá-lo na barra de endereço.");
    }
  }

  const feePercent = data?.settings.serviceFeePercent ?? 0;
  const tables = useMemo(() => data?.tables ?? [], [data]);
  const labelOf = (id: string | null | undefined) => tables.find(t => t.id === id)?.label ?? "";
  // mesas juntas (salão 3D): a principal mostra a conta somada do grupo
  const groupCents = useMemo(() => {
    const sum = new Map<string, number>();
    for (const t of tables) sum.set(t.joinedToId ?? t.id, (sum.get(t.joinedToId ?? t.id) ?? 0) + t.accountCents);
    return sum;
  }, [tables]);
  const counts = useMemo(() => ({
    busy: tables.filter(t => busyStatus(statusOf(t))).length,
    free: tables.filter(t => statusOf(t) === "FREE").length,
    open: tables.reduce((sum, t) => sum + t.accountCents, 0),
    pending: tables.reduce((sum, t) => sum + t.pendingOrders, 0),
  }), [tables]);
  const shown = tables.filter(t => filter === "ALL" || (filter === "BUSY" ? busyStatus(statusOf(t)) : statusOf(t) === "FREE"));

  return <main className="operacao">
    <PageHeading title="Mesas" description="Veja todas as mesas, abra a conta de uma delas e receba. A divisão da conta é calculada sozinha." />
    <SetupHints screen="mesas" />
    <HowTo id="mesas" />
    {error && <p className="operacao__message" role="alert">{error}</p>}
    {notice && <p className="operacao__message" role="status">{notice}</p>}
    {request && <div className="operacao__message operacao__row operacao__row--spread" role="status">
      <span>{labelOf(request.tableId) || "Uma mesa"} {request.text}.</span>
      <span className="operacao__row">
        <button className="ds-button" type="button" onClick={() => { const t = tables.find(x => x.id === request.tableId); if (t) select(t); setRequest(null); }}>Ver mesa</button>
        <button className="ds-button ds-button--quiet" type="button" onClick={() => setRequest(null)}>Dispensar</button>
      </span>
    </div>}
    {!data ? error ? <button className="ds-button" type="button" onClick={reload}>Tentar novamente</button> : <p role="status">Carregando mesas…</p> : <>
      <div className="mesas-resumo" aria-label="Resumo das mesas">
        <div><span>Ocupadas</span><strong>{counts.busy}</strong></div>
        <div><span>Livres</span><strong>{counts.free}</strong></div>
        <div><span>Em aberto</span><strong>{formatCents(counts.open)}</strong></div>
        <div data-alert={counts.pending > 0}><span>Pedidos para aceitar</span><strong>{counts.pending}</strong>{counts.pending > 0 && <Link href="/dashboard/pedidos">Aceitar</Link>}</div>
      </div>

      <div className="mesas-layout">
          <section className="operacao__card mesas-lista">
            <div className="operacao__row operacao__row--spread">
              <h2>Mesas</h2>
              <div className="mesas-filtro" role="group" aria-label="Mostrar">
                {([["ALL", `Todas (${tables.length})`], ["BUSY", `Ocupadas (${counts.busy})`], ["FREE", `Livres (${counts.free})`]] as [Filter, string][]).map(([value, text]) =>
                  <button key={value} type="button" className="mesas-filtro__item" aria-pressed={filter === value} onClick={() => setFilter(value)}>{text}</button>)}
              </div>
            </div>
            {!tables.length ? <p className="operacao__muted">Nenhuma mesa cadastrada.</p>
              : !shown.length ? <p className="operacao__muted">Nenhuma mesa aqui agora.</p>
              : <ul className="mesas-grade">
                {shown.map(table => {
                  const status = statusOf(table);
                  const joinedTo = table.joinedToId ? labelOf(table.joinedToId) : "";
                  const cents = table.joinedToId ? 0 : groupCents.get(table.id) ?? table.accountCents;
                  const time = busyStatus(status) ? since(table.openedAt) : null;
                  return <li key={table.id}>
                    <button type="button" className="mesas-grade__mesa" data-status={status} aria-pressed={table.id === tableId} onClick={() => select(table)}>
                      <span className="mesas-grade__nome">{table.label}</span>
                      <StatusBadge tone={STATUS_TONE[status]}>{joinedTo ? `Junta com ${joinedTo}` : TABLE_STATUS_LABEL[status]}</StatusBadge>
                      {cents > 0 ? <strong className="mesas-grade__valor">{formatCents(cents)}</strong> : null}
                      {(time || table.pendingOrders > 0) && <small>{[time ? `aberta há ${time}` : null, table.pendingOrders > 0 ? `${table.pendingOrders} para aceitar` : null].filter(Boolean).join(" · ")}</small>}
                    </button>
                  </li>;
                })}
              </ul>}
            <button className="ds-button ds-button--quiet" type="button" onClick={reload}>Atualizar lista</button>
          </section>

        <section className="operacao__card mesas-conta" ref={accountCard} aria-label="Conta da mesa">
          {!selected || !accountPath ? <div className="mesas-conta__vazia">
            <h2>Conta da mesa</h2>
            <p className="operacao__muted">Toque numa mesa da lista para ver os pedidos e receber.</p>
          </div> : <>
            <header className="mesas-conta__topo">
              <div>
                <h2>{account?.table.id && account.table.label !== selected.label ? `Mesas ${account.table.label}` : `Mesa ${selected.label}`}</h2>
                <StatusBadge tone={STATUS_TONE[statusOf(selected)]}>{TABLE_STATUS_LABEL[statusOf(selected)]}</StatusBadge>
                {selected.joinedToId && <p className="operacao__muted">Junta com a mesa {labelOf(selected.joinedToId)}: a conta é uma só.</p>}
              </div>
              <button className="ds-button" type="button" disabled={busy} onClick={loadAccount}>Atualizar conta</button>
            </header>

            {closeNotice && <p className="operacao__message" role="status">{closeNotice}</p>}

            {!account ? <p role="status">Carregando conta…</p> : <>
              <h3 className="mesas-conta__secao">Pedidos</h3>
              {account.orders.length ? <ul className="mesas-pedidos">
                {account.orders.map(order => <li key={order.id}>
                  <div className="mesas-pedidos__topo">
                    <strong>Pedido {order.code}</strong>
                    <span className="operacao__muted">{statusLabel(order.status)}{order.createdAt ? ` · ${new Date(order.createdAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : ""}</span>
                    <strong className="mesas-pedidos__total">{formatCents(order.totalCents)}</strong>
                  </div>
                  {order.items?.length ? <ul className="mesas-pedidos__itens">
                    {order.items.map((item, i) => <li key={i}><span>{item.quantity}× {item.productName}</span><span>{formatCents(item.unitPriceCents * item.quantity)}</span></li>)}
                  </ul> : null}
                </li>)}
              </ul> : <p className="operacao__muted">{account.pendingOrders ? `${account.pendingOrders} pedido(s) aguardando aceite.` : "Nenhum pedido em aberto."}</p>}

              {account.totalCents > 0 && <>
                <h3 className="mesas-conta__secao">Fechar a conta</h3>
                <TableCloseForm key={`${account.table.id}:${receipts}`} account={account} feePercent={feePercent} busy={busy} onReceive={body => void receive(body)} />
              </>}
            </>}

            <details className="mesas-ajustes">
              <summary>QR e ajustes da mesa {selected.label}</summary>
              <div className="operacao__row">
                {selected.active && <button className="ds-button" type="button" onClick={() => setPrintedQr({ label: selected.label, href: new URL(selected.qrPath, window.location.origin).href })}>Ver código QR</button>}
                <button className="ds-button" type="button" onClick={() => copyLink(selected.qrPath)}>Copiar link</button>
                {selected.active && <Link className="ds-button" href={selected.qrPath} target="_blank" rel="noreferrer">Abrir cardápio</Link>}
              </div>
              {owner && <>
                <form className="operacao__row" onSubmit={event => { event.preventDefault(); void mutate(accountPath, "PATCH", { label: rename.trim() }, "Nome da mesa atualizado."); }}>
                  <label>Nome<input required maxLength={40} value={rename} onChange={event => setRename(event.target.value)} /></label>
                  <button className="ds-button" type="submit" disabled={busy || !rename.trim() || rename.trim() === selected.label}>Renomear</button>
                </form>
                <div className="operacao__row">
                  <button className="ds-button" type="button" disabled={busy} onClick={() => mutate(accountPath, "PATCH", { active: !selected.active }, selected.active ? "Mesa desativada." : "Mesa ativada.")}>{selected.active ? "Desativar" : "Ativar"}</button>
                  <button className="ds-button" type="button" disabled={busy} onClick={() => confirm({ kind: "rotate", table: selected })}>Trocar QR</button>
                </div>
              </>}
            </details>
          </>}
        </section>

        <div className="mesas-admin">
          {owner && <form className="operacao__card" onSubmit={event => {
            event.preventDefault();
            void mutate("/api/tables", "POST", { label: label.trim() }, "Mesa cadastrada.").then(ok => { if (ok) setLabel(""); });
          }}>
            <h2>Adicionar mesa</h2>
            <div className="operacao__row">
              <label>Nome da mesa<input required maxLength={40} value={label} placeholder="Ex. Mesa 01" onChange={event => setLabel(event.target.value)} /></label>
              <button type="submit" className="ds-button ds-button--primary" disabled={busy || !label.trim()}>Adicionar</button>
            </div>
          </form>}

          {owner && <section className="operacao__card">
            <h2>Pedidos pelo QR e taxa de serviço</h2>
            <label className="operacao__check"><input type="checkbox" checked={data.settings.qrOrderingEnabled} disabled={busy} onChange={event => void mutate("/api/store/qr-settings", "POST", { qrOrderingEnabled: event.target.checked }, "Configuração salva.")} /> Aceitar pedidos pelo cardápio da mesa</label>
            <label className="operacao__check"><input type="checkbox" checked={data.settings.qrOrdersNeedApproval} disabled={busy} onChange={event => {
              const needsApproval = event.target.checked;
              if (!needsApproval) confirm({ kind: "approval" });
              else void mutate("/api/store/qr-settings", "POST", { qrOrdersNeedApproval: true }, "Configuração salva.");
            }} /> Exigir aceite da equipe</label>
            <form className="operacao__row" onSubmit={event => {
              event.preventDefault();
              const percent = Number(feeInput);
              if (feeInput === null || feeInput.trim() === "" || !Number.isInteger(percent) || percent < 0 || percent > 30) { setError("A taxa de serviço vai de 0 a 30%."); return; }
              void mutate("/api/store/qr-settings", "POST", { serviceFeePercent: percent }, "Taxa de serviço salva.").then(ok => { if (ok) setFeeInput(null); });
            }}>
              <label>Taxa de serviço sugerida (%)<input type="number" min={0} max={30} step={1} value={feeInput ?? String(feePercent)} disabled={busy} onChange={event => setFeeInput(event.target.value)} /></label>
              <button className="ds-button ds-button--primary" type="submit" disabled={busy || feeInput === null || feeInput === String(feePercent)}>Salvar</button>
            </form>
            <p className="operacao__muted">Vem marcada no fechamento da mesa e pode ser tirada em cada conta. 0 = a loja não cobra.</p>
          </section>}
        </div>
      </div>
    </>}
    {printedQr && <TableQr {...printedQr} onClose={() => setPrintedQr(null)} />}
    <ConfirmDialog open={confirmation !== null} busy={busy} error={confirmationError}
      title={confirmation?.kind === "approval" ? "Desativar o aceite da equipe?" : "Gerar um novo código QR?"}
      message={confirmation?.kind === "approval" ? "Pedidos feitos pelo QR seguirão direto para a cozinha." : "O código QR e o link anteriores deixarão de abrir o cardápio da mesa."}
      confirmLabel={confirmation?.kind === "approval" ? "Desativar aceite" : "Gerar novo QR"}
      onConfirm={runConfirmation} onCancel={() => { if (!busy) confirm(null); }} />
  </main>;
}
