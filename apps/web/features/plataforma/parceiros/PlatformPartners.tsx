"use client";

import "./parceiros.css";
import { formatRateBps, type PlatformPartnerDetail as Detail } from "@meucardapio/shared-types";
import Link from "next/link";
import { useCallback, useState } from "react";
import { Button, DataTable, StateMessage, StatusBadge } from "@/shared/design/components";
import { formatCents } from "@/shared/format/money";
import { maskPhoneInput } from "@/shared/format/phone";
import { METHOD_LABEL } from "../cobranca/billingModel";
import { formatDay } from "../gestao/businessModel";
import { usePlatform } from "../PlatformShell";
import { PlatformHeading, PlatformState } from "../PlatformUi";
import { usePlatformResource } from "../usePlatformResource";
import { PartnerFormDialog, PartnerStatusDialog, PayoutDialog } from "./PartnerDialogs";
import { PortalAccessDialog, PortalRevokeDialog } from "./PortalAccessDialogs";
import { partnersApi } from "./partnersApi";
import { COMMISSION_STATUS_LABEL, COMMISSION_STATUS_TONE, commissionNote, KIND_LABEL, portalSummary, RATE_SUMMARY, SOURCE_LABEL } from "./partnersModel";

// PARCEIROS (só ADMIN): vendedores que trazem lojas. O parceiro ganha comissão sobre a implementação e as mensalidades das lojas dele.

function AdminOnly({ title, children }: { title: string; children: React.ReactNode }) {
  const { session } = usePlatform();
  if (session.role === "ADMIN") return <>{children}</>;
  return <>
    <PlatformHeading title={title} />
    <StateMessage tone="warning" title="Só administradores da plataforma veem parceiros e comissões." />
  </>;
}

export function PlatformPartners() {
  return <AdminOnly title="Parceiros"><PartnerList /></AdminOnly>;
}

export function PlatformPartnerDetail({ id }: { id: string }) {
  return <AdminOnly title="Parceiro"><PartnerView id={id} /></AdminOnly>;
}

function PartnerList() {
  const { data, error, loading, reload } = usePlatformResource(partnersApi.list);
  const [creating, setCreating] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);

  return <>
    <PlatformHeading title="Parceiros"
      description={`Vendedores que trazem lojas. Cada um ganha ${RATE_SUMMARY} das lojas que trouxe, enquanto elas pagarem. A loja fica com o parceiro pelo link de indicação no cadastro ou pela ficha da loja.`}
      action={<Button variant="primary" icon="plus" onClick={() => { setFlash(null); setCreating(true); }}>Novo parceiro</Button>} />
    {flash && <p className="platform-message platform-message--ok" role="status">{flash}</p>}
    <section className="platform-panel pp-panel">
      {loading || error || !data ? <PlatformState loading={loading} error={error} retry={reload} />
        : !data.partners.length ? <p className="platform-muted">Nenhum parceiro cadastrado ainda.</p>
        : <DataTable label="Parceiros" headers={["Parceiro", "Código", "Lojas", "A pagar", "Já pago", "Situação", "Ações"]}>
          {data.partners.map((p) => <tr key={p.id}>
            <th scope="row" className="pp-who">{p.name}<small>{p.email}</small></th>
            <td><code>{p.code}</code></td>
            <td className="pp-num">{p.storeCount}</td>
            <td className="pp-num">{formatCents(p.pendingCents)}</td>
            <td className="pp-num">{formatCents(p.paidCents)}</td>
            <td><StatusBadge tone={p.disabled ? "neutral" : "success"}>{p.disabled ? "Desativado" : "Ativo"}</StatusBadge></td>
            <td><Link className="ds-button ds-button--quiet" href={`/plataforma/parceiros/${p.id}`} aria-label={`Abrir ${p.name}`}>Abrir</Link></td>
          </tr>)}
        </DataTable>}
    </section>
    {creating && <PartnerFormDialog partner={null} onClose={() => setCreating(false)} onDone={(message) => { setCreating(false); setFlash(message); reload(); }} />}
  </>;
}

function PartnerView({ id }: { id: string }) {
  const load = useCallback(() => partnersApi.detail(id), [id]);
  const { data, error, loading, reload } = usePlatformResource(load);
  const [dialog, setDialog] = useState<"edit" | "status" | "payout" | "access" | "revoke" | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const done = (message: string) => { setDialog(null); setFlash(message); reload(); };

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return <>
    <Link className="platform-back" href="/plataforma/parceiros">← Voltar para parceiros</Link>
    {loading || error || !data ? <PlatformState loading={loading} error={error} retry={reload} /> : <>
      <PlatformHeading title={data.partner.name} description={`${data.partner.email} · desde ${formatDay(data.partner.createdAt)}`}
        action={<StatusBadge tone={data.partner.disabledAt ? "neutral" : "success"}>{data.partner.disabledAt ? "Desativado" : "Ativo"}</StatusBadge>} />
      {flash && <p className="platform-message platform-message--ok" role="status">{flash}</p>}
      <div className="platform-grid">
        <section className="platform-panel" aria-labelledby="pp-data-title">
          <h2 id="pp-data-title">Dados</h2>
          <dl className="platform-details">
            <div><dt>Telefone</dt><dd>{data.partner.phone ? maskPhoneInput(data.partner.phone) : "—"}</dd></div>
            <div><dt>Chave Pix</dt><dd>{data.partner.pixKey ?? "—"}</dd></div>
            {data.partner.note && <div><dt>Observação</dt><dd>{data.partner.note}</dd></div>}
            <div><dt>Código</dt><dd><code>{data.partner.code}</code></dd></div>
          </dl>
          <div className="pp-link">
            <span>Link de indicação{data.partner.disabledAt && " (não vale enquanto o parceiro estiver desativado)"}</span>
            <code>{data.partner.referralUrl}</code>
            <Button variant="quiet" icon="copy" onClick={() => void copyLink(data.partner.referralUrl)}>{copied ? "Copiado" : "Copiar link"}</Button>
          </div>
          <div className="platform-actions">
            <Button onClick={() => { setFlash(null); setDialog("edit"); }}>Editar</Button>
            <Button variant={data.partner.disabledAt ? "secondary" : "quiet"} onClick={() => { setFlash(null); setDialog("status"); }}>{data.partner.disabledAt ? "Reativar" : "Desativar"}</Button>
          </div>
        </section>
        <section className="platform-panel" aria-labelledby="pp-money-title">
          <h2 id="pp-money-title">Comissões</h2>
          <dl className="platform-details">
            <div><dt>A pagar</dt><dd className="pp-strong">{formatCents(data.totals.pendingCents)}</dd></div>
            <div><dt>Já pago</dt><dd>{formatCents(data.totals.paidCents)}</dd></div>
            <div><dt>Regra</dt><dd>{RATE_SUMMARY}</dd></div>
          </dl>
          <div className="platform-actions">
            <Button variant="primary" disabled={data.totals.pendingCents <= 0} onClick={() => { setFlash(null); setDialog("payout"); }}>Registrar pagamento ao parceiro</Button>
          </div>
        </section>
      </div>
      <PortalPanel portal={data.portal} open={(next) => { setFlash(null); setDialog(next); }} />
      <PartnerStores stores={data.stores} />
      <PartnerCommissions commissions={data.commissions} />
      <PartnerPayouts payouts={data.payouts} />
      {dialog === "edit" && <PartnerFormDialog partner={data.partner} onClose={() => setDialog(null)} onDone={(message) => done(message)} />}
      {dialog === "status" && <PartnerStatusDialog partner={data.partner} onClose={() => setDialog(null)} onDone={done} />}
      {dialog === "payout" && <PayoutDialog partner={data.partner} commissions={data.commissions} onClose={() => setDialog(null)} onDone={done} />}
      {dialog === "access" && <PortalAccessDialog partner={data.partner} portal={data.portal} onClose={() => setDialog(null)} onDone={done} />}
      {dialog === "revoke" && <PortalRevokeDialog partner={data.partner} portal={data.portal} onClose={() => setDialog(null)} onDone={done} />}
    </>}
  </>;
}

/** Acesso ao portal do parceiro (/parceiro): situação, convite ou link de senha nova, e tirar o acesso. */
function PortalPanel({ portal, open }: { portal: Detail["portal"]; open: (dialog: "access" | "revoke") => void }) {
  const summary = portalSummary(portal);
  const active = portal.status === "active";
  return <section className="platform-panel pp-portal" aria-labelledby="pp-portal-title">
    <div className="pp-portal__head"><h2 id="pp-portal-title">Portal do parceiro</h2><StatusBadge tone={summary.tone}>{summary.label}</StatusBadge></div>
    <p className="platform-muted">{summary.detail}</p>
    <div className="platform-actions">
      <Button variant={active ? "secondary" : "primary"} onClick={() => open("access")}>
        {active ? "Mandar link de senha nova" : portal.status === "invited" ? "Mandar convite de novo" : "Mandar convite"}
      </Button>
      {(active || portal.status === "invited") && <Button variant="quiet" onClick={() => open("revoke")}>{active ? "Tirar acesso" : "Cancelar convite"}</Button>}
    </div>
  </section>;
}

function PartnerStores({ stores }: { stores: Detail["stores"] }) {
  return <section className="platform-panel pp-panel">
    <h2>Lojas do parceiro</h2>
    {!stores.length ? <p className="platform-muted">Nenhuma loja vinculada ainda. Mande o link de indicação ao parceiro ou vincule pela ficha da loja.</p>
      : <DataTable label="Lojas do parceiro" headers={["Loja", "Plano", "Desde", "Como chegou"]}>
        {stores.map((s) => <tr key={s.id}>
          <th scope="row"><Link href={`/plataforma/lojas/${s.id}`}>{s.name}</Link><small>/{s.slug}</small></th>
          <td>{s.planName ?? (s.subscriptionStatus === "TRIAL" ? "Em teste" : "—")}</td>
          <td>{formatDay(s.linkedAt)}</td>
          <td>{s.source ? SOURCE_LABEL[s.source] : "—"}</td>
        </tr>)}
      </DataTable>}
  </section>;
}

function PartnerCommissions({ commissions }: { commissions: Detail["commissions"] }) {
  return <section className="platform-panel pp-panel">
    <h2>Extrato de comissões</h2>
    {!commissions.length ? <p className="platform-muted">Nenhuma comissão ainda. Ela nasce quando a loja paga a implementação ou uma mensalidade.</p>
      : <DataTable label="Extrato de comissões" headers={["Data", "Loja", "Sobre", "Situação", "Comissão"]}>
        {commissions.map((c) => {
          const note = commissionNote(c);
          return <tr key={c.id}>
            <td className="pp-when">{formatDay(c.earnedAt)}</td>
            <td>{c.storeId ? <Link href={`/plataforma/lojas/${c.storeId}`}>{c.storeName}</Link> : <small>loja removida</small>}</td>
            <td>{KIND_LABEL[c.kind]}<small>{formatRateBps(c.rateBps)} de {formatCents(c.baseCents)}</small></td>
            <td><StatusBadge tone={COMMISSION_STATUS_TONE[c.status]}>{COMMISSION_STATUS_LABEL[c.status]}</StatusBadge>{note && <small>{note}</small>}</td>
            <td className="pp-num">{formatCents(c.amountCents)}</td>
          </tr>;
        })}
      </DataTable>}
  </section>;
}

function PartnerPayouts({ payouts }: { payouts: Detail["payouts"] }) {
  if (!payouts.length) return null;
  return <section className="platform-panel pp-panel">
    <h2>Pagamentos ao parceiro</h2>
    <DataTable label="Pagamentos ao parceiro" headers={["Pago em", "Forma", "Comissões", "Valor"]}>
      {payouts.map((p) => <tr key={p.id}>
        <td className="pp-when">{formatDay(p.paidAt)}</td>
        <td>{METHOD_LABEL[p.method] ?? p.method}{p.reference && <small>Ref.: {p.reference}</small>}{p.note && <small>{p.note}</small>}{p.recordedBy && <small>Registrado por {p.recordedBy}</small>}</td>
        <td className="pp-num">{p.commissionCount}</td>
        <td className="pp-num">{formatCents(p.amountCents)}</td>
      </tr>)}
    </DataTable>
  </section>;
}
