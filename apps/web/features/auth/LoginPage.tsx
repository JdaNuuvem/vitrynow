"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Icon } from "@/shared/icons/Icon";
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
    <AuthCard title="Entrar no painel" description="Acesse os pedidos e o cardápio da sua loja.">
      <form onSubmit={handleSubmit} className="auth__form">
        <label className="auth__field">
          E-mail
          <span className="auth__control">
            <svg width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.75" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="2" y="4" width="20" height="16" rx="4" />
              <path d="m3 6 7.8 6.2a2 2 0 0 0 2.4 0L21 6" />
            </svg>
            <input className="auth__input" type="email" maxLength={200} autoComplete="username" required placeholder="E-mail" value={email} onChange={(e) => setEmail(e.target.value)} />
          </span>
        </label>
        <label className="auth__field">
          Senha
          <span className="auth__control">
            <Icon name="lock" size={19} />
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
          </span>
        </label>
        {error && <p className="auth__error" role="alert">{error}</p>}
        <button className="auth__button" type="submit" disabled={loading} aria-busy={loading}>
          {loading ? "Entrando..." : "Entrar"}
        </button>
      </form>
      <Link href="/esqueci-senha" className="auth__link">
        Esqueci minha senha
      </Link>
      <p className="auth__signup">
        Ainda não usa a Vitry? <Link href="/cadastro" className="auth__link">Criar minha loja</Link>
      </p>
    </AuthCard>
  );
}
