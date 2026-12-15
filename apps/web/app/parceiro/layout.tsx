import type { Metadata } from "next";
import "@/features/plataforma/platform.css";

// Portal do parceiro: fora de busca e sem mandar o endereço a outros sites (o link de senha leva o token no fragmento).
export const metadata: Metadata = {
  title: "Portal do parceiro · Vitry",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function PartnerLayout({ children }: { children: React.ReactNode }) {
  return children;
}
