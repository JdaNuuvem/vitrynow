"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { TABLE_PAID_AWAITING_LABEL, TABLE_STATUS_LABEL, type TableStatus } from "@meucardapio/shared-types";
import { statusLabel } from "@/core/domain/orderLabels";
import { usePanelServices } from "@/core/services/PanelServices";
import { isResync } from "@/core/gateways/RealtimeGateway";
import { useCurrentRole } from "@/core/session/useCurrentRole";
import { formatCents } from "@/shared/format/money";
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog";
import { PageHeading } from "@/shared/design/components";
import { ServeAlert } from "./servir/ServeAlert";
import { Icon } from "@/shared/icons/Icon";
import { STATUS_TOKEN_VAR } from "@/features/salao/scene/palette";
import { operationRequest } from "./storeOperations";
import type { ReceiveBody } from "./tableClose";
import { TableCloseForm, type CloseAccount } from "./TableCloseForm";
import { RecentReceipts } from "./RecentReceipts";
import { MoveOrderDialog } from "./MoveOrderDialog";
import { TableQr } from "./TableQr";
import { acceptTableOrder, canAcceptFromTable } from "./tableAccept";
import "./operacao.css";
import { SetupHints } from "@/features/onboarding/SetupHints";
import { HowTo } from "@/features/onboarding/HowTo";

type Table = { id: string; label: string; active: boolean; position: number; qrPath: string; free: boolean; status?: TableStatus; layout?: { area?: string | null }; openedAt?: string | null; joinedToId?: string | null; waiter?: { id: string; name: string } | null; pendingOrders: number; accountOrders: number; paidAwaitingOrders?: number; accountCents: number };
type Settings = { qrOrderingEnabled: boolean; qrOrdersNeedApproval: boolean; serviceFeePercent?: number };
type Confirmation = { kind: "approval" } | { kind: "rotate"; table: Table };
type Tables = { tables: Table[]; settings: Settings };
// Conta + fechamento com divisão calculada sozinha (TableCloseForm).
type Account = CloseAccount;

const busyStatus = (s: TableStatus) => s !== "FREE" && s !== "INACTIVE" && s !== "RESERVED";

function since(iso: string | null | undefined) {
  if (!iso) return null;
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 60) return `${min} min`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} h ${min % 60} min`;
  const days = Math.floor(min / (24 * 60));
  return `${days} ${days === 1 ? "dia" : "dias"}`;
}

function statusOf(table: Table): TableStatus {
  if (table.status) return table.status;
  // Versões anteriores ao salão 3D enviavam somente disponibilidade e pedidos.
  if (!table.active) return "INACTIVE";
  if (table.pendingOrders) return "WAITING";
  return table.free ? "FREE" : "OCCUPIED";
}

function TableState({ table }: { table: Table }) {
  const status = statusOf(table);
  // P15 (auditoria de exceções): mesa recebida com prato a caminho ganha o aviso ao lado do status (o status não muda).
  return <span className="mesas__state"><i aria-hidden="true" style={{ backgroundColor: `var(${STATUS_TOKEN_VAR[status]})` }} />{TABLE_STATUS_LABEL[status]}{table.paidAwaitingOrders ? ` · ${TABLE_PAID_AWAITING_LABEL}` : ""}</span>;
}

export function MesasPage() {
  const owner = useCurrentRole() === "OWNER";
  const { realtime, orders } = usePanelServices();
  const [data, setData] = useState<Tables | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [tableId, setTableId] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [rename, setRename] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "open" | "free">("all");
  const [showDetail, setShowDetail] = useState(false);
  const [manage, setManage] = useState(false);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const selectionTrigger = useRef<HTMLButtonElement | null>(null);
  const [feeInput, setFeeInput] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [receipts, setReceipts] = useState(0); // recomeça o formulário de fechamento depois de receber
  const [closeNotice, setCloseNotice] = useState("");
  const [closeError, setCloseError] = useState(""); // recusa do servidor ao receber: junto do botão, não no topo
  const [printedQr, setPrintedQr] = useState<{ label: string; href: string } | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [confirmationError, setConfirmationError] = useState<string | null>(null);
  const [request, setRequest] = useState<{ tableId: string; text: string } | null>(null);
  const [moving, setMoving] = useState<{ id: string; code: string; tableId?: string } | null>(null); // P9: mudar o pedido de mesa
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const listRequest = useRef(0);
  const accountRequest = useRef(0);
  const selected = data?.tables.find(table => table.id === tableId);
  const selectedId = selected?.id;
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
    setAccountError(result.ok ? null : result.error);
    if (result.ok) setAccount(result.data);
  }, [accountPath]);

  useEffect(() => {
    void reload();
    return () => { listRequest.current += 1; };
  }, [reload]);
  // Salão 3D: "Fechar conta" abre esta tela já com a mesa escolhida (?mesa=<id>).
  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("mesa");
    if (fromUrl) {
      setTableId(fromUrl);
      setShowDetail(true);
    }
  }, []);
  useEffect(() => {
    if (showDetail && selectedId) detailHeading.current?.focus();
  }, [showDetail, selectedId]);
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
    if (!event?.type || isResync(event) || event.type.startsWith("order.")) {
      void reload();
      void loadAccount();
    } else if (event.type === "table.alert" || event.type === "table.updated") void reload();
  }), [realtime, reload, loadAccount]);

  async function mutate(path: string, method: string, body: unknown, message: string, inDialog = false) {
    if (busy) return false;
    setBusy(true);
    setError("");
    setNotice("");
    const result = await operationRequest<{ receipt?: { totalCents?: number; changeDueCents?: number | null; payments?: { changeDueCents: number | null }[] } }>(path, method, body);
    if (result.ok) {
      const receipt = result.data?.receipt;
      const due = (receipt?.payments ?? []).reduce((sum, p) => sum + (p.changeDueCents ?? 0), 0) || receipt?.changeDueCents || 0;
      const total = receipt?.totalCents !== undefined ? ` Total ${formatCents(receipt.totalCents)}.` : "";
      setNotice(`${message}${total}${due > 0 ? ` Troco de ${formatCents(due)}.` : ""}`);
      await reload();
      if (path.endsWith("/receive")) await loadAccount();
    } else {
      if (path.endsWith("/receive")) await loadAccount();
      if (inDialog) setConfirmationError(result.error);
      else setError(result.error);
    }
    setBusy(false);
    return result.ok;
  }

  // A10: aceitar o pedido do QR aqui mesmo (garçom só com Mesas não abre Pedidos).
  async function accept(order: { id: string; code: string }) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    const result = await acceptTableOrder(orders, order);
    if (result.ok) setNotice(result.message);
    else setError(result.error);
    await reload();
    await loadAccount();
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

  function select(table: Table, trigger: HTMLButtonElement) {
    selectionTrigger.current = trigger;
    if (table.id !== tableId) {
      setAccount(null);
      setAccountError(null);
      setTableId(table.id);
      setRename(null);
      setCloseNotice("");
      setCloseError("");
      setError("");
      setNotice("");
    }
    setShowDetail(true);
    if (table.id === tableId && showDetail) detailHeading.current?.focus();
  }

  function returnToBoard() {
    setShowDetail(false);
    requestAnimationFrame(() => {
      const target = selectionTrigger.current?.offsetParent ? selectionTrigger.current
        : document.querySelector<HTMLButtonElement>(".mesas__tile") ?? document.querySelector<HTMLButtonElement>(".mesas__filters [aria-pressed=true]");
      target?.focus();
    });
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

  // Receber: o resultado aparece ali mesmo, junto da conta (não lá no topo da página).
  async function receive(body: ReceiveBody) {
    if (!accountPath || busy) return;
    setBusy(true);
    setCloseNotice("");
    setCloseError("");
    const result = await operationRequest<{ receipt?: { totalCents?: number; changeDueCents?: number | null; payments?: { changeDueCents: number | null }[] } }>(`${accountPath}/receive`, "POST", body);
    if (result.ok) {
      const receipt = result.data?.receipt;
      const due = (receipt?.payments ?? []).reduce((sum, p) => sum + (p.changeDueCents ?? 0), 0) || receipt?.changeDueCents || 0;
      setCloseNotice(`Pagamento registrado${receipt?.totalCents !== undefined ? `: ${formatCents(receipt.totalCents)}` : ""}.${due > 0 ? ` Troco de ${formatCents(due)}.` : ""}`);
      setReceipts(n => n + 1);
      setError("");
    } else setCloseError(result.error);
    await Promise.all([reload(), loadAccount()]);
    setBusy(false);
  }

  const tables = useMemo(() => data?.tables ?? [], [data]);
  const labelOf = (id: string | null | undefined) => tables.find(t => t.id === id)?.label ?? "";
  // mesas juntas (salão 3D): a principal mostra a conta somada do grupo
  const groupCents = useMemo(() => {
    const sum = new Map<string, number>();
    for (const t of tables) sum.set(t.joinedToId ?? t.id, (sum.get(t.joinedToId ?? t.id) ?? 0) + t.accountCents);
    return sum;
  }, [tables]);
  const openTables = tables.filter((table) => table.accountOrders > 0);
  const freeTables = tables.filter((table) => statusOf(table) === "FREE");
  const visibleTables = filter === "open" ? openTables : filter === "free" ? freeTables : tables;
  const viewing = showDetail && Boolean(selected);
  const canClose = account?.table.id === tableId && account.totalCents > 0;
  // Quem fica com a taxa (a mesma regra do servidor: a mesa principal; em mesas juntas sem garçom nela, a primeira que tiver).
  const closingGroup = tables.filter((table) => (table.joinedToId ?? table.id) === (selected?.joinedToId ?? selected?.id));
  const closingWaiter = selected?.waiter === undefined ? undefined
    : (closingGroup.find((table) => !table.joinedToId)?.waiter ?? closingGroup.find((table) => table.waiter)?.waiter)?.name ?? null;
  const newName = rename?.trim() ?? "";
  return <main className="operacao mesas">
    <div className="mesas__top">
      <PageHeading title="Mesas e QR" />
      {owner && data && <button className="ds-button" type="button" aria-expanded={manage} aria-controls="mesas-admin" onClick={() => setManage(!manage)}>
        <Icon name="settings" size={16} /> Gerenciar mesas
      </button>}
    </div>
    <SetupHints screen="mesas" />
    <HowTo id="mesas" />
    <ServeAlert />
    {error && <p className="operacao__message" role="alert">{error}</p>}
    {notice && <p className="operacao__message" role="status">{notice}</p>}
    {request && <div className="operacao__message operacao__row operacao__row--spread" role="status">
      <span>{data?.tables.find(table => table.id === request.tableId)?.label ?? "Uma mesa"} {request.text}.</span>
      <span className="operacao__row">
        {tables.some(t => t.id === request.tableId) && <button className="ds-button" type="button" onClick={(event) => { const t = tables.find(x => x.id === request.tableId); if (t) select(t, event.currentTarget); setRequest(null); }}>Ver mesa</button>}
        <button className="ds-button ds-button--quiet" type="button" onClick={() => setRequest(null)}>Dispensar</button>
      </span>
    </div>}
    {!data ? error ? <button className="ds-button" type="button" onClick={reload}>Tentar novamente</button> : <p role="status">Carregando mesas…</p> : <>
      {owner && <section className="mesas__admin" id="mesas-admin" aria-label="Gerenciar mesas" hidden={!manage}>
        <form className="mesas__admin-section" onSubmit={event => {
          event.preventDefault();
          void mutate("/api/tables", "POST", { label: label.trim() }, "Mesa cadastrada.").then(ok => { if (ok) setLabel(""); });
        }}>
          <h2>Adicionar mesa</h2>
          <div className="operacao__row">
            <label>Nome da mesa<input id="mesas-new-label" required disabled={busy} maxLength={40} value={label} placeholder="Ex. Mesa 01" onChange={event => setLabel(event.target.value)} /></label>
            <button type="submit" className="ds-button ds-button--primary" disabled={busy || !label.trim()}>Adicionar</button>
          </div>
        </form>
        <section className="mesas__admin-section">
          <h2>Pedidos pelo QR</h2>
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
        </section>
      </section>}
      <div className="mesas__workspace" data-viewing={viewing}>
        <section className="mesas__board" aria-labelledby="mesas-board-title">
          <div className="operacao__row operacao__row--spread">
            <h2 id="mesas-board-title">Mesas do salão</h2>
            <button className="ds-button ds-button--quiet" type="button" disabled={busy} onClick={reload}>Atualizar</button>
          </div>
          {tables.length ? <>
            <div className="mesas__filters" role="group" aria-label="Filtrar mesas">
              <button type="button" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>Todas <b>{tables.length}</b></button>
              <button type="button" aria-pressed={filter === "open"} onClick={() => setFilter("open")}>Com conta <b>{openTables.length}</b></button>
              <button type="button" aria-pressed={filter === "free"} onClick={() => setFilter("free")}>Livres <b>{freeTables.length}</b></button>
            </div>
            {visibleTables.length ? <ul className="mesas__tiles">
              {visibleTables.map((table) => (
                <li key={table.id}>
                  <button type="button" className="mesas__tile" disabled={busy} data-status={statusOf(table)} aria-pressed={viewing && table.id === tableId}
                    onClick={(event) => select(table, event.currentTarget)}>
                    <span className="mesas__tile-top"><Icon name="mesa" size={21} /><Icon name={viewing && table.id === tableId ? "check" : "chevronRight"} size={15} /></span>
                    <strong>{table.label}</strong>
                    <TableState table={table} />
                    {table.joinedToId && <span className="mesas__area">Junta com {labelOf(table.joinedToId)}</span>}
                    {table.layout?.area && <span className="mesas__area">{table.layout.area}</span>}
                    {(() => {
                      const cents = table.joinedToId ? 0 : groupCents.get(table.id) ?? table.accountCents;
                      const time = busyStatus(statusOf(table)) ? since(table.openedAt) : null;
                      return (cents > 0 || table.pendingOrders > 0 || time) && <span className="mesas__tile-meta">
                        {cents > 0 && <span>{formatCents(cents)} em aberto</span>}
                        {time && <span>aberta há {time}</span>}
                        {table.pendingOrders > 0 && <span>{table.pendingOrders} {table.pendingOrders === 1 ? "pedido pendente" : "pedidos pendentes"}</span>}
                      </span>;
                    })()}
                  </button>
                </li>
              ))}
            </ul> : <p className="mesas__empty" role="status">{filter === "free" ? "Nenhuma mesa livre no momento." : "Nenhuma mesa com conta aberta."}</p>}
          </> : <p className="mesas__empty">Nenhuma mesa cadastrada.{owner && <> <button className="ds-button ds-button--quiet" type="button" onClick={() => { setManage(true); requestAnimationFrame(() => document.getElementById("mesas-new-label")?.focus()); }}>Adicionar mesa</button></>}</p>}
        </section>
        {selected && accountPath && <section className="operacao__card mesas__detail" aria-labelledby="mesas-detail-title" hidden={!viewing}>
          <div className="operacao__row operacao__row--spread">
            <button className="ds-button ds-button--quiet" type="button" onClick={returnToBoard}><Icon name="chevronLeft" size={16} /> Voltar às mesas</button>
            <button className="ds-button ds-button--quiet" type="button" disabled={busy} onClick={loadAccount}>Atualizar conta</button>
          </div>
          <div className="mesas__detail-heading">
            <span>Conta da mesa</span>
            <h2 id="mesas-detail-title" tabIndex={-1} ref={detailHeading}>{account?.table.id === tableId && account.table.label !== selected.label ? `Mesas ${account.table.label}` : selected.label}</h2>
            <TableState table={selected} />
            {selected.joinedToId && <p className="operacao__muted">Junta com a mesa {labelOf(selected.joinedToId)}: a conta é uma só.</p>}
          </div>
          {closeNotice && <p className="operacao__message" role="status">{closeNotice}</p>}
          {/* A conta zerou enquanto esta tela recebia (outro aparelho): sem o formulário, a recusa aparece aqui. */}
          {closeError && !canClose && <p className="operacao__message" role="alert">{closeError}</p>}
          {accountError && <p className="operacao__message" role="alert">{accountError}</p>}
          <div className="mesas__conta">
          <div className="mesas__conta-pedidos">
          {account?.table.id === tableId ? <>
            <h3 className="mesas-conta__secao">Pedidos da mesa</h3>
            {account.pendingOrders > 0 && <p className="operacao__muted">{account.pendingOrders === 1 ? "Aceite ou recuse o pedido pendente antes de receber." : `Aceite ou recuse os ${account.pendingOrders} pedidos pendentes antes de receber.`}</p>}
            {account.orders.length ? <ul className="mesas-pedidos">
              {account.orders.map(order => <li key={order.id}>
                <div className="mesas-pedidos__topo">
                  <strong>Pedido {order.code}</strong>
                  <span className="operacao__muted">{statusLabel(order.status)}{order.createdAt ? ` · ${new Date(order.createdAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : ""}</span>
                  <strong className="mesas-pedidos__total">{formatCents(order.totalCents)}</strong>
                </div>
                {canAcceptFromTable(order) && <button className="ds-button ds-button--primary" type="button" disabled={busy} onClick={() => void accept(order)}>Aceitar pedido</button>}
                {order.items?.length ? <ul className="mesas-pedidos__itens">
                  {order.items.map((item, i) => <li key={i}><span>{item.quantity}× {item.productName}{item.additionals?.length ? ` (+ ${item.additionals.join(", ")})` : ""}</span><span>{formatCents(item.lineTotalCents ?? item.unitPriceCents * item.quantity)}</span></li>)}
                </ul> : null}
                {/* P9: lançado na mesa errada ou o cliente mudou de lugar. */}
                <div className="operacao__row">
                  <button className="ds-button ds-button--quiet" type="button" disabled={busy} onClick={() => setMoving({ id: order.id, code: order.code, tableId: order.tableId })}>Mudar de mesa</button>
                </div>
              </li>)}
            </ul> : <p className="operacao__muted">Nenhum pedido em aberto.</p>}
            {/* P8: estornar um recebimento reabre a conta (só o dono, com motivo e código de segurança). */}
            <RecentReceipts receipts={account.recentReceipts ?? []} owner={owner} busy={busy} onReversed={message => {
              setCloseNotice(message);
              setReceipts(n => n + 1);
              void Promise.all([reload(), loadAccount()]);
            }} />
          </> : !accountError && <p role="status">Carregando conta…</p>}
          <details className="mesas__tools" key={selected.id}>
            <summary>{owner ? "QR e ajustes da mesa" : "QR e cardápio da mesa"} <Icon name="chevronDown" size={16} /></summary>
            <div className="mesas__tools-body">
              <div className="operacao__row">
                {selected.active && <button className="ds-button" type="button" onClick={() => setPrintedQr({ label: selected.label, href: new URL(selected.qrPath, window.location.origin).href })}>Ver código QR</button>}
                <button className="ds-button" type="button" onClick={() => copyLink(selected.qrPath)}>Copiar link</button>
                {/* NFC da mesa: abre o linktree da mesa (pedido, vídeos, reserva e redes), e o pedido já sai para esta mesa. */}
                <button className="ds-button" type="button" title="Grave este link na etiqueta NFC da mesa" onClick={() => copyLink(`${selected.qrPath}/links`)}>Copiar link do NFC</button>
                {selected.active && <Link className="ds-button" href={selected.qrPath} target="_blank" rel="noreferrer">Abrir cardápio</Link>}
              </div>
              {owner && <>
                <form className="operacao__row" onSubmit={event => {
                  event.preventDefault();
                  if (newName && newName !== selected.label) void mutate(accountPath, "PATCH", { label: newName }, "Nome da mesa atualizado.").then(ok => { if (ok) setRename(null); });
                }}>
                  <label>Nome<input required disabled={busy} maxLength={40} value={rename ?? selected.label} onChange={event => setRename(event.target.value)} /></label>
                  <button className="ds-button" type="submit" disabled={busy || !newName || newName === selected.label}>Renomear</button>
                </form>
                <div className="operacao__row">
                  <button className="ds-button" type="button" disabled={busy} onClick={() => mutate(accountPath, "PATCH", { active: !selected.active }, selected.active ? "Mesa desativada." : "Mesa ativada.")}>{selected.active ? "Desativar" : "Ativar"}</button>
                  <button className="ds-button" type="button" disabled={busy} onClick={() => confirm({ kind: "rotate", table: selected })}>Trocar QR</button>
                </div>
              </>}
            </div>
          </details>
          </div>
          {account && canClose && <div className="mesas__conta-fechar">
            <h3 className="mesas-conta__secao">Fechar a conta</h3>
            <TableCloseForm key={`${account.table.id}:${receipts}`} account={account} feePercent={feePercent} busy={busy} serverError={closeError} waiterName={closingWaiter} onReceive={body => void receive(body)} />
          </div>}
          </div>
        </section>}
      </div>
    </>}
    {printedQr && <TableQr {...printedQr} onClose={() => setPrintedQr(null)} />}
    {moving && <MoveOrderDialog order={moving}
      tables={tables.filter(t => t.active && t.id !== (moving.tableId ?? tableId)).map(t => ({ id: t.id, label: t.label }))}
      onClose={() => setMoving(null)}
      onMoved={message => {
        setMoving(null);
        setCloseNotice(message);
        setReceipts(n => n + 1);
        void Promise.all([reload(), loadAccount()]);
      }} />}
    <ConfirmDialog open={confirmation !== null} busy={busy} error={confirmationError}
      title={confirmation?.kind === "approval" ? "Desativar o aceite da equipe?" : "Gerar um novo código QR?"}
      message={confirmation?.kind === "approval" ? "Pedidos feitos pelo QR seguirão direto para a cozinha." : "O código QR e o link anteriores deixarão de abrir o cardápio da mesa."}
      confirmLabel={confirmation?.kind === "approval" ? "Desativar aceite" : "Gerar novo QR"}
      onConfirm={runConfirmation} onCancel={() => { if (!busy) confirm(null); }} />
  </main>;
}
