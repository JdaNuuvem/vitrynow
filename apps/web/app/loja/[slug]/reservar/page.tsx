import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { absoluteImageUrl, getMenuOnServer } from "@/lib/serverMenu";
import { ReservaForm } from "@/features/loja/reserva/ReservaForm";
import { lojaThemeStyle } from "@/features/loja/theme";
import { lojaTitleFont } from "@/features/loja/fonts";
import "@/app/loja/[slug]/links/links.css";
import "@/features/loja/loja.css";
import "@/features/loja/reserva/reserva.css";

// SALÃO 3D: o cliente PEDE reserva pelo link da loja (botão "Reservar mesa" do linktree). O restaurante confirma no Salão.
type PageProps = { params: { slug: string } };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const result = await getMenuOnServer(params.slug);
  const name = result.status === "ok" ? result.menu.store.name : "Reserva";
  return { title: `${name} | Reservar mesa`, robots: { index: false, follow: false } };
}

export default async function ReservarPage({ params }: PageProps) {
  const result = await getMenuOnServer(params.slug);
  if (result.status === "not-found") notFound();
  if (result.status === "suspended") {
    return <main className="loja__message"><h1>Loja indisponível no momento</h1><p>Tente novamente mais tarde.</p></main>;
  }
  if (result.status !== "ok") {
    return <main className="loja__message"><h1>Carregando…</h1></main>;
  }
  const { store } = result.menu;
  return (
    <div className={"loja linktree " + lojaTitleFont.variable} style={lojaThemeStyle(store.primaryColor)}>
      <div className="linktree__main">
        <main className="linktree__container reserva">
          {/* eslint-disable-next-line @next/next/no-img-element -- mesmo logo do linktree (URL pública da loja) */}
          {store.logoUrl && <img src={absoluteImageUrl(store.logoUrl)!} alt={store.name} className="linktree__avatar" width={99} height={99} />}
          <h1 className="linktree__name">{store.name}</h1>
          <p className="linktree__bio">Reservar mesa</p>
          <ReservaForm slug={store.slug} timeZone={store.timezone ?? null} accepting={store.reservations === true} whatsapp={store.whatsapp ?? null} />
          <a href={`/loja/${encodeURIComponent(store.slug)}/links`} className="linktree__menu-link">← Voltar</a>
        </main>
      </div>
    </div>
  );
}
