"use client";

import { formatRateBps, type PartnerPortalView } from "@meucardapio/shared-types";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Button, DataTable, PageHeading, StateMessage, StatusBadge } from "@/shared/design/components";
import { ThemeControls } from "@/shared/design/ThemeControls";
import { formatCents } from "@/shared/format/money";
import { isValidBrPhone, maskPhoneInput, PHONE_INVALID_MESSAGE } from "@/shared/format/phone";
import { VitryBrand } from "@/shared/ui/VitryBrand";
import { METHOD_LABEL } from "../plataforma/cobranca/billingModel";
import { formatDay } from "../plataforma/gestao/businessModel";
import { commissionNote, KIND_LABEL, RATE_SUMMARY } from "../plataforma/parceiros/partnersModel";
import { portalApi } from "./portalApi";
import { PORTAL_COMMISSION_STATUS, STORE_SITUATION, storeDetail } from "./portalModel";
import "../plataforma/parceiros/parceiros.css";
import "./parceiro.css";

// PORTAL DO PARCEIRO (/parceiro): o que o parceiro vê das lojas que indicou e das comissões. Só leitura, menos o telefone.
// Sem sessão (401) volta para a entrada. Contato das lojas, faturamento e notas internas da equipe não chegam aqui (a API não manda).

export function PartnerPortal() {
  const router = useRouter();
  const [data, setData] = useState<PartnerPortalView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const signedOut = useCallback(() => router.replace("/parceiro/entrar"), [router]);

  useEffect(() => {
    let current = true;
    portalApi.portal().then((result) => {
      if (!current) return;
      if (result.ok) setData(result.data);
      else if (result.status === 401) signedOut();
      else setError(result.error);
    });
    return () => { current = false; };
  }, [refresh, signedOut]);

  async function logout() {
    setLeaving(true);
    const result = await portalApi.logout();
    if (result.ok || result.status === 401) return signedOut();
    setError(result.error);
    setLeaving(false);
  }

  if (!data) {
    return <main className="platform-auth"><section className="platform-panel platform-auth__card" aria-busy={!error}>
      <div className="partner-brand"><VitryBrand /><span>Portal do parceiro</span></div>
      {error ? <>
        <p className="platform-message platform-message--error" role="alert">{error}</p>
        <Button onClick={() => { setError(null); setRefresh((value) => value + 1); }}>Tentar novamente</Button>
      </> : <p role="status">Carregando…</p>}
    </section></main>;
  }

  const { partner, totals } = data;
  return <div className="panel-root platform-layout">
    <header className="platform-topbar">
      <div className="platform-topbar__inner">
        <Link className="platform-brand" href="/parceiro" aria-label="Vitry, portal do parceiro"><VitryBrand inverse /><span>Parceiro</span></Link>
        <div className="platform-account">
          <ThemeControls compact />
          <div className="platform-account__name"><strong>{partner.name}</strong><small>{partner.email}</small></div>
          <Button onClick={() => void logout()} busy={leaving}>Sair</Button>
        </div>
      </div>
    </header>
    <main className="partner-body platform-content">
      <PageHeading title={`Olá, ${partner.name}`} description={`Parceiro Vitry desde ${formatDay(partner.since)}.`} />
      {error && <p className="platform-message platform-message--error" role="alert">{error}</p>}
      {partner.disabled && <StateMessage tone="warning" title="Sua parceria está pausada">
        Lojas novas não entram pelo seu link enquanto isso. As lojas que você já indicou continuam aqui. Dúvidas? Fale com a equipe Vitry.
      </StateMessage>}
      <div className="platform-grid">
        <section className="platform-panel" aria-labelledby="partner-money-title">
          <h2 id="partner-money-title">Suas comissões</h2>
          <dl className="platform-details">
            <div><dt>A receber</dt><dd className="pp-strong">{formatCents(totals.pendingCents)}</dd></div>
            <div><dt>Já recebido</dt><dd>{formatCents(totals.paidCents)}</dd></div>
            <div><dt>Regra</dt><dd>{RATE_SUMMARY}</dd></div>
          </dl>
        </section>
        <ReferralPanel partner={partner} />
      </div>
      <PartnerStores stores={data.stores} />
      <PartnerCommissions commissions={data.commissions} />
      <PartnerPayouts payouts={data.payouts} />
      <PartnerData partner={partner} onPhone={(phone) => setData({ ...data, partner: { ...partner, phone } })} onSignedOut={signedOut} />
    </main>
  </div>;
}

function ReferralPanel({ partner }: { partner: PartnerPortalView["partner"] }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(partner.referralUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }
  return <section className="platform-panel" aria-labelledby="partner-link-title">
    <h2 id="partner-link-title">Seu link de indicação</h2>
    <p className="platform-muted">Quem cria a loja por este link fica ligado a você.{partner.disabled && " Ele volta a valer quando a parceria for reativada."}</p>
    <div className="pp-link">
      <span>Código {partner.code}</span>
      <code>{partner.referralUrl}</code>
      <Button variant="quiet" icon="copy" disabled={partner.disabled} onClick={() => void copy()}>{copied ? "Copiado" : "Copiar link"}</Button>
    </div>
  </section>;
}

function PartnerStores({ stores }: { stores: PartnerPortalView["stores"] }) {
  return <section className="platform-panel pp-panel">
    <h2>Suas lojas</h2>
    {!stores.length ? <p className="platform-muted">Nenhuma loja ainda. Mande o seu link de indicação para quem quer vender pela Vitry.</p>
      : <DataTable label="Suas lojas" headers={["Loja", "Situação"]}>
        {stores.map((s, index) => {
          const situation = STORE_SITUATION[s.situation];
          return <tr key={`${s.name}-${index}`}>
            <th scope="row">{s.name}<small>{storeDetail(s.planName, s.situation, formatDay(s.linkedAt))}</small></th>
            <td className="partner-badge"><StatusBadge tone={situation.tone}>{situation.label}</StatusBadge></td>
          </tr>;
        })}
      </DataTable>}
  </section>;
}

function PartnerCommissions({ commissions }: { commissions: PartnerPortalView["commissions"] }) {
  return <section className="platform-panel pp-panel">
    <h2>Extrato de comissões</h2>
    {!commissions.length ? <p className="platform-muted">Nenhuma comissão ainda. Ela nasce quando a loja paga a implementação ou uma mensalidade.</p>
      : <DataTable label="Extrato de comissões" headers={["Loja", "Situação", "Comissão"]}>
        {commissions.map((c) => {
          const status = PORTAL_COMMISSION_STATUS[c.status];
          const note = commissionNote(c);
          return <tr key={c.id}>
            <td>{c.storeName ?? "Loja removida"}
              <small>{KIND_LABEL[c.kind]} · {formatRateBps(c.rateBps)} de {formatCents(c.baseCents)}</small>
              <small>{formatDay(c.earnedAt)}</small>
            </td>
            <td className="partner-badge"><StatusBadge tone={status.tone}>{status.label}</StatusBadge>{note && <small>{note}</small>}</td>
            <td className="pp-num">{formatCents(c.amountCents)}</td>
          </tr>;
        })}
      </DataTable>}
  </section>;
}

function PartnerPayouts({ payouts }: { payouts: PartnerPortalView["payouts"] }) {
  return <section className="platform-panel pp-panel">
    <h2>Pagamentos recebidos</h2>
    {!payouts.length ? <p className="platform-muted">Nenhum pagamento ainda. A equipe Vitry paga as comissões a receber e o pagamento aparece aqui.</p>
      : <DataTable label="Pagamentos recebidos" headers={["Pago em", "Forma", "Valor"]}>
        {payouts.map((p) => <tr key={p.id}>
          <td className="pp-when">{formatDay(p.paidAt)}</td>
          <td>{METHOD_LABEL[p.method] ?? p.method}
            <small>{p.commissionCount === 1 ? "1 comissão" : `${p.commissionCount} comissões`}</small>
            {p.reference && <small>Ref.: {p.reference}</small>}
          </td>
          <td className="pp-num">{formatCents(p.amountCents)}</td>
        </tr>)}
      </DataTable>}
  </section>;
}

function PartnerData({ partner, onPhone, onSignedOut }: {
  partner: PartnerPortalView["partner"];
  onPhone: (phone: string | null) => void;
  onSignedOut: () => void;
}) {
  const [phone, setPhone] = useState(() => (partner.phone ? maskPhoneInput(partner.phone) : ""));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const current = partner.phone ? maskPhoneInput(partner.phone) : "";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (phone && !isValidBrPhone(phone)) return setError(PHONE_INVALID_MESSAGE);
    setBusy(true);
    setError(null);
    setSaved(false);
    const result = await portalApi.phone(phone);
    setBusy(false);
    if (result.ok) {
      onPhone(result.data.phone);
      setPhone(result.data.phone ? maskPhoneInput(result.data.phone) : "");
      setSaved(true);
    } else if (result.status === 401) onSignedOut();
    else setError(result.error);
  }

  return <section className="platform-panel" aria-labelledby="partner-data-title">
    <h2 id="partner-data-title">Seus dados</h2>
    <dl className="platform-details">
      <div><dt>E-mail</dt><dd>{partner.email}</dd></div>
      <div><dt>Chave Pix</dt><dd>{partner.pixKey ?? "—"}</dd></div>
    </dl>
    <p className="partner-hint">Para trocar o e-mail ou a chave Pix, fale com a equipe Vitry.</p>
    <form className="platform-form partner-phone" onSubmit={submit} noValidate>
      <label className="platform-field">Telefone
        <input name="phone" type="tel" inputMode="tel" maxLength={15} autoComplete="tel-national" placeholder="(11) 98765-4321" value={phone}
          onChange={(event) => { setSaved(false); setPhone(maskPhoneInput(event.target.value)); }} disabled={busy} />
      </label>
      <Button type="submit" busy={busy} disabled={phone === current}>Salvar telefone</Button>
      {error && <p className="platform-message platform-message--error" role="alert">{error}</p>}
      {saved && <p className="platform-message platform-message--ok" role="status">{current ? "Telefone salvo." : "Telefone tirado."}</p>}
    </form>
  </section>;
}
