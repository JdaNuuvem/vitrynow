import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { absoluteImageUrl, getMenuOnServer } from "@/lib/serverMenu";
import { LinktreeView, type LinktreeAction } from "@/features/loja/links/LinktreeView";
import { storeReservationPath } from "@/features/loja/publicPaths";

type PageProps = { params: { slug: string } };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const result = await getMenuOnServer(params.slug);
  if (result.status !== "ok") return { title: "Links", robots: { index: false } };
  const { store } = result.menu;
  const image = absoluteImageUrl(store.coverImageUrl) ?? absoluteImageUrl(store.logoUrl);
  return {
    title: `${store.name} | Links`,
    description: store.address ?? `${store.name} — links e redes sociais`,
    openGraph: { type: "profile", title: `${store.name} | Links`, ...(image ? { images: [{ url: image }] } : {}) },
    twitter: { card: image ? "summary_large_image" : "summary", title: `${store.name} | Links` },
  };
}

export default async function LinksPage({ params }: PageProps) {
  const result = await getMenuOnServer(params.slug);
  if (result.status === "not-found") notFound();
  if (result.status === "suspended") {
    return <main className="loja__message"><h1>Loja indisponível no momento</h1><p>Tente novamente mais tarde.</p></main>;
  }
  if (result.status !== "ok") {
    return <main className="loja__message"><h1>Carregando…</h1></main>;
  }

  const { store } = result.menu;
  // SALÃO 3D: "Reservar mesa" só quando o restaurante recebe pedido de reserva pelo link.
  const actions: LinktreeAction[] = store.reservations ? [{ label: "Reservar mesa", href: storeReservationPath(store.slug), icon: "clock" }] : [];
  return <LinktreeView store={store} actions={actions} />;
}
