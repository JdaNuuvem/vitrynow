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

/** `true` = ligado ao servidor; `false` = aparelho sem internet ou o tempo real caiu e ainda não voltou. */
export type ConnectionListener = (online: boolean) => void;

export interface RealtimeGateway {
  subscribe(onEvent: (event?: RealtimeEvent) => void): Unsubscribe;
  /**
   * P14 (auditoria de exceções): avisa na hora quem ouve e depois a cada mudança. É opcional porque os gateways falsos dos
   * testes não precisam ter; sem ele, a tela usa só o `navigator.onLine`. Não abre conexão: segue as que o `subscribe` abriu.
   */
  watchConnection?(onChange: ConnectionListener): Unsubscribe;
}

/**
 * Evento do PRÓPRIO painel (o servidor nunca manda): a conexão em tempo real caiu e voltou, ou segue fora. Eventos podem ter
 * se perdido nesse intervalo, então quem ouve recarrega o que mostra (C1 da auditoria de pedidos).
 */
export const RESYNC_EVENT: RealtimeEvent = { type: "realtime.resync" };
export const isResync = (event?: RealtimeEvent): boolean => event?.type === RESYNC_EVENT.type;
