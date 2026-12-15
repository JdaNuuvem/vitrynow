"use client";

import { useState } from "react";
import { AuthCard } from "./components/AuthCard";
import { SingleFieldForm } from "./components/SingleFieldForm";
import { useForgotPassword } from "./hooks/useForgotPassword";

export function ForgotPasswordPage() {
  const { submit, loading, sent } = useForgotPassword();
  const [email, setEmail] = useState("");

  return (
    <AuthCard title="Recuperar senha" description={sent ? undefined : "Informe o e-mail que você usa para entrar na Vitry. Vamos enviar um link para criar uma nova senha."} backToLogin>
      {sent ? (
        <p className="auth__text" role="status">
          Se este e-mail estiver cadastrado, enviamos o link de recuperação. Confira a caixa de entrada e a pasta de spam.
        </p>
      ) : (
        <SingleFieldForm
          type="email"
          placeholder="voce@exemplo.com"
          value={email}
          onChange={setEmail}
          submitLabel="Enviar link de recuperação"
          loadingLabel="Enviando…"
          loading={loading}
          onSubmit={() => submit(email)}
        />
      )}
    </AuthCard>
  );
}
