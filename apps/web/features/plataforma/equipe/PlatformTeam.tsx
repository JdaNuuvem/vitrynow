"use client";

import type { PlatformTeamMember } from "@meucardapio/shared-types";
import Link from "next/link";
import { useState } from "react";
import { Button, DataTable, StateMessage, StatusBadge } from "@/shared/design/components";
import { usePlatform } from "../PlatformShell";
import { platformDate, PlatformHeading, PlatformState } from "../PlatformUi";
import { usePlatformResource } from "../usePlatformResource";
import { TeamActionDialog } from "./TeamActionDialog";
import { teamApi } from "./teamApi";
import { actionsFor, ROLE_LABEL, STATUS_LABEL, STATUS_TONE, statusNote } from "./teamModel";
import "./equipe.css";

// EQUIPE DA PLATAFORMA (só ADMIN): quem entra no back-office e com qual papel. Antes só o script create-platform-admin.ts fazia isso.

export function PlatformTeam() {
  const { session } = usePlatform();
  if (session.role !== "ADMIN") {
    return <>
      <PlatformHeading title="Equipe" />
      <StateMessage tone="warning" title="Só administradores da plataforma mexem na equipe." />
    </>;
  }
  return <TeamList />;
}

function TeamList() {
  const { data, error, loading, reload } = usePlatformResource(teamApi.list);
  const [dialog, setDialog] = useState<{ member: PlatformTeamMember | null } | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  function done(message: string) {
    setDialog(null);
    setFlash(message);
    reload();
  }

  return <>
    <PlatformHeading title="Equipe"
      description="Quem entra na plataforma e o que pode fazer. Toda mudança pede a sua senha e um código por e-mail e fica na auditoria. A sua própria conta só outro administrador muda."
      action={<Button variant="primary" icon="plus" onClick={() => { setFlash(null); setDialog({ member: null }); }}>Convidar pessoa</Button>} />
    {flash && <p className="platform-message platform-message--ok" role="status">{flash}</p>}
    <section className="platform-panel tm-panel">
      {loading || error || !data
        ? <PlatformState loading={loading} error={error} retry={reload} />
        : <DataTable label="Equipe da plataforma" headers={["Pessoa", "Papel", "Situação", "Última entrada", "Ações"]}>
          {data.members.map((member) => <TeamRow key={member.id} member={member} onManage={() => { setFlash(null); setDialog({ member }); }} />)}
        </DataTable>}
      <p className="tm-foot">
        Celular perdido da sua própria conta ou nenhum administrador disponível: o script <code>create-platform-admin.ts</code> no servidor
        (veja o RUNBOOK). O que a equipe fez fica em <Link href="/plataforma/auditoria">Auditoria</Link>.
      </p>
    </section>
    {dialog && <TeamActionDialog member={dialog.member} onClose={() => setDialog(null)} onDone={done} />}
  </>;
}

function TeamRow({ member, onManage }: { member: PlatformTeamMember; onManage: () => void }) {
  const note = statusNote(member);
  const canManage = actionsFor(member).length > 0;
  return <tr>
    <th scope="row" className="tm-who">{member.email}{member.you && <small>você</small>}</th>
    <td>{ROLE_LABEL[member.role]}</td>
    <td className="tm-status"><StatusBadge tone={STATUS_TONE[member.status]}>{STATUS_LABEL[member.status]}</StatusBadge>{note && <small>{note}</small>}</td>
    <td className="tm-when">{member.lastLoginAt ? platformDate(member.lastLoginAt) : <small>nunca entrou</small>}</td>
    <td>{canManage
      ? <Button variant="quiet" onClick={onManage} aria-label={`Gerenciar ${member.email}`}>Gerenciar</Button>
      : <small>peça a outro administrador</small>}</td>
  </tr>;
}
