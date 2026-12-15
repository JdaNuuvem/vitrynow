import { useEffect, useState } from "react";
import { storeInitials } from "@/lib/storeInitials";
import { useBrokenImage } from "../hooks/useBrokenImage";

type Props = { name: string; logoUrl: string | null; compact?: boolean };

export function StoreWordmark({ name, logoUrl, compact = false }: Props) {
  const image = useBrokenImage(logoUrl);
  const [wideUrl, setWideUrl] = useState<string | null>(null);
  const src = image.failed ? null : logoUrl;
  const isWide = Boolean(src && wideUrl === src);
  const initial = Array.from(storeInitials(name))[0] ?? Array.from(name.trim())[0];
  const length = Array.from(name).length;
  function checkLogo(element: HTMLImageElement, src: string) {
    if (element.naturalHeight > 0) setWideUrl(element.naturalWidth >= element.naturalHeight * 1.8 ? src : null);
  }
  useEffect(() => {
    if (src && image.ref.current?.complete) checkLogo(image.ref.current, src);
  }, [src, image.ref]);

  // Uma assinatura horizontal ocupa a largura do título. O h1 e a barra compacta já anunciam o nome.
  return (
    <span className={`store-wordmark${compact ? " store-wordmark--compact" : ""}`} data-wide={isWide || undefined}>
      {src ? (
        <img ref={image.ref} src={src} alt="" decoding="async" className="store-wordmark__logo"
          onLoad={(event) => checkLogo(event.currentTarget, src)} onError={image.onError} />
      ) : (
        <span className="store-wordmark__initial" aria-hidden="true">{initial}</span>
      )}
      {!isWide && <span className="store-wordmark__lettering" aria-hidden="true"
        data-length={length > 24 ? "long" : length > 12 ? "medium" : "short"}>{name}</span>}
    </span>
  );
}
