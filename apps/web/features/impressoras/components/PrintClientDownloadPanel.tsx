"use client";

import { useState } from "react";
import { API_URL } from "@/lib/api";
import { Button, Panel } from "@/shared/design/components";
import { PRINT_CLIENT_DOWNLOAD_URL } from "../printClientDownload";

// Download do programa da impressora + o endereço do servidor que ele pede na primeira vez (com botão de copiar).
// Não depende da lista de chaves: quem não é dono também consegue baixar e instalar.
export function PrintClientDownloadPanel() {
  const [copyStatus, setCopyStatus] = useState("");

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(API_URL);
      setCopyStatus("Endereço copiado.");
    } catch {
      setCopyStatus("Selecione e copie o endereço manualmente.");
    }
  }

  return (
    <Panel title="Programa da impressora">
      <div className="print-settings__section">
        <p>Instale no computador com Windows que fica ligado à impressora da loja.</p>
        <a className="ds-button ds-button--primary" href={PRINT_CLIENT_DOWNLOAD_URL} rel="noopener">Baixar para Windows</a>
        <ol className="print-download__steps">
          <li>Abra o arquivo baixado (Vitry-Impressao-Setup.exe) e siga a instalação.</li>
          <li>
            Abra o programa &quot;Vitry Impressão&quot;. No campo &quot;Endereço do servidor&quot;, cole este endereço:
            <div className="impressoras-card__token">
              <code>{API_URL}</code>
              <div className="print-settings__actions">
                <Button icon="copy" onClick={() => void copyAddress()}>Copiar endereço</Button>
              </div>
              {copyStatus && <p role="status">{copyStatus}</p>}
            </div>
          </li>
          <li>Gere uma chave em &quot;Nova chave&quot;, nesta página, e cole no campo &quot;Chave de impressora&quot; do programa.</li>
        </ol>
        <p className="print-settings__muted">
          Se o Windows mostrar &quot;O Windows protegeu o computador&quot;, toque em &quot;Mais informações&quot; e depois em
          &quot;Executar assim mesmo&quot;. O aviso aparece porque o programa ainda não tem assinatura digital.
        </p>
      </div>
    </Panel>
  );
}
