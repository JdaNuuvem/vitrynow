import { useId, useState, type FormEvent } from "react";
import { deliveryZoneStatus } from "@meucardapio/shared-types";
import type { DeliveryZone, ZoneFields } from "@/core/gateways/DeliveryZonesGateway";
import { digitsToCents, maskMoneyInput } from "@/shared/format/money";
import { MoneyInput } from "@/shared/ui/MoneyInput";
import { Modal } from "@/shared/ui/Modal";
import { pausedUntilLabel } from "./zonesView";

const money = (cents?: number | null) => (cents ? maskMoneyInput(String(cents)) : "");

/** Adicionar, editar ou duplicar (`copyFrom`: tudo igual menos o nome). */
export function ZoneEditor({ zone, copyFrom, regions = [], busy, error, onClose, onSave }: {
  zone?: DeliveryZone;
  copyFrom?: DeliveryZone;
  regions?: string[];
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (fields: ZoneFields) => void;
}) {
  const base = zone ?? copyFrom;
  const regionList = useId();
  const [name, setName] = useState(zone?.name ?? "");
  const [city, setCity] = useState(base?.city ?? "");
  const [state, setState] = useState(base?.state ?? "");
  const [region, setRegion] = useState(base?.region ?? "");
  const [free, setFree] = useState(base ? base.feeCents === 0 : false);
  const [fee, setFee] = useState(base && base.feeCents > 0 ? maskMoneyInput(String(base.feeCents)) : "");
  const [minimum, setMinimum] = useState(base?.etaMinMinutes?.toString() ?? "");
  const [maximum, setMaximum] = useState(base?.etaMaxMinutes?.toString() ?? "");
  const [minOrder, setMinOrder] = useState(money(base?.minOrderCents));
  const [threshold, setThreshold] = useState(money(base?.freeFromCents));
  const [active, setActive] = useState(base?.active ?? true);
  const [resume, setResume] = useState(false);
  const [notes, setNotes] = useState(base?.notes ?? "");
  const [validation, setValidation] = useState("");
  const paused = zone && deliveryZoneStatus(zone) === "PAUSADO" && zone.pausedUntil;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setValidation("Informe o nome do bairro.");
    if (state.trim() && !/^[A-Za-z]{2}$/.test(state.trim())) return setValidation("Use a sigla do estado com 2 letras (ex.: SP).");
    const feeCents = free ? 0 : digitsToCents(fee);
    if (!free && feeCents <= 0) return setValidation("Informe a taxa de entrega ou marque \"Entrega grátis neste bairro\".");
    if (feeCents > 10_000_000) return setValidation("Informe uma taxa de até R$ 100.000,00.");
    if (minimum && maximum && Number(minimum) > Number(maximum)) return setValidation("O prazo mínimo não pode ser maior que o máximo.");
    setValidation("");
    onSave({
      name: name.trim(), active, feeCents,
      city: city.trim() || null, state: state.trim().toUpperCase() || null, region: region.trim() || null,
      etaMinMinutes: minimum ? Number(minimum) : null, etaMaxMinutes: maximum ? Number(maximum) : null,
      minOrderCents: minOrder ? digitsToCents(minOrder) || null : null,
      freeFromCents: !free && threshold ? digitsToCents(threshold) || null : null,
      notes: notes.trim() || null,
      ...(resume ? { pausedUntil: null } : {}),
    });
  }

  const title = zone ? "Editar bairro" : copyFrom ? `Duplicar ${copyFrom.name}` : "Adicionar bairro";
  return (
    <Modal open onClose={onClose} labelledBy="zone-editor-title" width={560} sheetOnMobile>
      <form className="zones-editor" onSubmit={submit} noValidate>
        <h2 id="zone-editor-title">{title}</h2>
        {copyFrom && <p className="zones-editor__lead">Taxa, prazo e condições copiados de {copyFrom.name}. Só falta o nome.</p>}
        <fieldset disabled={busy}>
          <fieldset className="zones-editor__section">
            <legend>Onde</legend>
            <label>Nome do bairro<input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} autoFocus placeholder="Ex.: Centro" /></label>
            <div className="zones-editor__trio">
              <label>Cidade (opcional)<input value={city} onChange={(e) => setCity(e.target.value)} maxLength={80} /></label>
              <label>UF<input value={state} onChange={(e) => setState(e.target.value.slice(0, 2))} maxLength={2} placeholder="SP" /></label>
            </div>
            <label>Região (opcional, agrupa a lista)
              <input value={region} onChange={(e) => setRegion(e.target.value)} maxLength={60} list={regionList} placeholder="Ex.: Zona Norte" />
              <datalist id={regionList}>{regions.map((item) => <option key={item} value={item} />)}</datalist>
            </label>
          </fieldset>

          <fieldset className="zones-editor__section">
            <legend>Taxa e prazo</legend>
            <label className="zones-editor__check"><input type="checkbox" checked={free} onChange={(e) => setFree(e.target.checked)} /> Entrega grátis neste bairro</label>
            {!free && <label>Taxa de entrega<MoneyInput name="zone-fee" value={fee} onChange={setFee} /></label>}
            <div className="zones-editor__pair">
              <label>Chega em, no mínimo (min)<input type="number" inputMode="numeric" min={1} max={1440} value={minimum} onChange={(e) => setMinimum(e.target.value)} placeholder="20" /></label>
              <label>No máximo (min)<input type="number" inputMode="numeric" min={1} max={1440} value={maximum} onChange={(e) => setMaximum(e.target.value)} placeholder="30" /></label>
            </div>
          </fieldset>

          <details className="zones-editor__section zones-editor__more" open={Boolean(base?.minOrderCents || base?.freeFromCents || base?.notes)}>
            <summary>Condições e observação <small>(opcional)</small></summary>
            <label>Pedido mínimo para este bairro<MoneyInput name="zone-min-order" value={minOrder} onChange={setMinOrder} /></label>
            {!free && <label>Frete grátis a partir de<MoneyInput name="zone-free-from" value={threshold} onChange={setThreshold} /></label>}
            <label>Observação interna (o cliente não vê)<textarea rows={2} maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ex.: entregar só até as 22h" /></label>
          </details>

          <fieldset className="zones-editor__section">
            <legend>Situação</legend>
            <label className="zones-editor__check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Atender este bairro</label>
            {paused && <label className="zones-editor__check"><input type="checkbox" checked={resume} onChange={(e) => setResume(e.target.checked)} /> Retomar agora (está pausado até {pausedUntilLabel(paused)})</label>}
          </fieldset>
        </fieldset>
        {(validation || error) && <p role="alert">{validation || error}</p>}
        <div className="zones-actions">
          <button type="button" disabled={busy} onClick={onClose}>Cancelar</button>
          <button className="zones-primary" disabled={busy}>Salvar bairro</button>
        </div>
      </form>
    </Modal>
  );
}
