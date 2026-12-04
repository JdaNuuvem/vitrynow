import { useEffect, useRef, useState } from "react";
import { useBrokenImage } from "../hooks/useBrokenImage";

type Props = { name: string; logoUrl: string | null; compact?: boolean };

function letteringLines(name: string) {
  const words = name.trim().split(/\s+/u).flatMap((word) => word.match(/.{1,25}/gu) ?? []);
  const lines: string[] = [];
  for (const word of words) {
    const last = lines.length - 1;
    if (last >= 0 && Array.from(lines[last] + " " + word).length <= 25) lines[last] += " " + word;
    else lines.push(word);
  }
  return lines;
}

function StoreLettering({ name, compact }: { name: string; compact: boolean }) {
  const group = useRef<SVGGElement>(null);
  const [bounds, setBounds] = useState<{ name: string; width: number; viewBox: string } | null>(null);
  const lines = letteringLines(name);
  const estimatedWidth = Math.max(52, ...lines.map((line) => Array.from(line).length * 30));
  const measured = bounds?.name === name ? bounds : null;
  const width = measured?.width ?? estimatedWidth;
  useEffect(() => {
    const text = group.current;
    if (typeof text?.getBBox !== "function") return;
    let active = true;
    const measure = () => {
      if (!active || !text.isConnected) return;
      const box = text.getBBox();
      if (box.width <= 0 || box.height <= 0) return;
      const w = box.width + 10;
      const viewBox = [box.x - 5, box.y - 3, w, box.height + 6].join(" ");
      setBounds((old) => old?.name === name && old.viewBox === viewBox ? old : { name, width: w, viewBox });
    };
    measure();
    void document.fonts?.ready.then(measure);
    return () => { active = false; };
  }, [name]);
  return (
    <svg className="store-wordmark__lettering" aria-hidden="true" focusable="false"
      viewBox={measured?.viewBox ?? `0 0 ${width} ${lines.length * 53 + 10}`}
      style={{ width: `${width / 50}em` }} preserveAspectRatio={compact ? "xMinYMid meet" : "xMidYMid meet"}>
      <g ref={group} textAnchor="middle" fontSize="50">
        {lines.map((line, i) => <text key={i} x={estimatedWidth / 2} y={45 + i * 53}>{line}</text>)}
      </g>
    </svg>
  );
}

export function StoreWordmark({ name, logoUrl, compact = false }: Props) {
  const image = useBrokenImage(logoUrl);
  const [wideUrl, setWideUrl] = useState<string | null>(null);
  const isWide = !!logoUrl && wideUrl === logoUrl && !image.failed;
  function checkLogo(element: HTMLImageElement, src: string) {
    if (element.naturalHeight > 0 && element.naturalWidth >= element.naturalHeight * 1.8) setWideUrl(src);
  }
  useEffect(() => {
    if (logoUrl && image.ref.current?.complete) checkLogo(image.ref.current, logoUrl);
  }, [logoUrl, image.ref]);
  return (
    <span className={`store-wordmark${compact ? " store-wordmark--compact" : ""}`}>
      {!isWide && <StoreLettering name={name} compact={compact} />}
      {logoUrl && !image.failed && <img ref={image.ref} src={logoUrl} alt="" decoding="async"
        className={`store-wordmark__logo${isWide ? "" : " store-wordmark__logo--checking"}`}
        onLoad={(event) => checkLogo(event.currentTarget, logoUrl)} onError={image.onError} />}
    </span>
  );
}
