"use client";

import { useMemo, useState } from "react";
import {
  DEFAULT_NEARBY_BANDS, NEARBY_BANDS_MAX, NEARBY_BANDS_ORDER_MESSAGE, NEARBY_RADIUS_MAX_KM,
  feeForDistance, formatKm, parseKm, type DeviceOrigin, type NearbyBand, type NearbyZonesView,
} from "@meucardapio/shared-types";
import { Button, StateMessage } from "@/shared/design/components";
import { digitsToCents, formatCents, maskMoneyInput } from "@/shared/format/money";
import { MoneyInput } from "@/shared/ui/MoneyInput";
import { nearbyApi } from "./nearbyApi";
import { accuracyLabel, locateDevice } from "./deviceLocation";
import "./nearby.css";

type BandDraft = { km: string; fee: string };
const toDraft = (band: NearbyBand): BandDraft => ({ km: String(band.upToKm).replace(".", ","), fee: maskMoneyInput(String(band.feeCents)) });

/** Faixas digitadas → faixas válidas, ou o motivo de não serem. */
function readBands(drafts: BandDraft[]): { bands: NearbyBand[] } | { error: string } {
  const bands: NearbyBand[] = [];
  for (const draft of drafts) {
    const km = parseKm(draft.km);
    if (km === null) return { error: "Preencha os km de cada faixa (ex.: 2 ou 2,5)." };
    if (km > NEARBY_RADIUS_MAX_KM) return { error: `A busca vai até ${NEARBY_RADIUS_MAX_KM} km.` };
    bands.push({ upToKm: km, feeCents: digitsToCents(draft.fee) });
  }
  if (bands.some((band, i) => i > 0 && band.upToKm <= bands[i - 1].upToKm)) return { error: NEARBY_BANDS_ORDER_MESSAGE };
  return { bands };
}

/**
 * BAIRROS AO REDOR: o dono diz quanto cobra por distância ("até 2 km, R$ 5") e o sistema lista os bairros em volta da
 * loja (mapa aberto, OpenStreetMap) já com a taxa. Ele confere, desmarca o que não atende e adiciona de uma vez.
 * Mexer nas faixas depois da busca recalcula as taxas na hora, sem buscar de novo.
 */
export function NearbyZones({ onAdded, intro = true }: { onAdded?: (created: number) => void | Promise<void>; intro?: boolean }) {
  const [drafts, setDrafts] = useState<BandDraft[]>(() => DEFAULT_NEARBY_BANDS.map(toDraft));
  const [result, setResult] = useState<NearbyZonesView | null>(null);
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  // De onde a busca parte: endereço cadastrado da loja ou a localização atual do aparelho (API de geolocalização do navegador).
  const [from, setFrom] = useState<"store" | "device">("store");
  const [device, setDevice] = useState<DeviceOrigin | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);

  const read = readBands(drafts);
  const bands = "bands" in read ? read.bands : null;
  const rows = useMemo(() => (result?.places ?? []).map((place) => {
    const fee = bands ? feeForDistance(bands, place.distanceKm) : null;
    return { ...place, fee, available: !place.exists && fee !== null };
  }), [result, bands]);
  const chosen = rows.filter((row) => row.available && !unchecked.has(row.name));

  function setDraft(index: number, patch: Partial<BandDraft>) {
    setDrafts((current) => current.map((draft, i) => (i === index ? { ...draft, ...patch } : draft)));
    setMessage("");
  }
  function addBand() {
    setDrafts((current) => {
      const lastKm = parseKm(current[current.length - 1]?.km ?? "") ?? 0;
      return [...current, { km: String(Math.min(lastKm + 2, NEARBY_RADIUS_MAX_KM)), fee: current[current.length - 1]?.fee ?? "" }];
    });
  }

  async function locate() {
    setLocating(true); setLocationError(null);
    const found = await locateDevice();
    setLocating(false);
    if (found.ok) { setDevice(found.origin); return found.origin; }
    setDevice(null); setLocationError(found.error);
    return null;
  }
  function choose(next: "store" | "device") {
    setFrom(next); setLocationError(null);
    if (next === "device" && !device) void locate();
  }

  async function search() {
    if (!bands || busy) return;
    const origin = from === "device" ? device ?? await locate() : null;
    if (from === "device" && !origin) return;
    setBusy(true); setError(null); setMessage("");
    const response = origin ? await nearbyApi.search(bands, origin) : await nearbyApi.search(bands);
    setBusy(false);
    if (!response.ok) { setError(response.error); return; }
    setResult(response.data);
    setUnchecked(new Set());
  }

  async function add() {
    if (busy || chosen.length === 0) return;
    setBusy(true); setError(null);
    const response = await nearbyApi.add(chosen.map((row) => ({ name: row.name, feeCents: row.fee ?? 0 })));
    setBusy(false);
    if (!response.ok) { setError(response.error); return; }
    const { created } = response.data;
    const names = new Set(chosen.map((row) => row.name));
    setResult((current) => current && { ...current, places: current.places.map((p) => (names.has(p.name) ? { ...p, exists: true } : p)) });
    setMessage(created === 1 ? "1 bairro adicionado." : `${created} bairros adicionados.`);
    await onAdded?.(created);
  }

  const toggle = (name: string) => setUnchecked((current) => {
    const next = new Set(current);
    if (next.has(name)) next.delete(name); else next.add(name);
    return next;
  });
  const allOn = chosen.length === rows.filter((row) => row.available).length;

  return (
    <div className="nearby">
      {intro && <p className="nearby__intro">Diga quanto cobra por distância e a gente acha os bairros em volta da loja, já com a taxa. Você confere a lista e adiciona de uma vez.</p>}

      <fieldset className="nearby__faixas" disabled={busy}>
        <legend>Taxa por distância da loja</legend>
        {drafts.map((draft, index) => (
          <div className="nearby__faixa" key={index}>
            <label>Até
              <span className="nearby__km"><input inputMode="decimal" aria-label={`Faixa ${index + 1}: até quantos km`} value={draft.km} onChange={(e) => setDraft(index, { km: e.target.value })} /> km</span>
            </label>
            <label>Taxa<MoneyInput name={`nearby-fee-${index}`} value={draft.fee} onChange={(fee) => setDraft(index, { fee })} /></label>
            {drafts.length > 1 && <button type="button" className="nearby__tirar" aria-label={`Tirar a faixa ${index + 1}`} onClick={() => setDrafts((current) => current.filter((_, i) => i !== index))}>Tirar</button>}
          </div>
        ))}
        {drafts.length < NEARBY_BANDS_MAX && <button type="button" className="nearby__mais" onClick={addBand}>+ Outra faixa</button>}
      </fieldset>
      {"error" in read && <p className="nearby__aviso" role="alert">{read.error}</p>}

      <fieldset className="nearby__origem-escolha" disabled={busy}>
        <legend>Buscar a partir de</legend>
        <label><input type="radio" name="nearby-from" checked={from === "store"} onChange={() => choose("store")} /> Endereço cadastrado da loja</label>
        <label><input type="radio" name="nearby-from" checked={from === "device"} onChange={() => choose("device")} /> Minha localização atual</label>
        {from === "device" && <div className="nearby__local" aria-live="polite">
          {locating ? <span>Pegando sua localização… o navegador pode pedir permissão.</span>
            : device ? <span>Localização pega ({accuracyLabel(device.accuracyM)}). Use quando estiver na loja.</span>
            : null}
          {!locating && <button type="button" onClick={() => void locate()}>{device ? "Atualizar localização" : "Tentar de novo"}</button>}
        </div>}
        {from === "device" && locationError && <p className="nearby__aviso" role="alert">{locationError}</p>}
      </fieldset>

      <Button variant={result ? "secondary" : "primary"} busy={busy && !result} disabled={!bands || busy || locating || (from === "device" && !device && !!locationError)} onClick={() => void search()}>
        {result ? "Buscar de novo" : "Buscar bairros ao redor"}
      </Button>
      {error && <StateMessage tone="danger" title="Não deu para concluir">{error}</StateMessage>}
      {message && <StateMessage tone="success" title={message}>Eles já estão na lista de bairros. Dá para editar a taxa e o prazo de cada um.</StateMessage>}

      {result && (
        <div className="nearby__resultado">
          <p className="nearby__origem">{result.origin.source === "DEVICE" ? "Buscando a partir de onde você está:" : "Loja localizada em:"} <strong>{result.origin.label || "endereço cadastrado"}</strong></p>
          {result.origin.approximate && <p className="nearby__aviso">{result.origin.source === "DEVICE"
            ? "A localização do aparelho veio com pouca precisão (sem GPS): as distâncias são aproximadas."
            : "O mapa achou só a rua ou o bairro da loja, não o número: as distâncias são aproximadas."}</p>}
          {rows.length === 0
            ? <StateMessage title={`Nenhum bairro com nome no mapa até ${formatKm(result.radiusKm)}`}>Aumente a última faixa e busque de novo, ou adicione os bairros à mão.</StateMessage>
            : <>
                <div className="nearby__topo">
                  <strong>{rows.length} bairro(s) até {formatKm(result.radiusKm)}</strong>
                  <button type="button" onClick={() => setUnchecked(allOn ? new Set(rows.map((row) => row.name)) : new Set())}>{allOn ? "Desmarcar todos" : "Marcar todos"}</button>
                </div>
                <ul className="nearby__lista">
                  {rows.map((row) => (
                    <li key={row.name} data-off={!row.available || undefined}>
                      <label>
                        <input type="checkbox" disabled={!row.available || busy} checked={row.available && !unchecked.has(row.name)} onChange={() => toggle(row.name)} />
                        <span className="nearby__nome">{row.name}</span>
                        <small>{formatKm(row.distanceKm)}</small>
                        <b>{row.exists ? "Já cadastrado" : row.fee === null ? "Fora das faixas" : formatCents(row.fee)}</b>
                      </label>
                    </li>
                  ))}
                </ul>
                <p className="nearby__dica">Distância em linha reta até o centro do bairro. O caminho de rua costuma ser um pouco maior.</p>
                <Button variant="primary" busy={busy} disabled={chosen.length === 0 || busy} onClick={() => void add()}>
                  {chosen.length === 1 ? "Adicionar 1 bairro" : `Adicionar ${chosen.length} bairros`}
                </Button>
              </>}
        </div>
      )}
    </div>
  );
}

/** Na tela de Entrega: aberto quando a loja ainda não tem bairro; depois fica recolhido no topo. */
export function NearbyZonesPanel({ startOpen, onAdded }: { startOpen: boolean; onAdded: () => void | Promise<void> }) {
  const [open, setOpen] = useState(startOpen);
  return (
    <details className="zones-panel nearby-panel" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Adicionar bairros ao redor da loja <span>por km</span></summary>
      {open && <NearbyZones onAdded={onAdded} />}
    </details>
  );
}
