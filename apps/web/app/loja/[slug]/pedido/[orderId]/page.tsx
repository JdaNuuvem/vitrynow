import type { Metadata } from "next";
import { OrderLinkPage } from "@/features/loja/OrderLinkPage";

// Link do pedido enviado pelo robô de WhatsApp ({link_pedido}): /loja/<slug>/pedido/<id>#<token>.
// O token fica no #fragmento (nunca vai ao servidor do site nem aos logs); a página lê no navegador.
export const metadata: Metadata = { title: "Acompanhe seu pedido", robots: { index: false } };

export default function Page({ params }: { params: { slug: string; orderId: string } }) {
  return <OrderLinkPage slug={params.slug} orderId={params.orderId} />;
}
