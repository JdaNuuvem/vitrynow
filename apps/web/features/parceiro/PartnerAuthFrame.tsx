"use client";

import type { ReactNode } from "react";
import { ThemeControls } from "@/shared/design/ThemeControls";
import { VitryBrand } from "@/shared/ui/VitryBrand";
import "./parceiro.css";

/** Moldura das telas sem sessão do portal do parceiro (entrar, criar senha, esqueci a senha). */
export function PartnerAuthFrame({ busy, children }: { busy?: boolean; children: ReactNode }) {
  return <main className="platform-auth">
    <div className="platform-auth__theme"><ThemeControls compact /></div>
    <section className="platform-panel platform-auth__card" aria-busy={busy || undefined}>
      <div className="partner-brand"><VitryBrand /><span>Portal do parceiro</span></div>
      {children}
    </section>
  </main>;
}
