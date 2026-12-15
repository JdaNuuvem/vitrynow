"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  BR_STATES, PIX_KEY_INVALID_MESSAGE, PIX_KEY_TYPES, PIX_KEY_TYPE_LABEL, TAX_ID_INVALID_MESSAGE,
  formatCep, formatTaxId, normalizePixKey, taxIdKind,
  type PixKeyType, type StoreProfileView, type StoreAddress,
} from "@meucardapio/shared-types";
import type { StoreSettings, StoreSettingsInput } from "@/core/domain/store";
import type { SaveMessage } from "@/features/conta/hooks/useConta";
import { Button, Field, StateMessage } from "@/shared/design/components";
import { Icon } from "@/shared/icons/Icon";
import { digitsToCents, maskMoneyInput } from "@/shared/format/money";
import { PHONE_INPUT_PROPS, PHONE_INVALID_MESSAGE, isValidBrPhone, maskPhoneInput, phoneDigits, withBrazilCountryCode } from "@/shared/format/phone";
import { MoneyInput } from "@/shared/ui/MoneyInput";
import { profileApi, type StoredSchedule } from "./profileApi";
import { WEEKDAY_SHORT, normalizeClock, weekFromSimpleHours } from "./setupWizard";

type Profile = StoreProfileView["profile"];
type SaveSettings = (input: StoreSettingsInput) => Promise<SaveMessage>;

export function StepActions({ primaryLabel, onPrimary, busy, onSkip, skipLabel = "Fazer depois", hint, submit }: {
  primaryLabel: string; onPrimary?: () => void; busy?: boolean; onSkip: () => void; skipLabel?: string; hint?: ReactNode; submit?: boolean;
}) {
  return (
    <div className="comecar__rodape">
      {hint && <p className="comecar__dica">{hint}</p>}
      <div className="comecar__acoes">
        <Button variant="primary" type={submit ? "submit" : "button"} onClick={onPrimary} busy={busy}>{busy ? "Salvando…" : primaryLabel}</Button>
        <Button variant="quiet" onClick={onSkip} disabled={busy}>{skipLabel}</Button>
      </div>
    </div>
  );
}

function FormError({ text }: { text: string | null }) {
  return text ? <StateMessage tone="danger" title="Não deu para salvar">{text}</StateMessage> : null;
}

// ---------- 1. Sua loja: nome, CPF/CNPJ e WhatsApp ----------
export function StoreStep({ store, profile, saveSettings, onSaved, onSkip }: {
  store: StoreSettings; profile: Profile; saveSettings: SaveSettings; onSaved: (view: StoreProfileView) => void; onSkip: () => void;
}) {
  const [name, setName] = useState(store.name);
  const [taxId, setTaxId] = useState(profile.taxId ? formatTaxId(profile.taxId) : "");
  const [whatsapp, setWhatsapp] = useState(maskPhoneInput(store.whatsapp ?? ""));
  const [errors, setErrors] = useState<{ name?: string; taxId?: string; whatsapp?: string }>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const kind = taxIdKind(taxId);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const next: typeof errors = {};
    if (!name.trim()) next.name = "Informe o nome da loja.";
    if (!kind) next.taxId = taxId.trim() ? TAX_ID_INVALID_MESSAGE : "Informe o CPF ou o CNPJ de quem vende.";
    if (whatsapp.trim() && !isValidBrPhone(whatsapp)) next.whatsapp = PHONE_INVALID_MESSAGE;
    setErrors(next);
    setFailure(null);
    if (Object.keys(next).length > 0) return;
    setBusy(true);
    try {
      const settings: StoreSettingsInput = {};
      if (name.trim() !== store.name) settings.name = name.trim();
      const phone = whatsapp.trim() ? withBrazilCountryCode(phoneDigits(whatsapp)) : "";
      if (phone !== (store.whatsapp ?? "")) settings.whatsapp = phone;
      if (Object.keys(settings).length > 0) {
        const saved = await saveSettings(settings);
        if (saved.kind === "error") { setFailure(saved.text); return; }
      }
      const result = await profileApi.save({ taxId });
      if (!result.ok) { setFailure(result.error); return; }
      onSaved(result.data);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="comecar__form" onSubmit={(event) => void submit(event)} noValidate>
      <Field id="comecar-nome" label="Nome da loja" error={errors.name} hint="É o nome que seus clientes veem no cardápio.">
        <input id="comecar-nome" value={name} maxLength={150} autoComplete="organization" onChange={(e) => { setName(e.target.value); setErrors((c) => ({ ...c, name: undefined })); }} aria-invalid={Boolean(errors.name)} />
      </Field>
      <Field id="comecar-documento" label="CPF ou CNPJ" error={errors.taxId}
        hint={kind ? `${kind} conferido` : "O documento de quem vende aparece no recibo e ajuda a liberar os pagamentos. Ele não fica exposto no cardápio."}>
        <div className="comecar__campo-ok">
          <input id="comecar-documento" value={taxId} maxLength={18} autoComplete="off" spellCheck={false} placeholder="CPF ou CNPJ de quem vende"
            onChange={(e) => { setTaxId(formatTaxId(e.target.value)); setErrors((c) => ({ ...c, taxId: undefined })); }} aria-invalid={Boolean(errors.taxId)} />
          {kind && <Icon name="check" size={18} aria-hidden="true" />}
        </div>
      </Field>
      <Field id="comecar-whatsapp" label="WhatsApp da loja" error={errors.whatsapp} hint="Seus clientes usam este número para falar com a loja. Você pode preencher depois.">
        <input id="comecar-whatsapp" {...PHONE_INPUT_PROPS} pattern={undefined} value={whatsapp} onChange={(e) => { setWhatsapp(maskPhoneInput(e.target.value)); setErrors((c) => ({ ...c, whatsapp: undefined })); }} aria-invalid={Boolean(errors.whatsapp)} />
      </Field>
      <FormError text={failure} />
      <StepActions submit primaryLabel="Salvar e continuar" busy={busy} onSkip={onSkip} />
    </form>
  );
}

// ---------- 2. Endereço com CEP ----------
type AddressDraft = { cep: string; street: string; number: string; complement: string; district: string; city: string; state: string };

export function AddressStep({ profile, onSaved, onSkip }: { profile: Profile; onSaved: (view: StoreProfileView) => void; onSkip: () => void }) {
  const a = profile.address;
  const [draft, setDraft] = useState<AddressDraft>({
    cep: a ? formatCep(a.cep) : "", street: a?.street ?? "", number: a?.number ?? "", complement: a?.complement ?? "",
    district: a?.district ?? "", city: a?.city ?? "", state: a?.state ?? "",
  });
  const [lookup, setLookup] = useState<{ state: "idle" | "busy" | "ok" | "error"; text?: string }>({ state: "idle" });
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const looked = useRef(a ? a.cep : "");
  const numberInput = useRef<HTMLInputElement>(null);
  const set = (key: keyof AddressDraft, value: string) => setDraft((current) => ({ ...current, [key]: value }));

  async function changeCep(raw: string) {
    const cep = formatCep(raw);
    set("cep", cep);
    const digits = cep.replace(/\D/g, "");
    if (digits.length !== 8 || digits === looked.current) return;
    looked.current = digits;
    setLookup({ state: "busy" });
    const result = await profileApi.cep(digits);
    if (looked.current !== digits) return;
    if (!result.ok) { setLookup({ state: "error", text: result.error }); return; }
    const found = result.data.address;
    setDraft((current) => ({ ...current, street: found.street || current.street, district: found.district || current.district, city: found.city, state: found.state }));
    setLookup({ state: "ok", text: `${found.city}/${found.state}` });
    numberInput.current?.focus();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const missing = (["cep", "street", "number", "district", "city", "state"] as const).filter((key) => !draft[key].trim());
    if (missing.length > 0) { setFailure("Preencha CEP, rua, número, bairro, cidade e estado."); return; }
    setFailure(null);
    setBusy(true);
    try {
      const { complement, state, ...rest } = draft;
      const result = await profileApi.save({ address: { ...rest, state: state as StoreAddress["state"], ...(complement.trim() ? { complement } : {}) } });
      if (!result.ok) { setFailure(result.error); return; }
      onSaved(result.data);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="comecar__form" onSubmit={(event) => void submit(event)} noValidate>
      <div className="comecar__grade comecar__grade--cep">
        <Field id="comecar-cep" label="CEP">
          <input id="comecar-cep" value={draft.cep} inputMode="numeric" autoComplete="postal-code" placeholder="00000-000" maxLength={9}
            onChange={(e) => void changeCep(e.target.value)} aria-describedby="comecar-cep-status" />
        </Field>
        <p id="comecar-cep-status" className="comecar__cep-status" data-state={lookup.state} aria-live="polite">
          {lookup.state === "busy" && "Buscando o endereço…"}
          {lookup.state === "ok" && <><Icon name="check" size={16} aria-hidden="true" /> {lookup.text}. Confira o endereço e informe o número.</>}
          {lookup.state === "error" && lookup.text}
        </p>
      </div>
      <div className="comecar__grade comecar__grade--rua">
        <Field id="comecar-rua" label="Rua"><input id="comecar-rua" value={draft.street} maxLength={120} autoComplete="address-line1" onChange={(e) => set("street", e.target.value)} /></Field>
        <Field id="comecar-numero" label="Número"><input id="comecar-numero" ref={numberInput} value={draft.number} maxLength={20} onChange={(e) => set("number", e.target.value)} /></Field>
      </div>
      <div className="comecar__grade">
        <Field id="comecar-complemento" label="Complemento (opcional)"><input id="comecar-complemento" value={draft.complement} maxLength={60} placeholder="Loja 2, sala 3…" onChange={(e) => set("complement", e.target.value)} /></Field>
        <Field id="comecar-bairro" label="Bairro"><input id="comecar-bairro" value={draft.district} maxLength={80} onChange={(e) => set("district", e.target.value)} /></Field>
      </div>
      <div className="comecar__grade comecar__grade--cidade">
        <Field id="comecar-cidade" label="Cidade"><input id="comecar-cidade" value={draft.city} maxLength={80} autoComplete="address-level2" onChange={(e) => set("city", e.target.value)} /></Field>
        <Field id="comecar-uf" label="Estado">
          <select id="comecar-uf" value={draft.state} onChange={(e) => set("state", e.target.value)}>
            <option value="">UF</option>
            {BR_STATES.map((uf) => <option key={uf} value={uf}>{uf}</option>)}
          </select>
        </Field>
      </div>
      <FormError text={failure} />
      <StepActions submit primaryLabel="Salvar e continuar" busy={busy} onSkip={onSkip} hint="O endereço aparece no cardápio e no recibo." />
    </form>
  );
}

// ---------- 3. Como receber: chave Pix ou Mercado Pago ----------
const KEY_PLACEHOLDER: Record<PixKeyType, string> = {
  CPF: "000.000.000-00", CNPJ: "00.000.000/0000-00", PHONE: "(21) 99999-9999", EMAIL: "voce@exemplo.com", RANDOM: "1a2b3c4d-…",
};

/** Como a chave aparece no campo (com máscara); o servidor guarda no formato do Banco Central. */
const keyForInput = (type: PixKeyType, raw: string) => (type === "PHONE" ? maskPhoneInput(raw) : type === "CPF" || type === "CNPJ" ? formatTaxId(raw) : raw);

export function PaymentStep({ store, profile, onSaved, onSkip, onLeaveTo }: {
  store: StoreSettings; profile: Profile; onSaved: (view: StoreProfileView) => void; onSkip: () => void; onLeaveTo: (href: string) => void;
}) {
  const [mode, setMode] = useState<"KEY" | "MP">(profile.mercadoPagoConnected && !profile.pix ? "MP" : "KEY");
  const docKind = profile.taxId ? taxIdKind(profile.taxId) : null;
  const [type, setType] = useState<PixKeyType>(profile.pix?.type ?? docKind ?? "PHONE");
  const [key, setKey] = useState(profile.pix ? keyForInput(profile.pix.type, profile.pix.key) : docKind && profile.taxId ? formatTaxId(profile.taxId) : maskPhoneInput(store.whatsapp ?? ""));
  const [receiverName, setReceiverName] = useState(profile.pix?.receiverName ?? store.name);
  const [city, setCity] = useState(profile.pix?.city ?? profile.address?.city ?? "");
  const [errors, setErrors] = useState<{ key?: string; receiverName?: string; city?: string }>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function changeType(next: PixKeyType) {
    setType(next);
    setErrors({});
    if (next === docKind && profile.taxId) setKey(formatTaxId(profile.taxId));
    else if (next === "PHONE") setKey(maskPhoneInput(store.whatsapp ?? ""));
    else setKey("");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const next: typeof errors = {};
    if (!normalizePixKey(type, key)) next.key = PIX_KEY_INVALID_MESSAGE[type];
    if (!receiverName.trim()) next.receiverName = "Informe o nome de quem recebe (como está no banco).";
    if (!city.trim()) next.city = "Informe a cidade de quem recebe.";
    setErrors(next);
    setFailure(null);
    if (Object.keys(next).length > 0) return;
    setBusy(true);
    try {
      const result = await profileApi.save({ pix: { type, key, receiverName, city } });
      if (!result.ok) { setFailure(result.error); return; }
      onSaved(result.data);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="comecar__form">
      <div className="comecar__opcoes" role="radiogroup" aria-label="Como você quer receber o Pix">
        <button type="button" role="radio" aria-checked={mode === "KEY"} className="comecar__opcao" onClick={() => setMode("KEY")}>
          <strong>Minha chave Pix</strong>
          <span>O cliente paga pelo QR Code com o valor do pedido. Sua equipe confere o recebimento e confirma o Pix no painel. Sem taxa.</span>
        </button>
        <button type="button" role="radio" aria-checked={mode === "MP"} className="comecar__opcao" onClick={() => setMode("MP")}>
          <strong>Mercado Pago {profile.mercadoPagoConnected && <span className="comecar__ok">conectado</span>}</strong>
          <span>O Pix é confirmado automaticamente e o pedido segue para a cozinha. O Mercado Pago cobra uma taxa.</span>
        </button>
      </div>

      {mode === "KEY" && (
        <form onSubmit={(event) => void submit(event)} noValidate className="comecar__form">
          <fieldset className="comecar__tipos">
            <legend>Tipo da chave</legend>
            {PIX_KEY_TYPES.map((t) => (
              <label key={t} className="comecar__chip">
                <input type="radio" name="comecar-pix-tipo" value={t} checked={type === t} onChange={() => changeType(t)} />
                {PIX_KEY_TYPE_LABEL[t]}
              </label>
            ))}
          </fieldset>
          <Field id="comecar-pix-chave" label="Chave Pix" error={errors.key}>
            <input id="comecar-pix-chave" value={key} maxLength={120} spellCheck={false} autoComplete="off" placeholder={KEY_PLACEHOLDER[type]}
              inputMode={type === "PHONE" || type === "CPF" ? "numeric" : type === "EMAIL" ? "email" : "text"}
              onChange={(e) => { setKey(keyForInput(type, e.target.value)); setErrors((c) => ({ ...c, key: undefined })); }} aria-invalid={Boolean(errors.key)} />
          </Field>
          <div className="comecar__grade">
            <Field id="comecar-pix-nome" label="Nome de quem recebe" error={errors.receiverName} hint="Como aparece no banco. Sai sem acento no Pix.">
              <input id="comecar-pix-nome" value={receiverName} maxLength={60} onChange={(e) => { setReceiverName(e.target.value); setErrors((c) => ({ ...c, receiverName: undefined })); }} aria-invalid={Boolean(errors.receiverName)} />
            </Field>
            <Field id="comecar-pix-cidade" label="Cidade" error={errors.city}>
              <input id="comecar-pix-cidade" value={city} maxLength={60} onChange={(e) => { setCity(e.target.value); setErrors((c) => ({ ...c, city: undefined })); }} aria-invalid={Boolean(errors.city)} />
            </Field>
          </div>
          <FormError text={failure} />
          <StepActions submit primaryLabel="Salvar e continuar" busy={busy} onSkip={onSkip}
            hint="Confira a chave no aplicativo do banco. O Pix vai para a conta vinculada a ela." />
        </form>
      )}

      {mode === "MP" && (
        profile.mercadoPagoConnected
          ? <>
              <StateMessage tone="success" title="Mercado Pago conectado">O Mercado Pago já confirma o Pix dos pedidos automaticamente.</StateMessage>
              <StepActions primaryLabel="Continuar" onPrimary={onSkip} onSkip={onSkip} />
            </>
          : <>
              <StateMessage tone="info" title="A conexão é feita na tela de Pagamentos">Você entra na sua conta do Mercado Pago e autoriza a loja. Depois volte aqui pelo aviso no topo do painel.</StateMessage>
              <StepActions primaryLabel="Conectar o Mercado Pago" onPrimary={() => onLeaveTo("/dashboard/pagamentos")} onSkip={onSkip} />
            </>
      )}
    </div>
  );
}

// ---------- 5. Horários e entrega ----------
export function HoursStep({ store, saveSettings, onDone, onSkip }: {
  store: StoreSettings; saveSettings: SaveSettings; onDone: () => Promise<void>; onSkip: () => void;
}) {
  const [hasGrid, setHasGrid] = useState<boolean | null>(null);
  const [previous, setPrevious] = useState<StoredSchedule | null>(null);
  const [editHours, setEditHours] = useState(false);
  const [days, setDays] = useState<boolean[]>([true, false, true, true, true, true, true]);
  const [open, setOpen] = useState("18:00");
  const [close, setClose] = useState("23:00");
  const [delivery, setDelivery] = useState(store.deliveryEnabled);
  const [pickup, setPickup] = useState(store.pickupEnabled);
  const [fee, setFee] = useState(maskMoneyInput(String(store.deliveryFeeCents ?? 0)));
  const [minOrder, setMinOrder] = useState(store.minOrderCents ? maskMoneyInput(String(store.minOrderCents)) : "");
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void profileApi.hours().then((result) => {
      if (!active) return;
      const stored = result.ok ? result.data.hours.schedule : null;
      const exists = stored !== null;
      setPrevious(stored);
      setHasGrid(exists);
      setEditHours(!exists);
    });
    return () => { active = false; };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFailure(null);
    if (!delivery && !pickup) { setFailure("Ligue a entrega, a retirada ou as duas: o cliente precisa escolher uma."); return; }
    const week = editHours ? weekFromSimpleHours(days, normalizeClock(open), normalizeClock(close)) : null;
    if (editHours && (!week || !days.some(Boolean))) {
      setFailure(days.some(Boolean) ? "Confira as horas: escreva como 18:00 e use horas diferentes para abrir e fechar." : "Marque ao menos um dia aberto.");
      return;
    }
    setBusy(true);
    try {
      if (week) {
        const saved = await profileApi.saveWeek(week, previous);
        if (!saved.ok) { setFailure(saved.error); return; }
      }
      const settings: StoreSettingsInput = { deliveryEnabled: delivery, pickupEnabled: pickup, deliveryFeeCents: delivery ? digitsToCents(fee || "0") : store.deliveryFeeCents };
      if (minOrder.trim()) settings.minOrderCents = digitsToCents(minOrder);
      const result = await saveSettings(settings);
      if (result.kind === "error") { setFailure(result.text); return; }
      await onDone();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="comecar__form" onSubmit={(event) => void submit(event)} noValidate>
      <fieldset className="comecar__bloco">
        <legend>Quando a loja abre</legend>
        {hasGrid === null && <p className="comecar__dica">Carregando o horário…</p>}
        {hasGrid && !editHours && (
          <div className="comecar__ja-tem">
            <span><Icon name="check" size={16} aria-hidden="true" /> Você já tem um horário cadastrado.</span>
            <Button variant="quiet" onClick={() => setEditHours(true)}>Trocar por um horário simples</Button>
          </div>
        )}
        {editHours && (
          <>
            <div className="comecar__dias" role="group" aria-label="Dias abertos">
              {WEEKDAY_SHORT.map((label, day) => (
                <button key={label} type="button" className="comecar__chip" aria-pressed={days[day]}
                  onClick={() => setDays((current) => current.map((v, i) => (i === day ? !v : v)))}>{label}</button>
              ))}
            </div>
            <div className="comecar__horas">
              <label>Abre às <input value={open} maxLength={5} inputMode="numeric" placeholder="18:00" onChange={(e) => setOpen(e.target.value)} onBlur={(e) => setOpen(normalizeClock(e.target.value))} /></label>
              <label>Fecha às <input value={close} maxLength={5} inputMode="numeric" placeholder="23:00" onChange={(e) => setClose(e.target.value)} onBlur={(e) => setClose(normalizeClock(e.target.value))} /></label>
            </div>
            <p className="comecar__dica">Se a loja fecha de madrugada, informe a hora normalmente, como 02:00. Depois, ajuste o intervalo de almoço e os feriados em Horários.</p>
          </>
        )}
      </fieldset>

      <fieldset className="comecar__bloco">
        <legend>Como o pedido chega</legend>
        <label className="comecar__liga"><input type="checkbox" checked={delivery} onChange={(e) => setDelivery(e.target.checked)} /> Entrega (a loja leva até o cliente)</label>
        <label className="comecar__liga"><input type="checkbox" checked={pickup} onChange={(e) => setPickup(e.target.checked)} /> Retirada (o cliente busca na loja)</label>
        <div className="comecar__grade">
          {delivery && (
            <div className="ds-field">
              <label htmlFor="comecar-taxa">Taxa de entrega</label>
              <MoneyInput id="comecar-taxa" name="taxa" value={fee} onChange={setFee} />
              <p>Use R$ 0,00 para oferecer entrega grátis. Em Entrega, você pode definir taxas por bairro.</p>
            </div>
          )}
          <div className="ds-field">
            <label htmlFor="comecar-minimo">Pedido mínimo (opcional)</label>
            <MoneyInput id="comecar-minimo" name="minimo" value={minOrder} onChange={setMinOrder} />
          </div>
        </div>
      </fieldset>
      <FormError text={failure} />
      <StepActions submit primaryLabel="Salvar e terminar" busy={busy} onSkip={onSkip} />
    </form>
  );
}
