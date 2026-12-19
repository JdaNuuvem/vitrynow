"use client";

import { useMemo } from "react";
import { PanelServicesProvider } from "@/core/services/PanelServices";
import { createHttpPanelServices } from "@/core/services/createHttpPanelServices";
import { SecurityConfirmProvider } from "@/features/seguranca/SecurityConfirmProvider";
import "@/shared/styles/panel-tokens.css";
import "@/features/auth/auth.css";
import "./conectar.css";
import { ConnectPrinterPage } from "./ConnectPrinterPage";

// Página aberta pelo programa "Vitry Impressão" (botão "Entrar com a Vitry"). Fica fora do painel de propósito: é uma pergunta só.
export function ConnectPrinterRoot() {
  const services = useMemo(() => createHttpPanelServices(), []);
  return (
    <PanelServicesProvider services={services}>
      <div className="panel-root">
        <SecurityConfirmProvider>
          <main className="auth"><ConnectPrinterPage /></main>
        </SecurityConfirmProvider>
      </div>
    </PanelServicesProvider>
  );
}
