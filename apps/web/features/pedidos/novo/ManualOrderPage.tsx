"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { DISCOUNT_REASON_LABELS, type ManualOrderInput, type ManualOrderResult } from "@/core/domain/manualOrder";
import { useStaffFunction } from "@/core/session/staffFunction";
import { useCurrentRole } from "@/core/session/useCurrentRole";
import { usePanelServices } from "@/core/services/PanelServices";
import { useStore, useStoreActions, useStoreCatalog } from "@/features/shell/StoreProvider";
import { formatCents } from "@/shared/format/money";
import { MoneyInput } from "@/shared/ui/MoneyInput";
import { maskPhoneInput, PHONE_INPUT_PROPS } from "@/shared/format/phone";
import { Icon } from "@/shared/icons/Icon";
import { choiceLabels, lineChoicesValid, orderNeedsUpdatedCatalog } from "@/features/loja/productOptions";
import { ManualCatalog, ManualItemDialog } from "./ManualCatalog";
import { addSimpleLine, clearOpening, initialFields, isSimpleProduct, lineCents, openingKey, toManualInput, type DraftLine, type ManualFields } from "./manualOrder";
import { tableDisplayName } from "@/features/loja/publicPaths";
import { useOrderTables, type OrderTable } from "./useOrderTables";
import { isDeviceOffline, OFFLINE_SEND_MESSAGE } from "@/shared/net/deviceOnline";
import { orderHash } from "@/shared/format/orderCode";
import "./manual-order.css";

const reasonLabels = DISCOUNT_REASON_LABELS; // fonte única em core/domain/manualOrder (também no fechamento da mesa)
const paymentLabels = {
  DINHEIRO: "Dinheiro", PIX: "Pix presencial", CREDITO: "Crédito", DEBITO: "Débito",
  VR: "Vale-refeição", VA: "Vale-alimentação",
};
type Attempt = { key: string; input: ManualOrderInput };
const unknownResult = "Ainda não foi possível confirmar o lançamento. Tente novamente com os mesmos dados.";
const orderHref = (id: string) => "/dashboard/pedidos?pedido=" + encodeURIComponent(id);
// P6: no modo "acrescentar" não há chave de repetição; resposta perdida pede para conferir o pedido antes de tentar de novo.
const unknownAddResult = "Não deu para confirmar se os itens entraram. Abra o pedido e confira antes de tentar de novo.";
const WAITER_HREF = "/dashboard/mesas/garcom";
type AddTarget = { id: string; code: string };
// P12 (D4): o servidor recusa produto esgotado (manual ou pelo estoque) até o funcionário confirmar; os nomes vêm em `details.items`.
const soldOutNames = (details: unknown): string[] => {
  const items = (details as { items?: { name?: unknown }[] } | undefined)?.items;
  return Array.isArray(items) ? items.map((item) => (typeof item?.name === "string" ? item.name : "")).filter(Boolean) : [];
};

// Escolher a mesa: no alto da página, antes do cardápio (o garçom anda com o celular na mão e escolhe a mesa primeiro).
function TablePicker({ tables, loading, error, value, disabled, onChange }: { tables: OrderTable[]; loading: boolean; error: string; value: string; disabled: boolean; onChange: (id: string) => void }) {
  const chosen = tables.find((table) => table.id === value);
  return <div className="manual-table">
    <label>Mesa que você está atendendo<select value={chosen ? value : ""} disabled={disabled || loading || !tables.length} onChange={e => onChange(e.target.value)}>
      <option value="">{loading ? "Carregando mesas…" : "Escolha a mesa"}</option>
      {tables.map((table) => <option key={table.id} value={table.id}>{tableDisplayName(table.label)}{table.waiter ? ` (garçom: ${table.waiter.name})` : ""}</option>)}
    </select></label>
    <p>{error || (!loading && !tables.length ? "Nenhuma mesa disponível." : "O pedido entra na conta da mesa e é pago no fechamento.")}</p>
  </div>;
}

function OrderFields({ fields, set, owner, hasTables, fixedType }: {
  fields: ManualFields; owner: boolean; hasTables: boolean;
  /** Modo garçom: o pedido é sempre da mesa. */
  fixedType: boolean;
  set: <K extends keyof ManualFields>(key: K, value: ManualFields[K]) => void;
}) {
  const delivery = fields.type === "DELIVERY";
  const atTable = fields.type === "MESA";
  return <>
    {!fixedType && <div className="manual-pair">
      <label>Como o cliente vai receber?<select value={fields.type} onChange={e => set("type", e.target.value as ManualFields["type"])}>
        <option value="BALCAO">Retira no balcão</option><option value="DELIVERY">Entrega</option>{(hasTables || atTable) && <option value="MESA">Na mesa</option>}
      </select></label>
      {!atTable && <label>Por onde o cliente pediu?<select value={fields.channel} onChange={e => set("channel", e.target.value as ManualFields["channel"])}>
        <option value="BALCAO">Na loja (balcão)</option><option value="TELEFONE">Telefone</option><option value="WHATSAPP">WhatsApp</option><option value="OUTRO">Outro</option>
      </select></label>}
    </div>}
    {!atTable && <><label>Nome do cliente<input autoComplete="off" maxLength={150} value={fields.customerName} onChange={e => set("customerName", e.target.value)} placeholder="Opcional" /></label>
    <label>Telefone{delivery && " (obrigatório)"}<input {...PHONE_INPUT_PROPS} autoComplete="off"
      required={delivery} value={fields.customerPhone} onChange={e => set("customerPhone", maskPhoneInput(e.target.value))} /></label></>}
    {delivery && <label>Endereço de entrega<textarea required maxLength={500} value={fields.address} onChange={e => set("address", e.target.value)} /></label>}
    <details><summary>Observações e descontos</summary>
      <div className="manual-fields">
        <label>Observação do pedido<textarea maxLength={500} value={fields.notes} onChange={e => set("notes", e.target.value)} /></label>
        <label>Cupom<input maxLength={50} value={fields.couponCode} onChange={e => set("couponCode", e.target.value)} /></label>
        {owner && fields.couponCode.trim() && <label className="manual-check"><input type="checkbox" checked={fields.forceCoupon} onChange={e => set("forceCoupon", e.target.checked)} />Autorizar uso de cupom esgotado</label>}
        <label>Desconto manual (%)<input type="number" min={0} max={100} step={1} value={fields.percent} onChange={e => set("percent", e.target.value)} /></label>
        {Number(fields.percent) > 0 && <label>Motivo do desconto<select value={fields.reason} onChange={e => set("reason", e.target.value as ManualFields["reason"])}>
          {Object.entries(reasonLabels).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select></label>}
      </div>
    </details>
    {!atTable && <details open><summary>Pagamento e gorjeta</summary>
      <div className="manual-fields">
        <label>Forma de pagamento<select required={fields.paid} value={fields.method} onChange={e => set("method", e.target.value as ManualFields["method"])}>
          <option value="">A definir</option>{Object.entries(paymentLabels).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select></label>
        {fields.method === "DINHEIRO" && <label>Troco para quanto? (opcional)<MoneyInput name="manual-change" value={fields.change} onChange={value => set("change", value)} /></label>}
        <label className="manual-check"><input type="checkbox" checked={fields.paid} onChange={e => set("paid", e.target.checked)} />Pagamento já recebido</label>
        <label>Gorjeta (opcional)<MoneyInput name="manual-tip" value={fields.tip} onChange={value => set("tip", value)} /></label>
      </div>
    </details>}
  </>;
}

// `addTo` (P6, auditoria de exceções): ACRESCENTAR itens a um pedido já feito. Mesmo cardápio e mesma lista; sem dados do cliente,
// pagamento nem desconto (o pedido já tem). O servidor recalcula o total e avisa a cozinha (tíquete de alteração).
// `table` (Modo garçom): pedido sempre na mesa; o valor é a mesa já escolhida ("" = escolher aqui).
export function ManualOrderPage({ addTo, table }: { addTo?: string; table?: string } = {}) {
  const tableMode = table !== undefined;
  const staffFunction = useStaffFunction();
  const store = useStore();
  const { categories, error: catalogError } = useStoreCatalog();
  const { refreshCatalog } = useStoreActions();
  const { orders } = usePanelServices();
  const owner = useCurrentRole() === "OWNER";
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [itemDialog, setItemDialog] = useState<{ line: DraftLine; index: number | null } | null>(null);
  const [fields, setFields] = useState<ManualFields>(() => (tableMode ? { ...initialFields, type: "MESA", tableId: table } : initialFields));
  const tableList = useOrderTables(!addTo);
  const typeTouched = useRef(tableMode);
  const chosenTable = tableList.tables.find((item) => item.id === fields.tableId);
  const atTable = !addTo && fields.type === "MESA";
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState<Attempt | null>(null);
  const [error, setError] = useState("");
  const [checkingCatalog, setCheckingCatalog] = useState(false);
  const [needsNewPrice, setNeedsNewPrice] = useState(false);
  const [conflict, setConflict] = useState<ManualOrderResult | null>(null);
  const [created, setCreated] = useState<ManualOrderResult | null>(null);
  const [confirmedTotal, setConfirmedTotal] = useState<number | null>(null);
  const [target, setTarget] = useState<AddTarget | null>(null);
  const [targetError, setTargetError] = useState("");
  const [added, setAdded] = useState(false);
  const [soldOut, setSoldOut] = useState<string[] | null>(null);
  const [confirmSoldOut, setConfirmSoldOut] = useState(false);
  const sending = useRef(false);
  const key = useRef<string | null>(null);
  const locked = busy || checkingCatalog || !!retry || !!conflict || (!!addTo && !target);
  const products = useMemo(() => new Map(categories?.flatMap((category) => category.products.map((product) => [product.id, product] as const)) ?? []), [categories]);
  const pricedLines = lines.map((line) => ({ ...line, product: products.get(line.product.id) ?? line.product }));
  const needsReview = (line: DraftLine) => {
    const product = products.get(line.product.id);
    return !product?.active || !!product.unavailableByOptions || !lineChoicesValid(product, line);
  };
  const hasReview = pricedLines.some(needsReview);
  const quantity = lines.reduce((sum, line) => sum + line.quantity, 0);
  const subtotal = pricedLines.reduce((sum, line) => sum + lineCents(line), 0);

  useEffect(() => {
    if (!addTo) return;
    let current = true;
    orders.get(addTo).then(result => {
      if (!current) return;
      if (result.ok && result.data.order?.code) setTarget({ id: result.data.order.id, code: result.data.order.code });
      else setTargetError(result.ok ? "Pedido não encontrado." : result.error || "Não foi possível abrir o pedido.");
    }).catch(() => { if (current) setTargetError("Não foi possível abrir o pedido."); });
    return () => { current = false; };
  }, [addTo, orders]);

  useEffect(() => {
    if (!created) return;
    let current = true;
    orders.get(created.orderId).then(result => {
      if (current && result.ok && typeof result.data.order.totalCents === "number") setConfirmedTotal(result.data.order.totalCents);
    }).catch(() => {});
    return () => { current = false; };
  }, [created, orders]);

  // O garçom quase sempre lança pedido de mesa: já abre em "Na mesa" (ele pode trocar).
  useEffect(() => {
    if (addTo || typeTouched.current || staffFunction !== "GARCOM" || !tableList.tables.length) return;
    typeTouched.current = true;
    setFields(old => ({ ...old, type: "MESA" }));
  }, [addTo, staffFunction, tableList.tables.length]);

  function set<K extends keyof ManualFields>(field: K, value: ManualFields[K]) {
    if (field === "type") typeTouched.current = true;
    setFields(old => ({ ...old, [field]: value }));
  }
  function reset() {
    if (store && key.current) clearOpening(store.id, key.current);
    key.current = null;
    setRetry(null); setConflict(null); setError(""); setCreated(null); setConfirmedTotal(null);
    setFields(old => (old.type === "MESA" ? { ...initialFields, type: "MESA", tableId: old.tableId } : initialFields)); setLines([]); // pedido novo na mesma mesa
    setNeedsNewPrice(false); setSoldOut(null); setConfirmSoldOut(false);
  }
  async function submitAdd() {
    if (!target || !lines.length || sending.current || checkingCatalog || hasReview || added) return;
    if (isDeviceOffline()) { setError(OFFLINE_SEND_MESSAGE); return; }
    sending.current = true;
    setBusy(true); setError("");
    try {
      const result = await orders.addItems(target.id, toManualInput(pricedLines, fields, owner).items, confirmSoldOut);
      if (result.ok) { setAdded(true); setLines([]); setSoldOut(null); setConfirmSoldOut(false); }
      else if (result.status >= 400 && result.status < 500 && result.status !== 408) {
        setError(result.error || "Confira os itens e tente novamente.");
        if (result.code === "ITEM_SOLD_OUT") setSoldOut(soldOutNames(result.details));
        if (result.code === "ITEM_PRICE_CHANGED") setNeedsNewPrice(true);
        if (orderNeedsUpdatedCatalog(result.code)) {
          setCheckingCatalog(true);
          try { await refreshCatalog(); } finally { setCheckingCatalog(false); }
        }
      } else setError(unknownAddResult);
    } catch {
      setError(unknownAddResult);
    } finally {
      sending.current = false; setBusy(false);
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (addTo) return void submitAdd();
    if (!store || !lines.length || sending.current || checkingCatalog || (!retry && hasReview) || created || conflict) return;
    if (!retry && fields.type === "DELIVERY" && !fields.address.trim()) {
      setError("Informe o endereço de entrega."); return;
    }
    if (!retry && atTable && !chosenTable) { setError("Escolha a mesa."); return; }
    if (isDeviceOffline()) { setError(OFFLINE_SEND_MESSAGE); return; } // P14: sem rede o envio falharia de certeza
    const attempt = retry ?? { key: key.current ?? openingKey(store.id), input: { ...toManualInput(pricedLines, fields, owner), ...(confirmSoldOut ? { confirmSoldOut: true } : {}) } };
    key.current = attempt.key;
    sending.current = true;
    setBusy(true); setError("");
    try {
      const result = await orders.createManual(attempt.input, attempt.key);
      if (result.ok && result.data?.orderId && result.data?.code) {
        clearOpening(store.id, attempt.key);
        setRetry(null); setCreated(result.data);
      } else if (!result.ok && result.status >= 400 && result.status < 500 && result.status !== 408) {
        setRetry(null);
        if (result.code === "IDEMPOTENCY_KEY_REUSED") {
          const previous = result.details as Partial<ManualOrderResult> | undefined;
          setConflict({ orderId: previous?.orderId || "", code: previous?.code || "" });
          setError("Uma tentativa anterior já gerou um pedido. Os dados desta tentativa não foram lançados.");
        } else {
          setError(result.error || "Confira os dados do pedido e tente novamente.");
          if (result.code === "ITEM_SOLD_OUT") setSoldOut(soldOutNames(result.details));
          if (result.code === "ITEM_PRICE_CHANGED") setNeedsNewPrice(true);
          if (orderNeedsUpdatedCatalog(result.code)) {
            setCheckingCatalog(true);
            try { await refreshCatalog(); } finally { setCheckingCatalog(false); }
          }
        }
      } else {
        setRetry(attempt); setError(unknownResult);
      }
    } catch {
      setRetry(attempt); setError(unknownResult);
    } finally {
      sending.current = false; setBusy(false);
    }
  }

  return <main className="manual-page">
    <Link href={addTo ? orderHref(addTo) : tableMode ? WAITER_HREF : "/dashboard/pedidos"} className="manual-back">{addTo ? "← Voltar ao pedido" : tableMode ? "← Modo garçom" : "← Pedidos"}</Link>
    <h1>{addTo ? (target ? `Acrescentar ao pedido ${orderHash(target.code)}` : "Acrescentar ao pedido") : tableMode ? "Novo pedido na mesa" : "Novo pedido"}</h1>
    {atTable && !created && <TablePicker tables={tableList.tables} loading={tableList.loading} error={tableList.error} value={fields.tableId} disabled={locked} onChange={id => { set("tableId", id); setError(""); }} />}
    {addTo && targetError && <p className="manual-error" role="alert">{targetError}</p>}
    {addTo && added && target ? <section className="manual-success" aria-live="polite">
      <span className="manual-success__icon"><Icon name="orders" size={30} /></span>
      <h2>Itens acrescentados ao pedido {orderHash(target.code)}</h2>
      <p>O total foi refeito. Se a cozinha já tinha o pedido, sai um tíquete de alteração.</p>
      <div className="manual-actions"><Link href={orderHref(target.id)}>Abrir pedido</Link>
        <button type="button" className="manual-primary" onClick={() => setAdded(false)}>Acrescentar mais</button></div>
    </section> : created ? <section className="manual-success" aria-live="polite">
      <span className="manual-success__icon"><Icon name="orders" size={30} /></span>
      <h2>Pedido {created.code} {atTable && chosenTable ? `lançado na ${tableDisplayName(chosenTable.label)}` : "confirmado"}</h2>
      {confirmedTotal !== null && <p>Total do pedido <strong>{formatCents(confirmedTotal)}</strong></p>}
      <div className="manual-actions">{tableMode ? <Link href={WAITER_HREF}>Voltar ao Modo garçom</Link> : <Link href={orderHref(created.orderId)}>Abrir pedido</Link>}
        <button type="button" className="manual-primary" onClick={reset}>Novo pedido</button></div>
    </section> : <div className="manual-layout">
      {categories ? <ManualCatalog categories={categories} disabled={locked || lines.length >= 100} configure={(product) => {
        // FACIL: produto simples entra direto (um toque); com opções ou adicionais abre a janela para escolher.
        if (isSimpleProduct(product)) return setLines((current) => addSimpleLine(current, product));
        setItemDialog({ index: null, line: { product, quantity: 1, additionalIds: [], notes: "" } });
      }} />
        : <section className="manual-catalog" aria-live="polite"><h2>Cardápio</h2><p>{catalogError || "Carregando produtos…"}</p>
          {catalogError && <button type="button" onClick={() => void refreshCatalog()}>Tentar novamente</button>}</section>}
      <form className="manual-receipt" onSubmit={submit} onInvalid={e => {
        const field = e.target as HTMLElement;
        const details = field.closest("details");
        if (details) details.open = true;
      }}>
        <div className="manual-heading"><h2>{addTo ? "Itens a acrescentar" : "Pedido atual"}</h2><span aria-live="polite">{quantity} {quantity === 1 ? "item" : "itens"}</span></div>
        {pricedLines.length ? <ul className="manual-lines">{pricedLines.map((line, i) => <li key={i}>
          <div><strong>{line.quantity} × {line.product.name}</strong>
            {choiceLabels(line.product, line).length > 0 && <small>{choiceLabels(line.product, line).join(" · ")}</small>}
            {line.notes && <small>{line.notes}</small>}
            {needsReview(line) && <small>Revise as opções ou remova o item.</small>}
            {products.get(line.product.id)?.active && !line.product.unavailableByOptions && <button type="button" disabled={locked} aria-label={"Editar " + line.product.name}
              onClick={() => setItemDialog({ line, index: i })}>Editar</button>}
            <button type="button" disabled={locked} aria-label={"Remover " + line.product.name} onClick={() => setLines(old => old.filter((_, index) => i !== index))}>Remover</button></div>
          <span>{formatCents(lineCents(line))}</span>
        </li>)}</ul> : <div className="manual-empty"><Icon name="orders" size={28} /><p>Escolha um produto no cardápio para começar.</p></div>}
        {!addTo && <fieldset className="manual-fields" disabled={locked}><legend>Dados do pedido</legend>
          <OrderFields fields={fields} set={set} owner={owner} hasTables={tableList.tables.length > 0} fixedType={tableMode} />
        </fieldset>}
        <div className="manual-subtotal"><span>{addTo ? "Valor dos itens acrescentados" : "Subtotal dos itens"}</span><strong>{formatCents(subtotal)}</strong></div>
        {!addTo && fields.type === "DELIVERY" && store && <div className="manual-fee"><span>Taxa de entrega</span><span>{formatCents(store.deliveryFeeCents)}</span></div>}
        {error && <p className="manual-error" role="alert">{error}</p>}
        {soldOut && <label className="manual-check"><input type="checkbox" checked={confirmSoldOut} disabled={busy} onChange={e => setConfirmSoldOut(e.target.checked)} />
          Lançar mesmo assim{soldOut.length ? ` (esgotado: ${soldOut.join(", ")})` : ""}</label>}
        {conflict ? <div className="manual-actions">{conflict.orderId && <Link href={orderHref(conflict.orderId)}>Ver pedido {conflict.code}</Link>}
          <button type="button" onClick={reset}>Começar outro pedido</button></div>
          : <button className="manual-primary manual-submit" type="submit" disabled={!store || busy || checkingCatalog || (!retry && hasReview) || !lines.length || (!!addTo && !target)}>
            {checkingCatalog ? "Atualizando cardápio…" : busy ? "Enviando…" : retry ? "Tentar novamente" : needsNewPrice ? "Confirmar novo valor" : addTo ? "Acrescentar ao pedido" : atTable ? (chosenTable ? `Enviar para a cozinha · ${tableDisplayName(chosenTable.label)}` : "Enviar para a cozinha") : "Confirmar pedido"}</button>}
      </form>
      {itemDialog && <ManualItemDialog
        initialLine={itemDialog.line}
        editing={itemDialog.index !== null}
        onClose={() => setItemDialog(null)}
        save={(line) => {
          const selected = itemDialog.index;
          setLines((current) => selected === null
            ? (current.length < 100 ? [...current, line] : current)
            : current.map((entry, index) => index === selected ? line : entry));
          setItemDialog(null);
        }}
      />}
    </div>}
  </main>;
}
