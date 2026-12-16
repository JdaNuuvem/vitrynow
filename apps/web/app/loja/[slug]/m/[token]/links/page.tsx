import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getMenuOnServer } from "@/lib/serverMenu";
import { LinktreeView, type LinktreeAction } from "@/features/loja/links/LinktreeView";
import { TableBadge } from "@/features/loja/links/TableBadge";
import { storeReservationPath, tableMenuPath } from "@/features/loja/publicPaths";

// Linktree da MESA: o endereço gravado no NFC da mesa. Os botões da casa levam o token da mesa,
// então o pedido feito pelo cardápio ou pelos vídeos já sai para esta mesa.
export const metadata: Metadata = { title: "Mesa", robots: { index: false, follow: false }, referrer: "no-referrer" };

type PageProps = { params: { slug: string; token: string } };

export default async function MesaLinksPage({ params }: PageProps) {
  const result = await getMenuOnServer(params.slug);
  if (result.status === "not-found") notFound();
  if (result.status === "suspended") {
    return <main className="loja__message"><h1>Loja indisponível no momento</h1><p>Tente novamente mais tarde.</p></main>;
  }
  if (result.status !== "ok") {
    return <main className="loja__message"><h1>Carregando…</h1></main>;
  }

  const { store } = result.menu;
  const menuHref = tableMenuPath(store.slug, params.token);
  const actions: LinktreeAction[] = [{ label: "Fazer pedido", href: menuHref, icon: "menu" }];
  if (store.hasReels) actions.push({ label: "Ver pratos em vídeo", href: `${menuHref}?reels=1`, icon: "play" });
  if (store.reservations) actions.push({ label: "Reservar mesa", href: storeReservationPath(store.slug), icon: "clock" });
  return <LinktreeView store={store} actions={actions} menuHref={menuHref} badge={<TableBadge slug={store.slug} token={params.token} />} />;
}
