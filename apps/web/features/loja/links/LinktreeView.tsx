import type { ReactNode } from "react";
import { storeMenuPath } from "@meucardapio/shared-types";
import type { Menu } from "@/core/domain/storefront";
import { absoluteImageUrl } from "@/lib/serverMenu";
import { lojaThemeStyle } from "@/features/loja/theme";
import { lojaTitleFont } from "@/features/loja/fonts";
import { Icon, type IconName } from "@/shared/icons/Icon";
import "@/app/loja/[slug]/links/links.css";

// Linktree da loja (/loja/<slug>/links) e da MESA (/loja/<slug>/m/<token>/links, aberto pelo NFC da mesa).
// Mesmo visual nos dois. Na mesa, os botões da casa (cardápio, vídeos, reserva) vêm antes das redes e levam o token da mesa:
// o pedido feito por eles já sai para a mesa certa. Redes sociais abrem em outra aba sem enviar o endereço da página.
export type LinktreeAction = { label: string; href: string; icon: IconName };

type Props = {
  store: Menu["store"];
  /** Botões da casa, no topo (ex.: "Cardápio da mesa", "Ver pratos em vídeo", "Reservar mesa"). */
  actions?: LinktreeAction[];
  /** Destino de "Ver cardápio" (topo e rodapé). Padrão: o cardápio da loja. */
  menuHref?: string;
  /** Linha abaixo do nome (na mesa: o nome da mesa). */
  badge?: ReactNode;
};

export function LinktreeView({ store, actions = [], menuHref = storeMenuPath(store.slug), badge }: Props) {
  const links: { label: string; href: string; icon: string }[] = [];
  if (store.whatsapp) links.push({ label: "WhatsApp", href: `https://wa.me/${store.whatsapp}`, icon: "whatsapp" });
  if (store.instagramUrl) links.push({ label: "Instagram", href: store.instagramUrl, icon: "instagram" });
  if (store.facebookUrl) links.push({ label: "Facebook", href: store.facebookUrl, icon: "facebook" });
  if (store.tiktokUrl) links.push({ label: "TikTok", href: store.tiktokUrl, icon: "tiktok" });
  if (store.websiteUrl) links.push({ label: "Site da loja", href: store.websiteUrl, icon: "globe" });

  return (
    <div className={"loja linktree " + lojaTitleFont.variable} style={lojaThemeStyle(store.primaryColor)}>
      <div className="linktree__topbar">
        <span className="linktree__logo-badge" aria-hidden="true">
          <svg viewBox="0 0 28 28" width="20" height="20" fill="currentColor"><path d="m15.76 6.83 4.67-4.8 2.71 2.78-4.9 4.67h6.89v3.86H18.2l4.93 4.79-2.71 2.72L13.76 11.4l-6.7 6.73-2.71-2.71 4.93-4.79H2.36V6.76h6.89l-4.9-4.67 2.71-2.78 4.67 4.8V-.65h4.05zm-4.05 12.02h4.05v9.15h-4.05z"/></svg>
        </span>
        <a href={menuHref} className="linktree__share-btn" aria-label="Ver cardápio">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
        </a>
      </div>

      <div className="linktree__main">
        <main className="linktree__container">
          {store.logoUrl && (
            <img src={absoluteImageUrl(store.logoUrl)!} alt={store.name} className="linktree__avatar" width={99} height={99} />
          )}
          <h1 className="linktree__name">{store.name}</h1>
          {badge}
          {store.address && <p className="linktree__bio">{store.address}</p>}

          <nav className="linktree__links" aria-label="Links da loja">
            {actions.map((action) => (
              <a key={action.href} href={action.href} className="linktree__btn">
                <span className="linktree__btn-icon" aria-hidden="true"><Icon name={action.icon} size={20} /></span>
                <span>{action.label}</span>
              </a>
            ))}
            {links.map((link) => (
              <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer" className="linktree__btn">
                <span className="linktree__btn-icon" aria-hidden="true">{iconFor(link.icon)}</span>
                <span>{link.label}</span>
              </a>
            ))}
            {links.length === 0 && actions.length === 0 && <p className="linktree__empty">Nenhum link cadastrado ainda.</p>}
          </nav>

          <a href={menuHref} className="linktree__menu-link">Ver cardápio →</a>
        </main>
      </div>
    </div>
  );
}

function iconFor(name: string): React.ReactNode {
  switch (name) {
    case "whatsapp": return <WhatsAppIcon />;
    case "instagram": return <InstagramIcon />;
    case "facebook": return <FacebookIcon />;
    case "tiktok": return <TikTokIcon />;
    default: return <GlobeIcon />;
  }
}

function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
    </svg>
  );
}

function InstagramIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
      <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12s.014 3.668.072 4.948c.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24s3.668-.014 4.948-.072c4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948s-.014-3.667-.072-4.947c-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 100 12.324 6.162 6.162 0 000-12.324zM12 16a4 4 0 110-8 4 4 0 010 8zm6.406-11.845a1.44 1.44 0 100 2.881 1.44 1.44 0 000-2.881z"/>
    </svg>
  );
}

function FacebookIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
      <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
    </svg>
  );
}

function TikTokIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
      <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.06 6.15-1.71.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"/>
    </svg>
  );
}

function GlobeIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <circle cx="12" cy="12" r="10"/>
      <path d="M12 2a14.5 14.5 0 000 20 14.5 14.5 0 000-20M2 12h20"/>
    </svg>
  );
}
