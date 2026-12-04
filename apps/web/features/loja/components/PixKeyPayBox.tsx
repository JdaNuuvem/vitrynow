import { useMemo, useRef, useState } from "react";
import qrcode from "qrcode-generator";
import type { PixKeyPayment } from "@/core/domain/storefront";
import { formatCents } from "@/shared/format/money";

// Pix pela CHAVE da loja (loja sem Mercado Pago): o "copia e cola" já vem com o valor e o código do pedido.
// Ninguém avisa o sistema quando o dinheiro cai: a loja confere no banco e confirma. Por isso a tela não fica
// "aguardando pagamento": o pedido já foi para a loja e o acompanhamento segue normal abaixo.
export function PixKeyPayBox({ pix, totalCents, code, wide }: { pix: PixKeyPayment; totalCents: number | null; code: string; wide: boolean }) {
  const [note, setNote] = useState<string | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const qr = useMemo(() => {
    const generator = qrcode(0, "M");
    generator.addData(pix.pixQrCode);
    generator.make();
    const count = generator.getModuleCount();
    let path = "";
    for (let row = 0; row < count; row += 1) {
      for (let column = 0; column < count; column += 1) if (generator.isDark(row, column)) path += `M${column + 4},${row + 4}h1v1h-1z`;
    }
    return { size: count + 8, path };
  }, [pix.pixQrCode]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(pix.pixQrCode);
      setNote("Código copiado. Agora cole no app do seu banco, na opção Pix copia e cola.");
    } catch {
      textRef.current?.select();
      setNote("Não deu para copiar sozinho: o código ficou selecionado, copie com o dedo ou o mouse.");
    }
  }

  const image = (
    <svg className="loja__qr" width="220" height="220" viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges" role="img" aria-label={`QR Code do Pix do pedido ${code}`}>
      <rect width={qr.size} height={qr.size} fill="white" />
      <path d={qr.path} fill="black" />
    </svg>
  );

  return (
    <section className="loja__result-notice loja__pixkey" aria-labelledby="loja-pixkey-titulo">
      <h2 id="loja-pixkey-titulo" className="loja__result-text"><strong>Pague {totalCents !== null ? formatCents(totalCents) : "o pedido"} com Pix</strong></h2>
      <p className="loja__result-hint">O valor já vem preenchido. Quem recebe: {pix.receiverName}.</p>
      <button type="button" onClick={() => void copy()} className="loja__cta">Copiar código Pix</button>
      <p aria-live="polite" className="loja__result-hint">{note}</p>
      <label htmlFor="loja-pixkey-code" className="loja__label">Código Pix (copia e cola)</label>
      <textarea id="loja-pixkey-code" ref={textRef} readOnly value={pix.pixQrCode} className="loja__pix-code" rows={3} />
      {wide ? image : <details className="loja__qr-box"><summary>Mostrar QR Code</summary>{image}</details>}
      <p className="loja__result-text">Depois de pagar, a loja confere o Pix e segue com o seu pedido. Guarde o comprovante.</p>
    </section>
  );
}
