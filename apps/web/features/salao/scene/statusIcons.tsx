import type { TableKitchenStage, TableStatus } from "@meucardapio/shared-types";

// SALÃO 3D — ícones da etiqueta da mesa: o status não depende só da cor (daltonismo, tela ao sol, impressão).
// Traço único de 24×24, herdando a cor do texto. O texto do status continua ao lado (leitor de tela lê o texto).

const PATHS: Record<TableStatus, string> = {
  FREE: "M20 6 9 17l-5-5", // visto
  OCCUPIED: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75", // pessoas
  WAITING: "M12 6v6l4 2M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20", // relógio: pedido aguardando aceite
  CALL_WAITER: "M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0", // sino
  ASK_BILL: "M4 2v20l3-2 3 2 3-2 3 2 3-2 1 .67V2l-3 2-3-2-3 2-3-2-3 2zM8 8h8M8 12h8M8 16h5", // conta
  RESERVED: "M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM8 3v4M16 3v4M3 10h18", // agenda
  INACTIVE: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M4.93 4.93l14.14 14.14", // fora de uso
};

const KITCHEN_PATHS: Record<TableKitchenStage, string> = {
  CONFIRMADO: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h5", // comanda na cozinha
  EM_PREPARO: "M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5", // fogo
  PRONTO: "M3 18h18M5 18a7 7 0 0 1 14 0M12 8V6M10 6h4", // cloche: prato pronto para servir
};

const Glyph = ({ d, className }: { d: string; className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d={d} />
  </svg>
);

export const StatusIcon = ({ status, className }: { status: TableStatus; className?: string }) => <Glyph d={PATHS[status]} className={className} />;
export const KitchenIcon = ({ stage, className }: { stage: TableKitchenStage; className?: string }) => <Glyph d={KITCHEN_PATHS[stage]} className={className} />;
