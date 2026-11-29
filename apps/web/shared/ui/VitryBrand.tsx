import "./vitry-brand.css";

export function VitryBrand({ compact = false, inverse = false }: { compact?: boolean; inverse?: boolean }) {
  if (compact) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img className="vitry-brand vitry-brand--compact" src="/vitry-mark.svg" width={36} height={36} alt="Vitry" />;
  }

  return (
    <span className={inverse ? "vitry-brand vitry-brand--inverse" : "vitry-brand"} role="img" aria-label="Vitry">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="vitry-brand__light" src="/vitry-principal.svg" width={102} height={36} alt="" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="vitry-brand__dark" src="/vitry-fundo-escuro.svg" width={102} height={36} alt="" />
    </span>
  );
}
