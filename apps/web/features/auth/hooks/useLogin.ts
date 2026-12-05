"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { LoginResult } from "@meucardapio/shared-types";
import { useAuthGateway } from "@/core/services/AuthServices";

export type PendingTwoFactor = Extract<LoginResult, { twoFactorRequired: true }>;

export function useLogin() {
  const auth = useAuthGateway();
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  /** Senha certa e verificação em duas etapas ligada: falta o código. */
  const [pending, setPending] = useState<PendingTwoFactor | null>(null);

  async function submit(email: string, password: string) {
    setLoading(true);
    setError(null);
    const result = await auth.login(email, password);
    setLoading(false);
    if (result.ok) {
      if ("twoFactorRequired" in result.data) {
        setPending(result.data);
        setInfo(result.data.emailSent ? `Mandamos um código de 6 números para ${result.data.maskedEmail}.` : null);
        return;
      }
      return router.push("/dashboard");
    }
    setError(result.status === 429 ? "Muitas tentativas. Aguarde um minuto e tente de novo." : "E-mail ou senha inválidos.");
  }

  async function submitCode(code: string, kind: "code" | "recovery") {
    if (!pending) return;
    setLoading(true);
    setError(null);
    const result = await auth.loginSecondStep({ kind, ticket: pending.ticket, code });
    setLoading(false);
    if (result.ok) return router.push("/dashboard");
    setError(result.error);
    // tempo esgotado ou trancado: volta para a senha (o ticket não vale mais)
    if (result.code === "TWO_FACTOR_TICKET_EXPIRED") cancel(result.error);
  }

  async function requestEmail() {
    if (!pending) return;
    setError(null);
    const result = await auth.loginEmailCode(pending.ticket);
    if (result.ok) setInfo(`Mandamos um código de 6 números para ${result.data.maskedEmail}. Ele vale por 10 minutos.`);
    else setError(result.error);
  }

  function cancel(message: string | null = null) {
    setPending(null);
    setInfo(null);
    setError(message);
  }

  return { submit, submitCode, requestEmail, cancel, pending, loading, error, info };
}
