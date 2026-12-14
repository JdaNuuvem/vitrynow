"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createHttpStorefrontServices } from "@/core/services/createHttpStorefrontServices";
import type { ReadOrderTracking } from "@/core/gateways/StorefrontGateway";
import { OrderTrackingPanel } from "./components/OrderTrackingPanel";
import "./loja.css";
import { storeMenuPath } from "@meucardapio/shared-types";

// Tela nova (lado backend): acompanhamento do pedido aberto pelo link do WhatsApp. Reusa o painel de acompanhamento
// da loja; o token de acesso vem do #fragmento do link.
export function OrderLinkPage({ slug, orderId }: { slug: string; orderId: string }) {
  const [read, setRead] = useState<ReadOrderTracking | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    const token = decodeURIComponent(window.location.hash.replace(/^#/, ""));
    if (!token) {
      setMissing(true);
      return;
    }
    const { storefront } = createHttpStorefrontServices();
    if (!storefront.getOrderTracking) return;
    setRead(() => () => storefront.getOrderTracking!(slug, orderId, token));
  }, [slug, orderId]);

  return (
    <main className="loja" style={{ maxWidth: 560, margin: "0 auto", padding: 24 }}>
      <h1>Acompanhe seu pedido</h1>
      {missing ? (
        <p>Este link está incompleto. Abra o link exatamente como chegou no WhatsApp.</p>
      ) : (
        read && <OrderTrackingPanel read={read} />
      )}
      <p>
        <Link href={storeMenuPath(slug)}>Ver o cardápio</Link>
      </p>
    </main>
  );
}
