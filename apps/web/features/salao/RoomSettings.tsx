"use client";

import { useEffect, useState } from "react";
import { FLOOR_LEVEL_LABEL, FLOOR_LEVELS, ROOM_SIZE_MAX_METERS, ROOM_SIZE_MIN_METERS, type FloorLevel, type RoomShape, type RoomSize } from "@meucardapio/shared-types";
import { StatusBadge } from "@/shared/design/components";
import { roomSide } from "./scene/roomPlan";

// SALÃO 3D — tamanho do salão e andares.
//  - RoomSettingsBar (modo organizar, só o dono): tamanho automático (as paredes seguem as mesas) ou em metros, e 1 ou 2 andares.
//  - FloorSwitch (sempre que o salão tem dois andares): escolhe o andar mostrado. O andar que não está na tela mostra quantas
//    mesas dele chamaram o garçom ou pediram a conta (aviso real, de GET /api/tables), para ninguém perder um chamado.

const meters = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 2 });

/** Campo de metros: digita à vontade e vale ao sair do campo ou apertar Enter (os limites só entram aí). */
function SizeField({ label, value, onCommit }: { label: string; value: number; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState(meters(value));
  useEffect(() => setDraft(meters(value)), [value]);
  const commit = () => {
    const next = roomSide(draft, value);
    setDraft(meters(next));
    if (next !== value) onCommit(next);
  };
  return (
    <label className="salao__size">
      {label}
      <input
        type="text"
        inputMode="decimal"
        value={draft}
        aria-describedby="salao-size-limits"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } }}
      />
      <span aria-hidden="true">m</span>
    </label>
  );
}

type BarProps = {
  roomShape: RoomShape;
  roomSize: RoomSize | null;
  floorCount: FloorLevel;
  /** Mesas e elementos no andar de cima (com algum, não dá para voltar a um andar só). */
  upstairs: number;
  /** Mesas e elementos fora das paredes (só com tamanho fixo). */
  outside: number;
  onAuto: () => void;
  onFit: () => void;
  onSize: (size: RoomSize, key: string) => void;
  onFloors: (floors: FloorLevel) => void;
};

export function RoomSettingsBar({ roomShape, roomSize, floorCount, upstairs, outside, onAuto, onFit, onSize, onFloors }: BarProps) {
  const square = roomShape === "SQUARE";
  return (
    <div className="salao__editbar" aria-label="Tamanho e andares do salão" role="group">
      <span className="salao__muted">Tamanho:</span>
      <div role="radiogroup" aria-label="Tamanho do salão" className="salao__group">
        <button type="button" role="radio" aria-checked={!roomSize} className="salao__shape" onClick={() => roomSize && onAuto()}>Automático</button>
        <button type="button" role="radio" aria-checked={!!roomSize} className="salao__shape" onClick={() => !roomSize && onFit()}>Em metros</button>
      </div>
      {roomSize ? (
        <>
          <SizeField label={square ? "Lado" : "Largura"} value={roomSize.width} onCommit={(width) => onSize({ width, depth: square ? width : roomSize.depth }, "size:width")} />
          {!square ? <SizeField label="Profundidade" value={roomSize.depth} onCommit={(depth) => onSize({ ...roomSize, depth }, "size:depth")} /> : null}
          <span id="salao-size-limits" className="salao__muted">
            {meters(roomSize.width * (square ? roomSize.width : roomSize.depth))} m² · de {ROOM_SIZE_MIN_METERS} a {ROOM_SIZE_MAX_METERS} m
          </span>
          {outside ? <StatusBadge tone="warning">{outside === 1 ? "1 item fora das paredes" : `${outside} itens fora das paredes`}</StatusBadge> : null}
        </>
      ) : (
        <span className="salao__muted">As paredes acompanham as mesas.</span>
      )}
      <span className="salao__editbar-sep" aria-hidden="true" />
      <span className="salao__muted">Andares:</span>
      <div role="radiogroup" aria-label="Andares do salão" className="salao__group">
        {FLOOR_LEVELS.map((n) => (
          <button key={n} type="button" role="radio" aria-checked={floorCount === n} className="salao__shape"
            aria-disabled={n === 1 && floorCount === 2 && upstairs > 0 ? true : undefined}
            title={n === 1 && upstairs ? "Leve as mesas e os elementos do andar de cima para o térreo antes" : undefined}
            onClick={() => floorCount !== n && onFloors(n)}>
            {n === 1 ? "1 andar" : "2 andares"}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Andar mostrado na tela (salão com dois andares). */
export function FloorSwitch({ level, onChange, alerts }: { level: FloorLevel; onChange: (level: FloorLevel) => void; alerts: Record<FloorLevel, number> }) {
  return (
    <div role="radiogroup" aria-label="Andar" className="salao__group salao__floors">
      {FLOOR_LEVELS.map((n) => (
        <button key={n} type="button" role="radio" aria-checked={level === n} className="salao__shape" onClick={() => onChange(n)}
          aria-label={alerts[n] && level !== n ? `${FLOOR_LEVEL_LABEL[n]}, ${alerts[n]} ${alerts[n] === 1 ? "mesa chamando" : "mesas chamando"}` : undefined}>
          {FLOOR_LEVEL_LABEL[n]}
          {alerts[n] && level !== n ? <StatusBadge tone="warning">{alerts[n]}</StatusBadge> : null}
        </button>
      ))}
    </div>
  );
}
