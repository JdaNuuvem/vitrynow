"use client";

import { useId, useMemo, useState } from "react";
import { formatCents } from "@/shared/format/money";
import type { DayPoint } from "../services/inicioMetrics";
import "./month-chart.css";

type Unit = "revenueCents" | "orderCount";
const units: Record<Unit, string> = { revenueCents: "Valor dos pedidos", orderCount: "Pedidos" };
const monthFormat = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
const shortDate = (iso: string) => iso.split("-").reverse().join("/");
const monthLabel = (month: string) => monthFormat.format(new Date(month + "-01T00:00:00Z"));
const weekday = new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" });

// Uma lacuna do relatório interrompe a linha. Zero é um ponto sobre a base do gráfico.
function TrendLine({ days, unit, max, id }: { days: DayPoint[]; unit: Unit; max: number; id: string }) {
  const runs: { x: number; y: number }[][] = [];
  let run: { x: number; y: number }[] = [];
  days.forEach((day, i) => {
    const value = day[unit];
    if (value === null) { run = []; return; }
    if (!run.length) runs.push(run);
    run.push({ x: (i + .5) / days.length * 1000, y: max ? 100 - value / max * 100 : 100 });
  });
  return (
    <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true" className="daily-chart__trendline">
      <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stopColor="currentColor" stopOpacity=".28" /><stop offset="1" stopColor="currentColor" stopOpacity=".025" />
      </linearGradient></defs>
      {runs.map((points) => {
        const first = points[0], last = points[points.length - 1];
        const path = "M" + points.map(({ x, y }) => `${x},${y}`).join(" L");
        return <g key={first.x}>
          <path d={path + ` L${last.x},100 L${first.x},100 Z`} fill={`url(#${id})`} />
          <path d={path} fill="none" stroke="currentColor" strokeWidth="2.75" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </g>;
      })}
    </svg>
  );
}

function formatValue(value: number | null, unit: Unit) {
  if (value === null) return "Sem registro";
  if (unit === "revenueCents") return formatCents(value);
  return value === 1 ? "1 pedido" : `${value} pedidos`;
}

// Each page contains at most one calendar month, so a multi-year report stays usable on a phone.
function monthDays(entries: DayPoint[]): DayPoint[] {
  if (!entries.length) return [];
  const byDate = new Map(entries.map((entry) => [entry.date, entry]));
  const first = entries[0].date;
  const firstDay = Number(first.slice(8));
  const lastDay = Number(entries[entries.length - 1].date.slice(8));
  return Array.from({ length: lastDay - firstDay + 1 }, (_, index) => {
    const date = first.slice(0, 8) + String(firstDay + index).padStart(2, "0");
    return byDate.get(date) ?? { date, orderCount: null, revenueCents: null };
  });
}

export function MonthChart({ series, hideMoney = false, continuous = false, trend = false }: { series: DayPoint[]; hideMoney?: boolean; continuous?: boolean; trend?: boolean }) {
  const id = useId();
  const [selectedUnit, setUnit] = useState<Unit>("revenueCents");
  const [selectedMonth, setMonth] = useState("");
  const [selectedDate, setDate] = useState("");
  const [hoveredDate, setHoveredDate] = useState("");
  const groups = useMemo(() => {
    const months = new Map<string, DayPoint[]>();
    for (const point of [...series].sort((a, b) => a.date.localeCompare(b.date))) {
      const key = point.date.slice(0, 7);
      const entries = months.get(key);
      if (entries) entries.push(point);
      else months.set(key, [point]);
    }
    return months;
  }, [series]);
  const months = [...groups.keys()];
  const month = groups.has(selectedMonth) ? selectedMonth : months[months.length - 1];
  const days = continuous ? series : monthDays(groups.get(month) ?? []);
  const singleDay = trend && days.length === 1;
  const periodLabel = singleDay ? shortDate(days[0].date) : continuous && days.length
    ? `${shortDate(days[0].date)} – ${shortDate(days[days.length - 1].date)}`
    : month ? monthLabel(month) : "";
  const unit = hideMoney ? "orderCount" : selectedUnit;
  const graphKey = unit + (continuous ? "week" : month);
  const observed = days.filter((day) => day[unit] !== null);
  const selected = days.find((day) => day.date === selectedDate) ?? observed[observed.length - 1];
  const displayed = days.find((day) => day.date === hoveredDate) ?? selected;
  const max = Math.max(0, ...observed.map((day) => day[unit] ?? 0));

  return (
    <section className={`daily-chart${trend ? " daily-chart--trend" : ""}`} aria-label="Evolução diária dos pedidos">
      <div className="daily-chart__tools">
        {!continuous && months.length > 1 ? (
          <select aria-label="Mês do gráfico" value={month} onChange={(event) => setMonth(event.target.value)}>
            {months.map((key) => <option key={key} value={key}>{monthLabel(key)}</option>)}
          </select>
        ) : periodLabel ? <span className="daily-chart__month">{periodLabel}</span> : null}
        {!hideMoney && (
          <div className="daily-chart__units" role="group" aria-label="Indicador do gráfico">
            {(["revenueCents", "orderCount"] as const).map((key) => (
              <button key={key} type="button" aria-pressed={key === unit} onClick={() => setUnit(key)}>
                {trend && key === "revenueCents" ? "Valor" : units[key]}
              </button>
            ))}
          </div>
        )}
      </div>
      {!observed.length || !displayed ? <p className="daily-chart__empty">{singleDay ? "Ainda não há registros para este dia." : "Ainda não há dados por dia neste período."}</p> : singleDay ? (
        <div className="daily-chart__day" aria-live="polite" aria-atomic="true">
          <span>{units[unit]}</span>
          <strong key={unit}>{formatValue(displayed[unit], unit)}</strong>
        </div>
      ) : (
        <>
          <div className="daily-chart__readout" aria-live="polite" aria-atomic="true">
            <span>{shortDate(displayed.date)}</span>
            <strong>{formatValue(displayed[unit], unit)}</strong>
          </div>
          <div className="daily-chart__axis" aria-hidden="true">
            <span>{formatValue(max, unit)}</span><span>0</span>
          </div>
          <fieldset className="daily-chart__plot" onPointerLeave={() => setHoveredDate("")}>
            <legend className="sr-only">{units[unit]} por dia. Selecione uma data.</legend>
            {trend && <TrendLine key={graphKey} days={days} max={max} unit={unit} id={id + "-fill"} />}
            {days.map((point, index) => {
              const value = point[unit];
              const selectedPoint = point.date === selected.date;
              return (
                <label key={point.date} className="daily-chart__column" data-highlighted={point === displayed || undefined} title={shortDate(point.date) + " · " + formatValue(value, unit)}
                  onPointerEnter={(event) => { if (event.pointerType === "mouse") setHoveredDate(point.date); }}>
                  <input type="radio" name={id} aria-label={shortDate(point.date) + ", " + formatValue(value, unit)}
                    checked={selectedPoint} onChange={() => { setDate(point.date); setHoveredDate(""); }} />
                  {trend ? value !== null && <span key={graphKey} aria-hidden="true" className="daily-chart__point" style={{
                    bottom: (max > 0 ? value / max * 100 : 0) + "%",
                    animationDelay: `${80 + 560 * index / days.length}ms`,
                  }} />
                    : <span aria-hidden="true" className="daily-chart__bar" data-missing={value === null}
                      style={{ height: max > 0 && value !== null ? (value / max) * 100 + "%" : "0%" }} />}
                </label>
              );
            })}
          </fieldset>
          {trend && continuous ? <div className="daily-chart__weekdays" aria-hidden="true">{days.map((day) =>
            <span key={day.date}>{weekday.format(new Date(day.date + "T12:00:00Z")).replace(".", "")}</span>
          )}</div> : <div className="daily-chart__dates" aria-hidden="true">
            <span>{shortDate(days[0].date)}</span>
            {days.length > 1 && <span>{shortDate(days[days.length - 1].date)}</span>}
          </div>}
          <details className="daily-chart__data">
            <summary>Ver valores por dia</summary>
            <table>
              <caption>{periodLabel}</caption>
              <thead><tr><th scope="col">Data</th><th scope="col">Pedidos</th>{!hideMoney && <th scope="col">Valor dos pedidos</th>}</tr></thead>
              <tbody>{days.map((point) => (
                <tr key={point.date}>
                  <th scope="row">{shortDate(point.date)}</th>
                  <td>{point.orderCount ?? "Sem registro"}</td>
                  {!hideMoney && <td>{formatValue(point.revenueCents, "revenueCents")}</td>}
                </tr>
              ))}</tbody>
            </table>
          </details>
        </>
      )}
    </section>
  );
}
