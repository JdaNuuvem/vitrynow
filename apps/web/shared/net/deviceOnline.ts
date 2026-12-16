/**
 * P14 (auditoria de exceções): o aparelho está sem rede nenhuma (o próprio navegador sabe). Aí enviar pedido falha com certeza,
 * então as telas de envio avisam antes de tentar. Queda só do servidor não bloqueia: o envio tenta e a chave de idempotência
 * (P3) evita o pedido em dobro se a resposta se perder.
 */
export const isDeviceOffline = (): boolean => typeof navigator !== "undefined" && navigator.onLine === false;

export const OFFLINE_SEND_MESSAGE = "Sem internet neste aparelho. O pedido não foi enviado: tente de novo quando a conexão voltar.";
