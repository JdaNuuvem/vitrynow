import { useMemo } from "react";
import qrcode from "qrcode-generator";

/** QR em SVG (nítido em qualquer tamanho), com margem branca para a câmera ler. */
export function QrSvg({ value, size = 200, label }: { value: string; size?: number; label: string }) {
  const qr = useMemo(() => {
    const generator = qrcode(0, "M");
    generator.addData(value);
    generator.make();
    const count = generator.getModuleCount();
    let path = "";
    for (let row = 0; row < count; row += 1) {
      for (let column = 0; column < count; column += 1) if (generator.isDark(row, column)) path += `M${column + 4},${row + 4}h1v1h-1z`;
    }
    return { size: count + 8, path };
  }, [value]);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges" role="img" aria-label={label}>
      <rect width={qr.size} height={qr.size} fill="white" />
      <path d={qr.path} fill="black" />
    </svg>
  );
}
