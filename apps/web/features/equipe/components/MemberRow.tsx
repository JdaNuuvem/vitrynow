import { useState } from "react";
import { STAFF_AREA_LABELS, type StaffArea } from "@meucardapio/shared-types/constants";
import type { TeamUser } from "@/core/domain/users";
import { FetchHttpClient } from "@/core/http/FetchHttpClient";
import { Button, StatusBadge } from "@/shared/design/components";
import { AccessPicker, accessSummary, presetAccess, type Access } from "./AccessPicker";

const http = new FetchHttpClient();

/** Nome que aparece (sem nome cadastrado, a parte do e-mail antes do @) e as iniciais do avatar. */
export function memberLabel(user: Pick<TeamUser, "displayName" | "email">) {
  const name = user.displayName?.trim() || user.email.split("@")[0];
  const initials = name.split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "?";
  return { name, initials };
}

const sinceText = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString("pt-BR", { month: "short", year: "numeric" });
};

type MemberCardProps = {
  user: TeamUser;
  isSelf: boolean;
  disabled: boolean;
  onSaved: () => void;
  onRemove: () => void;
  onSaveAccess: (access: Access) => Promise<string | null>;
};

// Cartão de uma pessoa da equipe (EQUIPE-FUNCOES): avatar, nome, e-mail, função e áreas; o dono edita o nome e o acesso aqui.
export function MemberCard({ user, isSelf, disabled, onSaved, onRemove, onSaveAccess }: MemberCardProps) {
  const owner = user.role === "OWNER";
  const { name, initials } = memberLabel(user);
  const since = sinceText(user.createdAt);
  const [editing, setEditing] = useState<"name" | "access" | null>(null);
  const [nameDraft, setNameDraft] = useState(user.displayName ?? "");
  const [access, setAccess] = useState<Access>(() => ({ staffFunction: user.staffFunction ?? "GERENTE", areas: user.staffAreas ?? presetAccess("GERENTE").areas }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function saveName() {
    setBusy(true);
    setError(null);
    const result = await http.post(`/api/users/${encodeURIComponent(user.id)}/name`, { displayName: nameDraft.trim() || null });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    setEditing(null);
    onSaved();
  }

  async function saveAccess() {
    if (access.areas.length === 0) return;
    setBusy(true);
    setError(null);
    const message = await onSaveAccess(access);
    setBusy(false);
    if (message) return setError(message);
    setEditing(null);
  }

  function open(kind: "name" | "access") {
    setError(null);
    setNameDraft(user.displayName ?? "");
    setAccess({ staffFunction: user.staffFunction ?? "GERENTE", areas: user.staffAreas ?? presetAccess("GERENTE").areas });
    setEditing(kind);
  }

  return (
    <li className="equipe-member" aria-label={name}>
      <div className="equipe-member__head">
        <span className={`equipe-member__avatar${owner ? " is-owner" : ""}`} aria-hidden="true">{initials}</span>
        <div className="equipe-member__id">
          <strong className="equipe-member__name">
            {name}
            {isSelf && <span className="equipe-member__you">Você</span>}
          </strong>
          <span className="equipe-member__email">{user.email}</span>
        </div>
        <StatusBadge tone={owner ? "info" : "neutral"}>{owner ? "Dono" : accessSummary({ staffFunction: user.staffFunction, areas: user.staffAreas })}</StatusBadge>
      </div>

      <ul className="equipe-member__areas" aria-label={`O que ${name} pode usar`}>
        {owner ? (
          <li>Tudo, inclusive configurações, equipe e pagamentos</li>
        ) : (
          (user.staffAreas ?? []).map((area) => <li key={area}>{STAFF_AREA_LABELS[area as StaffArea]?.label ?? area}</li>)
        )}
      </ul>
      {since && <p className="equipe-member__since">Na equipe desde {since}</p>}

      {editing === "name" && (
        <div className="equipe-member__edit">
          <label>
            Nome que aparece no painel e no salão
            <input value={nameDraft} maxLength={40} placeholder="Ex.: Ana" autoFocus onChange={(event) => setNameDraft(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter") void saveName(); if (event.key === "Escape") setEditing(null); }} />
          </label>
          <div className="equipe-member__actions">
            <Button variant="primary" busy={busy} onClick={() => void saveName()}>Salvar nome</Button>
            <Button variant="quiet" disabled={busy} onClick={() => setEditing(null)}>Cancelar</Button>
          </div>
        </div>
      )}
      {editing === "access" && (
        <div className="equipe-member__edit">
          <AccessPicker idPrefix={`member-${user.id}`} value={access} onChange={setAccess} disabled={busy} />
          <div className="equipe-member__actions">
            <Button variant="primary" busy={busy} disabled={access.areas.length === 0} onClick={() => void saveAccess()}>Salvar acesso</Button>
            <Button variant="quiet" disabled={busy} onClick={() => setEditing(null)}>Cancelar</Button>
          </div>
        </div>
      )}
      {error && <p className="equipe__error" role="alert">{error}</p>}

      {!editing && (
        <div className="equipe-member__actions">
          <Button variant="quiet" disabled={disabled} onClick={() => open("name")} aria-label={`Editar o nome de ${user.email}`}>Editar nome</Button>
          {!owner && <Button variant="quiet" disabled={disabled} onClick={() => open("access")} aria-label={`Mudar o acesso de ${user.email}`}>Mudar acesso</Button>}
          {!owner && <Button variant="quiet" disabled={disabled} onClick={onRemove}>Remover acesso</Button>}
        </div>
      )}
    </li>
  );
}
