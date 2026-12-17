import type { Metadata } from "next";
import Link from "next/link";
import { StateMessage } from "@/shared/design/components";

// Endereço que não existe, em qualquer parte do site (antes: página do Next, em inglês e sem a marca).
export const metadata: Metadata = { title: "Página não encontrada | Vitry", robots: { index: false, follow: false } };

export default function NotFound() {
  return (
    <main style={{ maxWidth: 560, margin: "0 auto", padding: "15vh 16px 48px" }}>
      <StateMessage title="Página não encontrada" action={<Link className="ds-button ds-button--secondary" href="/">Ir para o início</Link>}>
        Confira se o endereço está certo. Se você recebeu este link de um restaurante, peça o link do cardápio de novo.
      </StateMessage>
    </main>
  );
}
