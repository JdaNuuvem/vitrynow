import type { CashMovement } from "@/core/domain/cashier";
import { formatCents } from "@/shared/format/money";
import { Panel } from "@/shared/design/components";
import { Icon } from "@/shared/icons/Icon";
import { movementReasonLabel } from "@/features/caixa/cashReasons";
import { activeStoreTimezone, formatInStoreTimezone } from "@/shared/format/storeTime";

export function MovementsList({ movements, title = "Movimentações" }: { movements: CashMovement[]; title?: string }) {
  return (
    <Panel title={title} className="controlecaixa__ledger" actions={movements.length ? <span className="controlecaixa__count">{movements.length}</span> : undefined}>
      {movements.length === 0 ? (
        <div className="controlecaixa__empty">
          <Icon name="wallet" size={28} />
          <p><strong>Nenhuma movimentação ainda.</strong> Quando alguém colocar ou tirar dinheiro da gaveta, aparece aqui.</p>
        </div>
      ) : (
        <ul aria-label="Movimentações do caixa">
          {movements.map((movement) => {
            const incoming = movement.type === "SUPRIMENTO";
            const reason = movementReasonLabel(movement.type, movement.reason);
            return (
              <li key={movement.id} className="controlecaixa__movement" data-incoming={incoming || undefined}>
                <span className="controlecaixa__movement-icon" aria-hidden="true"><Icon name="arrowUp" size={16} /></span>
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
