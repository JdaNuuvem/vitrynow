"use client";

import { useEffect, useState } from "react";
import type { StoreSettings } from "@/core/domain/store";
import { Icon } from "@/shared/icons/Icon";
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog";
import { Switch } from "@/shared/ui/Switch";
import { useMayPauseStore } from "@/core/session/staffFunction";
import { useStoreActions } from "../StoreProvider";
import "./store-share.css";
import { storeMenuPath } from "@meucardapio/shared-types";

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join("");
}

export function StoreAvatar({ store }: { store: StoreSettings }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const logo = store.logoUrl;
  return logo && logo !== failedUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img key={logo} className="shell-avatar" src={logo} alt="" onError={() => setFailedUrl(logo)} />
  ) : (
    <div className="shell-avatar shell-avatar--initials" aria-hidden="true">
      {initialsOf(store.name)}
    </div>
  );
}

export function StoreHeader({ store, collapsed }: { store: StoreSettings; collapsed: boolean }) {
  const [copied, setCopied] = useState<"ok" | "failed" | null>(null);
  const [confirmPause, setConfirmPause] = useState(false);
  const [availabilityError, setAvailabilityError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mayPause = useMayPauseStore(); // BUG-060: o garçom vê se a loja recebe pedidos, mas não liga nem desliga
  const { setAcceptingOrders } = useStoreActions();
  const [origin, setOrigin] = useState(""); // lido depois de montar: o servidor não sabe o endereço (evita diferença na hidratação)
  useEffect(() => setOrigin(window.location.origin), []);
  const menuUrl = `${origin}${storeMenuPath(store.slug)}`;
  const whatsappShare = `https://wa.me/?text=${encodeURIComponent(`Veja nosso cardápio e faça seu pedido: ${menuUrl}`)}`;

  async function applyAvailability(accepting: boolean) {
    setBusy(true);
    setAvailabilityError(null);
    const failure = await setAcceptingOrders(accepting);
    setBusy(false);
    setConfirmPause(false);
    if (failure) setAvailabilityError(failure);
  }

  // FACIL: parar de receber pedidos com um toque à toa derruba as vendas do dia. Desligar pede confirmação; religar, não.
  function toggleAvailability(accepting: boolean) {
    if (accepting) void applyAvailability(true);
    else setConfirmPause(true);
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(menuUrl);
      setCopied("ok");
      window.setTimeout(() => setCopied(null), 1500);
    } catch {
      setCopied("failed");
    }
  }

  return (
    <div className="shell-store">
      <StoreAvatar store={store} />
      {!collapsed && (
        <div className="shell-store__texts">
          <h3 className="shell-store__name">{store.name}</h3>
          <p className="shell-store__url" title="Link do seu cardápio">{menuUrl.replace(/^https?:\/\//, "")}</p>
          <div className="shell-store__share">
            <button type="button" className="shell-store__link" onClick={copyLink}>
              <Icon name={copied === "ok" ? "check" : "copy"} size={14} />
              <span aria-live="polite">{copied === "ok" ? "Link copiado" : "Copiar link"}</span>
            </button>
            <a className="shell-store__link" href={whatsappShare} target="_blank" rel="noopener noreferrer">
              <Icon name="whatsapp" size={14} />
              <span>Enviar no WhatsApp</span>
            </a>
          </div>
          {copied === "failed" && <p className="shell-store__hint" role="alert">Selecione o link acima e escolha “Copiar”.</p>}
          <div className="shell-store__availability">
            <p>{store.acceptingOrders ? "Recebendo pedidos" : "Pedidos parados"}</p>
            {mayPause && <Switch checked={store.acceptingOrders} onChange={toggleAvailability} label="Receber pedidos" />}
          </div>
          {availabilityError && <p className="shell-store__hint" role="alert">{availabilityError}</p>}
        </div>
      )}
      <ConfirmDialog
        open={confirmPause}
        title="Parar de receber pedidos?"
        message="A loja vai aparecer como fechada no cardápio. Para receber novos pedidos, ative a opção de novo."
        confirmLabel="Parar pedidos"
        cancelLabel="Continuar recebendo"
        tone="danger"
        busy={busy}
        onConfirm={() => void applyAvailability(false)}
        onCancel={() => setConfirmPause(false)}
      />
    </div>
  );
}
