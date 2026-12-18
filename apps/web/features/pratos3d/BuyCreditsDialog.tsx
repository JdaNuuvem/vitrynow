"use client";

import Link from "next/link";
import { useState } from "react";
import type { CreditPackage } from "@/core/domain/dish3d";
import { Button, StateMessage } from "@/shared/design/components";
import { formatCents } from "@/shared/format/money";
import { Icon } from "@/shared/icons/Icon";
import { Modal } from "@/shared/ui/Modal";

// COMPRA DE CRÉDITOS (Pratos 3D): o dono escolhe um pacote e gera o Pix. O pagamento abre na mesma janela do Pix do plano
// (PixCheckoutModal); os créditos entram sozinhos quando o Mercado Pago confirma.

const n = (value: number) => value.toLocaleString("pt-BR");

/** O pacote cabe no saldo máximo? (a API confere de novo, contando os Pix ainda em aberto) */
export function packageFits(pkg: CreditPackage, room: number) {
  return pkg.credits <= room;
}

export function BuyCreditsDialog({ open, cost, balance, max, room, packages, starting, error, errorCode, onClose, onBuy }: {
  open: boolean;
  cost: number;
  balance: number;
  max: number;
  room: number;
  packages: CreditPackage[];
  starting: boolean;
  error: string | null;
  errorCode?: string;
  onClose: () => void;
  onBuy: (credits: number) => void;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const firstFit = packages.find((p) => packageFits(p, room))?.credits ?? null;
  const chosen = packages.find((p) => p.credits === (picked ?? firstFit) && packageFits(p, room)) ?? null;

  return (
    <Modal open={open} onClose={onClose} labelledBy="buy-credits-title" width={520}>
      <div className="pratos3d-buy">
        <div className="pratos3d__dialog-head">
          <div>
            <p className="pratos3d__eyebrow">Pratos 3D</p>
            <h2 id="buy-credits-title">Comprar créditos</h2>
            <span className="pratos3d__muted">Cada prato usa {n(cost)} créditos. Você tem {n(balance)}.</span>
          </div>
          <button type="button" className="pratos3d__close" aria-label="Fechar" onClick={onClose} disabled={starting}><Icon name="close" size={18} /></button>
        </div>

        <div className="pratos3d-buy__list" role="radiogroup" aria-label="Pacotes de créditos">
          {packages.map((pkg) => {
            const fits = packageFits(pkg, room);
            const dishes = cost > 0 ? Math.floor(pkg.credits / cost) : 0;
            const selected = chosen?.credits === pkg.credits;
            return (
              <button
                key={pkg.credits}
                type="button"
                role="radio"
                aria-checked={selected}
                className="pratos3d-buy__option"
                disabled={!fits || starting}
                onClick={() => setPicked(pkg.credits)}
              >
                <span className="pratos3d-buy__credits"><strong>{n(pkg.credits)}</strong> créditos</span>
                <span className="pratos3d-buy__dishes">
                  {fits ? (dishes > 0 ? `${dishes} ${dishes === 1 ? "prato" : "pratos"}` : "menos de 1 prato") : `Passa do máximo de ${n(max)}`}
                </span>
                <span className="pratos3d-buy__price">{formatCents(pkg.priceCents)}</span>
              </button>
            );
          })}
        </div>

        {room <= 0 ? (
          <StateMessage tone="warning" title="Você já está no saldo máximo">
            Uma loja pode ter até {n(max)} créditos. Use os que você já tem antes de comprar mais.
          </StateMessage>
        ) : null}
        {error ? (
          <StateMessage tone="danger" title="Não foi possível gerar o Pix" action={errorCode === "EMAIL_NOT_VERIFIED"
            ? <Link href="/dashboard/primeiros-passos" className="ds-button ds-button--secondary">Confirmar e-mail</Link>
            : undefined}>{error}</StateMessage>
        ) : null}

        <ul className="pratos3d-buy__notes">
          <li><Icon name="info" size={16} /> Pagamento por Pix. Os créditos entram assim que o pagamento for confirmado.</li>
          <li><Icon name="info" size={16} /> Se um prato não der certo, os créditos voltam sozinhos.</li>
        </ul>

        <div className="pratos3d-buy__actions">
          <Button variant="quiet" onClick={onClose} disabled={starting}>Cancelar</Button>
          <Button variant="primary" busy={starting} disabled={!chosen} onClick={() => chosen && onBuy(chosen.credits)}>
            {chosen ? `Pagar ${formatCents(chosen.priceCents)} com Pix` : "Escolha um pacote"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
