export type Unsubscribe = () => void;
export type RealtimeEvent = {
  type: string;
  tableId?: string;
  ingredientId?: string;
  kind?: string;
  // A16: campos dos avisos (wsServerMessageSchema): falha de impressão, tíquetes parados, estorno, conciliação, caixa.
  orderId?: string;
  jobId?: string;
  sessionId?: string;
  code?: string;
  count?: number;
};

export interface RealtimeGateway {
  subscribe(onEvent: (event?: RealtimeEvent) => void): Unsubscribe;
}

/**
 * Evento do PRÓPRIO painel (o servidor nunca manda): a conexão em tempo real caiu e voltou, ou segue fora. Eventos podem ter
 * se perdido nesse intervalo, então quem ouve recarrega o que mostra (C1 da auditoria de pedidos).
 */
export const RESYNC_EVENT: RealtimeEvent = { type: "realtime.resync" };
export const isResync = (event?: RealtimeEvent): boolean => event?.type === RESYNC_EVENT.type;
