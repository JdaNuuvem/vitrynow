import type { CashMovement } from "@/core/domain/cashier";
import { formatCents } from "@/shared/format/money";
import { Panel } from "@/shared/design/components";
import { movementReasonLabel } from "@/features/caixa/cashReasons";
import { activeStoreTimezone, formatInStoreTimezone } from "@/shared/format/storeTime";

export function MovementsList({ movements }: { movements: CashMovement[] }) {
  return (
    <Panel title="Movimentações" className="controlecaixa__ledger">
      {movements.length === 0 ? <p className="controlecaixa__empty">Nenhuma movimentação registrada.</p> : (
        <ul aria-label="Movimentações do caixa">
          {movements.map((movement) => {
            const incoming = movement.type === "SUPRIMENTO";
            const reason = movementReasonLabel(movement.type, movement.reason);
            return (
              <li key={movement.id} className="controlecaixa__movement">
                <div>
                  <span className="controlecaixa__kind" data-incoming={incoming || undefined}>{incoming ? "Entrada" : "Saída"}</span>
                  <strong>{reason === movement.type ? (incoming ? "Suprimento" : "Sangria") : reason}</strong>
                  {(movement.reasonText || movement.notes) && <small>{movement.reasonText || movement.notes}</small>}
                  <small>
                    <time dateTime={movement.createdAt}>{formatInStoreTimezone(movement.createdAt, activeStoreTimezone(), { dateStyle: "short", timeStyle: "short" })}</time>
                    {movement.createdByRole && " · " + (movement.createdByRole === "OWNER" ? "Dono" : "Funcionário")}
                  </small>
                </div>
                <span className="controlecaixa__amount">{incoming ? "+" : "−"} {formatCents(movement.amountCents)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
