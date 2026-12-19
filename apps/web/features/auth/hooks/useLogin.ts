"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { LoginResult } from "@meucardapio/shared-types";
import { useAuthGateway } from "@/core/services/AuthServices";
import { takeReturnAfterLogin } from "../returnAfterLogin";
import { loginErrorMessage, SERVER_UNAVAILABLE_MESSAGE, ticketIsDead } from "../loginErrors";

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
    let result: Awaited<ReturnType<typeof auth.login>>;
    try {
      result = await auth.login(email, password);
    } catch {
      setLoading(false);
      return setError(loginErrorMessage(null)); // sem internet ou servidor fora: não é senha errada
    }
    setLoading(false);
    if (result.ok) {
      if ("twoFactorRequired" in result.data) {
        setPending(result.data);
        setInfo(result.data.emailSent ? `Mandamos um código de 6 números para ${result.data.maskedEmail}.` : null);
        return;
      }
      return router.push(takeReturnAfterLogin());
    }
    setError(loginErrorMessage(result));
  }

  async function submitCode(code: string, kind: "code" | "recovery") {
    if (!pending) return;
    setLoading(true);
    setError(null);
    let result: Awaited<ReturnType<typeof auth.loginSecondStep>>;
    try {
      result = await auth.loginSecondStep({ kind, ticket: pending.ticket, code });
    } catch {
      setLoading(false);
      return setError(SERVER_UNAVAILABLE_MESSAGE);
    }
    setLoading(false);
    if (result.ok) return router.push(takeReturnAfterLogin());
    // tempo esgotado ou trancado: volta para a senha (o ticket não vale mais; A19: antes o trancado prendia a pessoa na etapa)
    if (ticketIsDead(result.code)) return cancel(result.error);
    setError(result.status >= 500 ? loginErrorMessage(result) : result.error);
  }

  async function requestEmail() {
    if (!pending) return;
    setError(null);
    let result: Awaited<ReturnType<typeof auth.loginEmailCode>>;
    try {
      result = await auth.loginEmailCode(pending.ticket);
    } catch {
      return setError(SERVER_UNAVAILABLE_MESSAGE);
    }
    if (result.ok) setInfo(`Mandamos um código de 6 números para ${result.data.maskedEmail}. Ele vale por 10 minutos.`);
    else if (ticketIsDead(result.code)) cancel(result.error); // A19: reenviar com o ticket morto volta para a senha
    else setError(result.status >= 500 ? loginErrorMessage(result) : result.error);
  }

  function cancel(message: string | null = null) {
    setPending(null);
    setInfo(null);
    setError(message);
  }

  return { submit, submitCode, requestEmail, cancel, pending, loading, error, info };
}
