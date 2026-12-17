import type { FloorLevel, ReservationStatus, TableKitchen, TableStatus } from "@meucardapio/shared-types";

// SALÃO 3D: o que a tela recebe de GET /api/tables e GET /api/floor (a API calcula o status).
export type TableShape = "SQUARE" | "ROUND" | "RECT";
export type FloorElementKind = "WALL" | "COUNTER" | "PLANT" | "DOOR" | "STAIRS";

/** `floor`: andar (1 = térreo). API antiga não manda: vale 1. */
export type TableLayout = { posX: number; posZ: number; rotation: number; shape: TableShape; seats: number; area: string | null; floor?: FloorLevel };

export type SalaoTable = {
  id: string;
  label: string;
  active: boolean;
  status: TableStatus;
  layout: TableLayout;
  pendingOrders: number;
  accountOrders: number;
  /** P15: mesa já recebida com prato ainda a caminho ("Paga, aguardando pratos"). API antiga não manda. */
  paidAwaitingOrders?: number;
  /** SALÃO 3D: pedidos da conta em cada etapa da cozinha (na cozinha, em preparo, pronto sem entregar). API antiga não manda. */
  kitchen?: TableKitchen;
  accountCents: number;
  openedAt: string | null;
  callWaiterAt: string | null;
  askBillAt: string | null;
  guests: number | null;
  /** JUNTAR MESAS: id da mesa principal do grupo (null = sozinha ou é a principal). */
  joinedToId: string | null;
  waiter: { id: string; name: string } | null;
  /** Reserva mais próxima da mesa. `holdsTable`: ela prende a mesa agora (mesa "Reservada" até o gerente marcar Chegou/Não veio). */
  nextReservation: { id: string; customerName: string; partySize: number; startsAt: string; holdsTable: boolean } | null;
};

export type Reservation = {
  id: string; tableId: string | null; tableLabel: string | null; customerName: string; customerPhone: string | null;
  partySize: number; startsAt: string; durationMin: number; status: ReservationStatus; notes: string | null;
};

export type TeamMember = { id: string; email: string; role: string };

export type FloorElement = { id?: string; kind: FloorElementKind; posX: number; posZ: number; width: number; depth: number; rotation: number; area?: string | null; floor?: FloorLevel };

/** Andar de uma mesa ou elemento (sem andar = térreo). */
export const levelOf = (x: { floor?: FloorLevel } | { layout: { floor?: FloorLevel } }): FloorLevel => (("layout" in x ? x.layout.floor : x.floor) ?? 1);

export type TableAccount = {
  /** Mesas juntas: a principal com o nome do grupo ("01 + 02"); `tables` lista cada mesa do grupo. */
  table: { id: string; label: string };
  tables?: { id: string; label: string }[];
  orders: { id: string; code: string; status: string; totalCents: number; createdAt: string; customerName: string | null; items: { productName: string; quantity: number; unitPriceCents: number }[] }[];
  pendingOrders: number;
  totalCents: number;
};

/** Seleção na cena: uma mesa ou um elemento (índice na lista, só no modo edição). */
export type Selection = { kind: "table"; id: string } | { kind: "element"; index: number } | null;
