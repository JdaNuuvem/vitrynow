"use client";

import { useRef, useState } from "react";
import type { NewStaffInput } from "@/core/domain/users";
import { isPasswordRuleError, PASSWORD_HELP_STAFF } from "@/shared/auth/passwordPolicy";
import { usePasswordRule } from "@/shared/auth/usePasswordRule";
import { PasswordField } from "@/shared/ui/PasswordField";
import { Button } from "@/shared/design/components";
import { AccessPicker, presetAccess, type Access } from "./AccessPicker";

// Novo funcionário: nome, e-mail, senha e o acesso (função + áreas) de uma vez.
export function InviteStaffCard({
  error,
  onInvite,
}: {
  error: string | null;
  onInvite: (input: NewStaffInput) => Promise<boolean>;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [access, setAccess] = useState<Access>(() => presetAccess("GARCOM"));
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const serverRejectedLength = isPasswordRuleError(error);
  const rule = usePasswordRule(password, serverRejectedLength);

  async function submit() {
    if (running.current || !rule.validate() || access.areas.length === 0) return;
    running.current = true;
    setBusy(true);
    try {
      if (!(await onInvite({ email: email.trim(), password, displayName: name.trim() || null, ...access }))) return;
      setName("");
      setEmail("");
      setPassword("");
      setAccess(presetAccess("GARCOM"));
      rule.reset(); // senão o campo limpo mostra "A senha precisa ter pelo menos 10 caracteres" depois do sucesso
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return (
    <form className="equipe-card" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <fieldset disabled={busy}>
        <label>Nome<input maxLength={40} autoComplete="off" placeholder="Ex.: Ana" value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label>E-mail<input type="email" maxLength={200} required autoComplete="off" placeholder="nome@exemplo.com" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <PasswordField label="Senha do funcionário" value={password} onChange={setPassword} help={PASSWORD_HELP_STAFF} error={rule.error} onBlur={rule.onBlur} />
        <AccessPicker idPrefix="invite" value={access} onChange={setAccess} />
        {error && !serverRejectedLength && <p className="equipe__error" role="alert">{error}</p>}
      </fieldset>
      <Button type="submit" variant="primary" busy={busy} disabled={access.areas.length === 0}>Adicionar funcionário</Button>
    </form>
  );
}
