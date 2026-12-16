"use client";

import { StateMessage } from "@/shared/design/components";
import { useConnection } from "../hooks/useConnection";

/** P14: faixa "sem conexão" do quadro de Pedidos, do Modo cozinha e do Salão. Some sozinha quando a conexão volta. */
export function ConnectionNotice() {
  const state = useConnection();
  if (state === "online") return null;
  if (state === "device") {
    return (
      <StateMessage tone="danger" title="Sem internet neste aparelho.">
        Pedidos novos não chegam e nada é enviado até a conexão voltar. A tela se atualiza sozinha quando voltar.
      </StateMessage>
    );
  }
  return (
    <StateMessage tone="warning" title="Sem conexão com o servidor. Tentando de novo…">
      Pedidos novos podem demorar a aparecer: enquanto isso, a tela confere sozinha a cada 30 segundos.
    </StateMessage>
  );
}
