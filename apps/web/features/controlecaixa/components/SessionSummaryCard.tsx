import type { CashSession } from "@/core/domain/cashier";
import { formatCents } from "@/shared/format/money";
import { activeStoreTimezone, formatInStoreTimezone } from "@/shared/format/storeTime";

export function SessionSummaryCard({ session, expectedBalanceCents }: { session: CashSession; expectedBalanceCents: number }) {
  return (
    <section className="controlecaixa__summary" aria-label="Resumo do caixa aberto">
      <div>
        <h2>Saldo esperado</h2>
        <strong>{formatCents(expectedBalanceCents)}</strong>
      </div>
      <dl>
        <div>
          <dt>Saldo de abertura</dt>
          <dd>{formatCents(session.openingBalanceCents)}</dd>
        </div>
        <div>
          <dt>Aberto em</dt>
          <dd><time dateTime={session.openedAt}>{formatInStoreTimezone(session.openedAt, activeStoreTimezone(), { dateStyle: "short", timeStyle: "short" })}</time></dd>
        </div>
      </dl>
    </section>
  );
}
