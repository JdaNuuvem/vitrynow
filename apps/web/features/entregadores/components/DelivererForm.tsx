"use client";

import { useId, useRef, useState } from "react";
import { BOND_LABEL, PAY_MODE_LABEL, payDaily, payPerDelivery, type DelivererBond, type DelivererInput, type DelivererPayMode, type DelivererProfile } from "@/core/domain/deliveries";
import { Button, StateMessage } from "@/shared/design/components";
import { digitsToCents, maskMoneyInput } from "@/shared/format/money";
import { maskPhoneInput, PHONE_INPUT_PROPS } from "@/shared/format/phone";
import { MoneyInput } from "@/shared/ui/MoneyInput";
import { Modal } from "@/shared/ui/Modal";

const centsToMask = (cents?: number) => maskMoneyInput(String(cents ?? 0));

// Cadastro do entregador em três blocos: quem é, como trabalha e (só o dono) quanto recebe.
export function DelivererForm({ initial, owner, onSave, onClose }: {
  initial?: DelivererProfile;
  owner: boolean;
  onSave: (input: DelivererInput) => Promise<string | null>;
  onClose: () => void;
}) {
  const title = useId();
  const [name, setName] = useState(initial?.name ?? "");
  const [phone, setPhone] = useState(initial?.phone ? maskPhoneInput(initial.phone) : "");
  const [document, setDocument] = useState(initial?.document ?? "");
  const [vehicle, setVehicle] = useState(initial?.vehicle ?? "");
  const [note, setNote] = useState(initial?.note ?? "");
  const [bond, setBond] = useState<DelivererBond>(initial?.bond ?? "PROPRIO");
  const [payMode, setPayMode] = useState<DelivererPayMode>(initial?.payMode ?? "POR_ENTREGA");
  const [perDelivery, setPerDelivery] = useState(centsToMask(initial?.perDeliveryCents));
  const [daily, setDaily] = useState(centsToMask(initial?.dailyCents));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  async function submit() {
    if (inFlight.current || !name.trim()) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    const digits = phone.replace(/\D/g, "");
    const input: DelivererInput = {
      name: name.trim(), ...(digits ? { phone: digits } : {}),
      document: document.trim() || null, vehicle: vehicle.trim() || null, note: note.trim() || null, bond,
      ...(owner ? { payMode, perDeliveryCents: payPerDelivery(payMode) ? digitsToCents(perDelivery) : 0, dailyCents: payDaily(payMode) ? digitsToCents(daily) : 0 } : {}),
    };
    try {
      const failure = await onSave(input);
      if (failure) setError(failure);
      else onClose();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return <Modal open labelledBy={title} width={620} sheetOnMobile fitContent onClose={() => { if (!inFlight.current) onClose(); }}>
    <form className="entregadores__form" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <h2 id={title}>{initial ? `Editar ${initial.name}` : "Novo entregador"}</h2>
      <fieldset className="entregadores__fieldset">
        <legend>Quem é</legend>
        <label>Nome completo<input required maxLength={80} autoFocus value={name} disabled={busy} onChange={(e) => setName(e.target.value)} /></label>
        <div className="entregadores__row2">
          <label>Telefone (WhatsApp)<input {...PHONE_INPUT_PROPS} value={phone} disabled={busy} onChange={(e) => setPhone(maskPhoneInput(e.target.value))} /></label>
          <label>Documento (opcional)<input maxLength={30} value={document} disabled={busy} placeholder="CPF ou RG" onChange={(e) => setDocument(e.target.value)} /></label>
        </div>
      </fieldset>
      <fieldset className="entregadores__fieldset">
        <legend>Como trabalha</legend>
        <div className="entregadores__row2">
          <label>Vínculo<select value={bond} disabled={busy} onChange={(e) => setBond(e.target.value as DelivererBond)}>
            {Object.entries(BOND_LABEL).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select></label>
          <label>Veículo (opcional)<input maxLength={120} value={vehicle} disabled={busy} placeholder="Ex.: Moto, placa ABC1D23" onChange={(e) => setVehicle(e.target.value)} /></label>
        </div>
        <label>Observações (opcional)<input maxLength={300} value={note} disabled={busy} placeholder="Ex.: só trabalha à noite" onChange={(e) => setNote(e.target.value)} /></label>
      </fieldset>
      {owner && <fieldset className="entregadores__fieldset">
        <legend>Quanto recebe</legend>
        <label>Forma de pagamento<select value={payMode} disabled={busy} onChange={(e) => setPayMode(e.target.value as DelivererPayMode)}>
          {Object.entries(PAY_MODE_LABEL).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select></label>
        <div className="entregadores__row2">
          {payPerDelivery(payMode) && <label>Valor por entrega<MoneyInput name="perDelivery" value={perDelivery} onChange={setPerDelivery} /></label>}
          {payDaily(payMode) && <label>Valor da diária<MoneyInput name="daily" value={daily} onChange={setDaily} /></label>}
        </div>
        <p className="entregadores__hint">
          {payMode === "PERSONALIZADO" ? "Sem cálculo automático: no fechamento você digita o valor combinado." : "O valor fica gravado em cada entrega na hora de atribuir: mudar aqui não altera o que já foi combinado."}
        </p>
      </fieldset>}
      {!owner && <p className="entregadores__hint">Quanto o entregador recebe é o dono quem define.</p>}
      {error && <StateMessage tone="danger" title="Cadastro não salvo">{error}</StateMessage>}
      <div className="entregadores__actions">
        <Button onClick={onClose} disabled={busy}>Cancelar</Button>
        <Button type="submit" variant="primary" busy={busy}>{initial ? "Salvar alterações" : "Cadastrar entregador"}</Button>
      </div>
    </form>
  </Modal>;
}
