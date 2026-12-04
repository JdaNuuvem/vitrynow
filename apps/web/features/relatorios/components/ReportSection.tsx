import { Panel } from "@/shared/design/components";

export type ReportRow = { key: string; label: string; value: string | number; share?: number };

export function ReportSection({ title, rows, emptyText }: { title: string; rows: ReportRow[]; emptyText?: string }) {
  return (
    <Panel title={title}>
      {rows.length ? <dl className="relatorios__rows">
        {rows.map((row) => (
          <div key={row.key} className="relatorios__row">
            <dt>{row.label}</dt>
            <dd>
              {row.value}
              {row.share !== undefined && (
                <span className="relatorios__track" aria-hidden="true">
                  <i data-type={row.key} style={{ width: `${Math.min(100, Math.max(0, row.share * 100))}%` }} />
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl> : <p className="relatorios__muted">{emptyText ?? "Sem dados no período."}</p>}
    </Panel>
  );
}
