import type { CashSession, CashSummary } from "@/core/domain/cashier";
import { formatCents } from "@/shared/format/money";

/**
 * Situação do caixa aberto: o número que importa (dinheiro esperado na gaveta) em destaque e, quando o servidor manda
 * o resumo, de onde ele vem. A hora de abertura fica na faixa de status, logo acima.
 * Origem do saldo (abertura + vendas em dinheiro + entradas − saídas). Nenhuma conta é feita aqui.
 */
export function SessionSummaryCard({ session, expectedBalanceCents, summary }: { session: CashSession; expectedBalanceCents: number; summary?: CashSummary }) {
  return (
    <section className="controlecaixa__summary" aria-label="Resumo do caixa aberto">
      <div className="controlecaixa__summary-main">
        <h2>Saldo esperado</h2>
        <strong>{formatCents(expectedBalanceCents)}</strong>
        <p>Dinheiro que deve estar na gaveta agora.</p>
      </div>
      <dl className="controlecaixa__breakdown">
        <div>
          <dt>Saldo de abertura</dt>
          <dd>{formatCents(session.openingBalanceCents)}</dd>
        </div>
        {summary && <>
          <div data-tone="in"><dt>Vendas em dinheiro</dt><dd>+ {formatCents(summary.cashSalesCents)}</dd></div>
          <div data-tone="in"><dt>Entradas</dt><dd>+ {formatCents(summary.entriesCents)}</dd></div>
          <div data-tone="out"><dt>Saídas</dt><dd>− {formatCents(summary.exitsCents)}</dd></div>
        </>}
      </dl>
    </section>
  );
}
