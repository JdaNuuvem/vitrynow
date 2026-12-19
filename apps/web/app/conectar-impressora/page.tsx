import type { Metadata } from "next";
import { ConnectPrinterRoot } from "@/features/impressoras/conectar/ConnectPrinterRoot";

export const metadata: Metadata = { title: "Conectar impressora · Vitry", robots: { index: false, follow: false } };

export default function Page() {
  return <ConnectPrinterRoot />;
}
