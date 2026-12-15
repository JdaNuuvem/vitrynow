"use client";

import { useRef, useState } from "react";
import type { TeamUser } from "@/core/domain/users";
import { useCurrentAccess } from "@/core/session/useCurrentAccess";
import { Button, PageHeading, Panel, StateMessage } from "@/shared/design/components";
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog";
import { InviteStaffCard } from "./components/InviteStaffCard";
import { MemberCard } from "./components/MemberRow";
import { DiscountLimitCard } from "./components/DiscountLimitCard";
import "./equipe.css";
import { useEquipe } from "./hooks/useEquipe";
import { HowTo } from "@/features/onboarding/HowTo";

export function EquipePage() {
  const { users, forbidden, error, loadError, reload, invite, remove, updateAccess } = useEquipe();
  const { userId } = useCurrentAccess();
  const [selected, setSelected] = useState<TeamUser | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const inFlight = useRef(false);

  async function confirmRemoval() {
    if (!selected || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFailure(null);
    try {
      const message = await remove(selected.id);
      if (message) setFailure(message);
      else setSelected(null);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  // Dono primeiro; depois a equipe na ordem de chegada.
  const ordered = users ? [...users.filter((user) => user.role === "OWNER"), ...users.filter((user) => user.role !== "OWNER")] : null;
  const staffCount = users?.filter((user) => user.role !== "OWNER").length ?? 0;

  return <main className="equipe">
    <PageHeading title="Equipe" description="Cadastre sua equipe e defina quais áreas do painel cada pessoa pode acessar." />
    <HowTo id="equipe" />
    {forbidden && <StateMessage title="Acesso do dono da loja" tone="warning">Peça ao dono para gerenciar a equipe.</StateMessage>}
    {loadError && <StateMessage title="Equipe indisponível" tone="danger" action={<Button onClick={() => void reload()}>Tentar novamente</Button>}>{loadError}</StateMessage>}
    {!users && !forbidden && !loadError && <StateMessage title="Carregando equipe" busy />}
    {ordered && !forbidden && <div className="equipe__grid">
      <Panel title={`Quem tem acesso (${ordered.length})`}>
        {staffCount === 0 && <p className="equipe__lead">Ainda não há funcionários. Cadastre ao lado e escolha a função de cada um.</p>}
        <ul className="equipe-members">
          {ordered.map((user) => <MemberCard key={user.id} user={user} isSelf={user.id === userId} disabled={busy} onSaved={() => void reload()}
            onSaveAccess={(access) => updateAccess(user.id, access)}
            onRemove={() => { setFailure(null); setSelected(user); }} />)}
        </ul>
      </Panel>
      <div className="equipe__side">
        <Panel title="Novo funcionário"><InviteStaffCard error={error} onInvite={invite} /></Panel>
        <DiscountLimitCard owner />
      </div>
    </div>}
    {selected && <ConfirmDialog open title="Remover acesso da equipe?" message={`${selected.email} perderá acesso ao painel da loja.`}
      tone="danger" confirmLabel="Remover acesso" busy={busy} error={failure} onConfirm={() => void confirmRemoval()}
      onCancel={() => { if (!inFlight.current) setSelected(null); }} />}
  </main>;
}
