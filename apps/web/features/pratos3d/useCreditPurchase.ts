"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CheckoutStatus, PixCheckout } from "@/core/domain/subscription";
import { dish3dApi } from "@/core/gateways/http/dish3d";

// COMPRA DE CRÉDITOS: gera o Pix do pacote e consulta a cada 4 s até o webhook confirmar (mesmo ritmo do Pix da assinatura).
const POLL_INTERVAL_MS = 4000;

/** Estados do servidor que a janela do Pix sabe mostrar; o resto vira o mais próximo. */
export function toCheckoutStatus(status: string): CheckoutStatus {
  if (status === "PENDENTE" || status === "EM_ANALISE") return "PENDENTE";
  if (status === "APROVADO" || status === "EXPIRADO" || status === "REEMBOLSADO") return status;
  if (status === "CONTESTADO" || status === "ESTORNO_PENDENTE") return "REEMBOLSADO";
  return "REJEITADO"; // REJEITADO, CANCELADO
}

export function useCreditPurchase(onApproved: () => void) {
  const [payment, setPayment] = useState<PixCheckout | null>(null);
  const [status, setStatus] = useState<CheckoutStatus>("PENDENTE");
  const [starting, setStarting] = useState(false);
  const [failure, setFailure] = useState<{ error: string; code?: string } | null>(null);
  const running = useRef(false);
  const generation = useRef(0);

  const start = useCallback(async (credits: number) => {
    if (running.current) return false;
    running.current = true;
    const attempt = ++generation.current;
    setStarting(true);
    setFailure(null);
    setPayment(null);
    try {
      const result = await dish3dApi.buyCredits(credits);
      if (attempt !== generation.current) return false;
      if (!result.ok) {
        setFailure({ error: result.error, code: result.code });
        return false;
      }
      const p = result.data.purchase;
      setStatus(toCheckoutStatus(p.status));
      setPayment({ id: p.id, amountCents: p.amountCents, pixQrCode: p.pixQrCode, pixQrCodeBase64: p.pixQrCodeBase64, expiresAt: p.expiresAt });
      return true;
    } catch {
      if (attempt === generation.current) setFailure({ error: "Não foi possível gerar o Pix. Tente novamente." });
      return false;
    } finally {
      running.current = false;
      setStarting(false);
    }
  }, []);

  const reset = useCallback(() => {
    generation.current++;
    setPayment(null);
    setFailure(null);
  }, []);

  useEffect(() => {
    if (!payment || status !== "PENDENTE") return;
    const paymentId = payment.id;
    const attempt = generation.current;
    let active = true;
    let timer = window.setTimeout(poll, POLL_INTERVAL_MS);
    async function poll() {
      const result = await dish3dApi.purchaseStatus(paymentId).catch(() => null);
      if (!active || attempt !== generation.current) return;
      const next = result?.ok ? toCheckoutStatus(result.data.status) : "PENDENTE";
      if (next === "PENDENTE") {
        timer = window.setTimeout(poll, POLL_INTERVAL_MS);
        return;
      }
      setStatus(next);
      if (next === "APROVADO") onApproved();
    }
    return () => { active = false; window.clearTimeout(timer); };
  }, [payment, status, onApproved]);

  return { payment, status, starting, error: failure?.error ?? null, errorCode: failure?.code, start, reset };
}
