"use client";

import { useCallback, useEffect, useState } from "react";
import {
  RESERVATION_CUSTOMER_LABEL, RESERVATION_ONLINE_MAX_DAYS, RESERVATION_ONLINE_MAX_PARTY, RESERVATION_ONLINE_MIN_LEAD_MIN,
  type ReservationStatus,
} from "@meucardapio/shared-types";
import { operationRequest } from "@/features/operacao/storeOperations";
import { formatInStoreTimezone, storeDateInput, zonedToUtc } from "@/shared/format/storeTime";
import { whatsappHref } from "@/shared/format/phone";
import { tableDisplayName } from "../publicPaths";

// Pedido de reserva do cliente. A data e a hora são as do RESTAURANTE (fuso da loja), não as do celular.
// O código de acompanhamento fica só neste aparelho (localStorage) e vai no corpo da consulta, nunca na URL.
type Tracked = { token: string; status: ReservationStatus; startsAt: string; partySize: number; tableLabel: string | null };
const MAX_TRACKED = 5;
const storageKey = (slug: string) => `vitrynow.reservations.${slug}`;

function readTokens(slug: string): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey(slug)) ?? "[]");
    return Array.isArray(value) ? value.filter((t): t is string => typeof t === "string").slice(-MAX_TRACKED) : [];
  } catch {
    return [];
  }
}
function writeTokens(slug: string, tokens: string[]) {
  try { localStorage.setItem(storageKey(slug), JSON.stringify(tokens.slice(-MAX_TRACKED))); } catch { /* sem armazenamento: vale esta aba */ }
}

/** Dia e hora que abrem no formulário: hoje às 20:00 enquanto ainda dá tempo de pedir; depois disso, amanhã às 20:00. */
const DEFAULT_TIME = "20:00";
export function firstReservationDay(now: Date, timeZone: string | null): string {
  const today = storeDateInput(now, timeZone);
  const [y, m, d] = today.split("-").map(Number);
  const dinner = zonedToUtc(y!, m!, d!, 20, 0, timeZone);
  if (dinner.getTime() >= now.getTime() + RESERVATION_ONLINE_MIN_LEAD_MIN * 60_000) return today;
  return storeDateInput(new Date(dinner.getTime() + 24 * 3600_000), timeZone);
}

export function ReservaForm({ slug, timeZone, accepting, whatsapp }: { slug: string; timeZone: string | null; accepting: boolean; whatsapp: string | null }) {
  const today = storeDateInput(new Date(), timeZone);
  const lastDay = storeDateInput(new Date(Date.now() + RESERVATION_ONLINE_MAX_DAYS * 24 * 3600_000), timeZone);
  const [form, setForm] = useState({ name: "", phone: "", party: "2", date: firstReservationDay(new Date(), timeZone), time: DEFAULT_TIME, notes: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [tracked, setTracked] = useState<Tracked[]>([]);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    const tokens = readTokens(slug);
    if (!tokens.length) return setTracked([]);
    setLoading(true);
    const results = await Promise.all(tokens.map(async (token) => {
      const r = await operationRequest<Omit<Tracked, "token">>(`/stores/${encodeURIComponent(slug)}/reservations/lookup`, "POST", { token });
      return r.ok ? { token, ...r.data } : r.status === 404 ? null : undefined;
    }));
    // 404 = reserva que não existe mais: sai da lista. Falha de rede: mantém o código para a próxima tentativa.
    writeTokens(slug, tokens.filter((_, i) => results[i] !== null));
    setTracked(results.filter((r): r is Tracked => !!r).reverse());
    setLoading(false);
  }, [slug]);
  useEffect(() => { void refresh(); }, [refresh]);

  const [y, m, d] = form.date.split("-").map(Number);
  const [hh, mm] = form.time.split(":").map(Number);
  const startsAt = y && m && d && Number.isFinite(hh) && Number.isFinite(mm) ? zonedToUtc(y, m, d, hh, mm, timeZone) : null;
  const tooSoon = !!startsAt && startsAt.getTime() < Date.now() + RESERVATION_ONLINE_MIN_LEAD_MIN * 60_000;
  const valid = form.name.trim() && form.phone.trim() && startsAt && !tooSoon;

  async function submit() {
    if (!valid || busy || !startsAt) return;
    setBusy(true);
    setError("");
    const r = await operationRequest<{ token: string }>(`/stores/${encodeURIComponent(slug)}/reservations`, "POST", {
      customerName: form.name.trim(),
      customerPhone: form.phone.trim(),
      partySize: Number(form.party),
      startsAt: startsAt.toISOString(),
      ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
    });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    writeTokens(slug, [...readTokens(slug), r.data.token]);
    setForm((f) => ({ ...f, notes: "" }));
    await refresh();
  }

  const contact = whatsappHref(whatsapp, "Olá! Quero reservar uma mesa.");
  return (
    <div className="reserva__body">
      {tracked.length > 0 && <section className="reserva__tracked" aria-label="Suas reservas">
        <h2>Suas reservas</h2>
        <ul>
          {tracked.map((t) => <li key={t.token} data-status={t.status}>
            <strong>{formatInStoreTimezone(t.startsAt, timeZone, { weekday: "long", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</strong>
            <span>{t.partySize} {t.partySize === 1 ? "pessoa" : "pessoas"}{t.tableLabel ? ` · ${tableDisplayName(t.tableLabel)}` : ""}</span>
            <span className="reserva__status">{RESERVATION_CUSTOMER_LABEL[t.status]}</span>
          </li>)}
        </ul>
        <button type="button" className="reserva__refresh" disabled={loading} onClick={() => void refresh()}>{loading ? "Atualizando…" : "Atualizar"}</button>
      </section>}

      {!accepting ? (
        <div className="reserva__closed" role="status">
          <p>Este restaurante não está recebendo pedidos de reserva pelo link agora.</p>
          {contact && <a className="linktree__btn" href={contact} target="_blank" rel="noopener noreferrer">Falar pelo WhatsApp</a>}
        </div>
      ) : (
        <form className="reserva__form" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <label className="loja__label">Seu nome<input className="loja__field" autoComplete="name" maxLength={80} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label className="loja__label">Telefone com DDD<input className="loja__field" type="tel" autoComplete="tel" inputMode="tel" maxLength={20} required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
          <div className="reserva__row">
            <label className="loja__label">Pessoas
              <select className="loja__field" value={form.party} onChange={(e) => setForm({ ...form, party: e.target.value })}>
                {Array.from({ length: RESERVATION_ONLINE_MAX_PARTY }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <label className="loja__label">Dia<input className="loja__field" type="date" required min={today} max={lastDay} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
            <label className="loja__label">Horário<input className="loja__field" type="time" required step={900} value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} /></label>
          </div>
          <label className="loja__label">Observação (opcional)<textarea className="loja__field" rows={2} maxLength={300} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
          {tooSoon && <p className="loja__warning" role="alert">Escolha um horário a partir de {RESERVATION_ONLINE_MIN_LEAD_MIN} minutos daqui.</p>}
          {error && <p className="loja__warning" role="alert">{error}</p>}
          <p className="reserva__hint">O restaurante confirma a reserva e escolhe a mesa. Acompanhe aqui nesta página.</p>
          <button type="submit" className="loja__cta" disabled={!valid || busy}>{busy ? "Enviando…" : "Pedir reserva"}</button>
        </form>
      )}
    </div>
  );
}
