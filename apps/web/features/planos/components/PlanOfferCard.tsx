"use client";

import type { PlanOffer } from "@/core/domain/subscription";
import { Button, StatusBadge } from "@/shared/design/components";
import { formatCents } from "@/shared/format/money";
import { Icon } from "@/shared/icons/Icon";
import { BASELINE_FEATURES, extraFeatures, featureLabel } from "../planPresentation";

type PlanOfferCardProps = {
  plan: PlanOffer;
  /** Plano anterior da lista: com ele, o cartão diz "Tudo do <anterior>, mais:" e só lista o que muda. */
  previous?: PlanOffer;
  isCurrent: boolean;
  busy: boolean;
  onSubscribe?: (planCode: string) => void;
};

export function PlanOfferCard({ plan, previous, isCurrent, busy, onSubscribe }: PlanOfferCardProps) {
  const extras = previous ? extraFeatures(plan, previous) : [];
  const upgrade = !!previous && extras.length > 0;
  const features = upgrade ? [...new Set(extras.map(featureLabel))] : [...new Set([...BASELINE_FEATURES, ...plan.features.map(featureLabel)])];
  const maxUsers = plan.limits?.maxUsers;
  const maxPrinters = plan.limits?.maxPrinters;

  return (
    <article className={`planos-offer${isCurrent ? " is-current" : ""}${upgrade ? " is-upgrade" : ""}`}>
      <header>
        <h3>{plan.name}</h3>
        {isCurrent && <StatusBadge tone="success">Seu plano</StatusBadge>}
      </header>
      <p className="planos-offer__price">
        <strong>{formatCents(plan.priceCents)}</strong>
        <span>/mês</span>
      </p>
      {upgrade && <p className="planos-offer__includes">Tudo do {previous!.name}, mais:</p>}
      <ul>
        {features.map((feature) => (
          <li key={feature}>
            <Icon name="check" size={16} />
            {feature}
          </li>
        ))}
      </ul>
      {(maxUsers !== undefined || maxPrinters !== undefined) && <dl className="planos-offer__limits">
        {maxUsers !== undefined && <div><dt>Usuários</dt><dd>{maxUsers ?? "Sem limite"}</dd></div>}
        {maxPrinters !== undefined && <div><dt>Impressoras</dt><dd>{maxPrinters ?? "Sem limite"}</dd></div>}
      </dl>}
      {onSubscribe && <Button variant={isCurrent ? "secondary" : "primary"} disabled={busy} onClick={() => onSubscribe(plan.code)}>
        {isCurrent ? "Renovar" : "Assinar"}
      </Button>}
    </article>
  );
}
