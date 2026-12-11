"use client";

import {
  matchesStaffPreset,
  STAFF_AREA_LABELS,
  STAFF_AREAS,
  STAFF_FUNCTION_PRESETS,
  STAFF_FUNCTIONS,
  type StaffArea,
  type StaffFunction,
} from "@meucardapio/shared-types/constants";

// Função + ajuste fino (EQUIPE-FUNCOES): escolher a função marca as áreas dela; depois dá para marcar ou desmarcar área por área.
export type Access = { staffFunction: StaffFunction; areas: StaffArea[] };

export const presetAccess = (staffFunction: StaffFunction): Access => ({ staffFunction, areas: STAFF_AREAS.filter((area) => STAFF_FUNCTION_PRESETS[staffFunction].areas.includes(area)) });

export function accessSummary(access: { staffFunction?: StaffFunction | null; areas?: readonly string[] }): string {
  if (!access.staffFunction) return "Funcionário";
  const label = STAFF_FUNCTION_PRESETS[access.staffFunction].label;
  return matchesStaffPreset(access.staffFunction, access.areas ?? []) ? label : `${label} (personalizado)`;
}

export function AccessPicker({ idPrefix, value, onChange, disabled }: { idPrefix: string; value: Access; onChange: (next: Access) => void; disabled?: boolean }) {
  function toggle(area: StaffArea) {
    const areas = value.areas.includes(area) ? value.areas.filter((item) => item !== area) : [...value.areas, area];
    onChange({ ...value, areas: STAFF_AREAS.filter((item) => areas.includes(item)) });
  }

  return (
    <div className="equipe-access">
      <label className="equipe-access__function">
        Função
        <select id={`${idPrefix}-function`} value={value.staffFunction} disabled={disabled} onChange={(event) => onChange(presetAccess(event.target.value as StaffFunction))}>
          {STAFF_FUNCTIONS.map((fn) => (
            <option key={fn} value={fn}>
              {STAFF_FUNCTION_PRESETS[fn].label}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="equipe-access__areas" disabled={disabled}>
        <legend>O que pode usar</legend>
        {STAFF_AREAS.map((area) => (
          <label key={area} className="equipe-access__area">
            <input type="checkbox" checked={value.areas.includes(area)} onChange={() => toggle(area)} />
            <span>
              <strong>{STAFF_AREA_LABELS[area].label}</strong>
              <small>{STAFF_AREA_LABELS[area].hint}</small>
            </span>
          </label>
        ))}
      </fieldset>
      {!matchesStaffPreset(value.staffFunction, value.areas) && <p className="equipe-access__custom">Acesso personalizado para esta pessoa.</p>}
      {value.areas.length === 0 && <p className="equipe__error" role="alert">Marque pelo menos uma área.</p>}
    </div>
  );
}
