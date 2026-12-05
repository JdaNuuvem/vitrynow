"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AuthCard } from "./components/AuthCard";
import { TwoFactorLoginStep } from "./components/TwoFactorLoginStep";
import { useLogin } from "./hooks/useLogin";

export function LoginPage() {
  const { submit, submitCode, requestEmail, cancel, pending, loading, error, info } = useLogin();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    submit(email, password);
  }

  if (pending) {
    return (
      <AuthCard title="Confirme que é você">
        <TwoFactorLoginStep pending={pending} loading={loading} error={error} info={info} onCode={(code, kind) => void submitCode(code, kind)}
          onEmail={() => void requestEmail()} onBack={() => { setPassword(""); cancel(); }} />
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Entrar no painel">
      <form onSubmit={handleSubmit} className="auth__form">
        <label className="auth__field">
          E-mail
          <input className="auth__input" type="email" maxLength={200} autoComplete="username" required placeholder="E-mail" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="auth__field">
          Senha
          <input
            className="auth__input"
            type="password"
            maxLength={200}
            autoComplete="current-password"
            required
            placeholder="Senha"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error && <p className="auth__error" role="alert">{error}</p>}
        <button className="auth__button" type="submit" disabled={loading}>
          {loading ? "Entrando..." : "Entrar"}
        </button>
      </form>
      <Link href="/esqueci-senha" className="auth__link">
        Esqueci minha senha
      </Link>
      <Link href="/cadastro" className="auth__link">Criar minha loja</Link>
    </AuthCard>
  );
}
