"use client";

import { Panel } from "@/shared/design/components";
import { PRINT_CLIENT_DOWNLOAD_URL } from "../printClientDownload";

// Download do programa da impressora. O programa já sabe o endereço da Vitry: o dono só entra pelo navegador (ou cola uma chave).
// Não depende da lista de chaves: quem não é dono também consegue baixar e instalar.
export function PrintClientDownloadPanel() {
  return (
    <Panel title="Programa da impressora">
      <div className="print-settings__section">
        <p>Instale no computador com Windows que fica ligado à impressora da loja.</p>
        <a className="ds-button ds-button--primary" href={PRINT_CLIENT_DOWNLOAD_URL} download>Baixar para Windows</a>
        <ol className="print-download__steps">
          <li>Abra o arquivo baixado (Vitry-Impressao-Setup.exe) e siga a instalação.</li>
          <li>No programa, clique em &quot;Entrar com a Vitry&quot;. O navegador abre: confira o nome da loja e toque em &quot;Autorizar&quot;.</li>
          <li>Escolha a impressora na lista. Pronto: os pedidos saem sozinhos.</li>
        </ol>
        <p className="print-settings__muted">
          O dono não está nesse computador? Gere uma chave em &quot;Nova chave&quot;, nesta página, e cole no programa.
        </p>
        <p className="print-settings__muted">
          Se o Windows mostrar &quot;O Windows protegeu o computador&quot;, toque em &quot;Mais informações&quot; e depois em
          &quot;Executar assim mesmo&quot;. O aviso aparece porque o programa ainda não tem assinatura digital.
        </p>
      </div>
    </Panel>
  );
}
