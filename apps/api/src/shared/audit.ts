import { logAudit, logAuditStrict } from "../lib/audit";

export type AuditEntry = Parameters<typeof logAudit>[0];

// Porta de auditoria: os serviços registram "quem fez o quê" sem saber onde isso é gravado.
export interface AuditLogger {
  // Mudança de estado: a falha de log vai para o log da API e nunca derruba a ação de negócio (a promessa não rejeita; `await` é opcional).
  log(entry: AuditEntry): Promise<void> | void;
  // Estrita: espera a gravação e propaga o erro. Divulgação de dado pessoal só acontece depois que isto resolve.
  logStrict(entry: AuditEntry): Promise<void>;
}

export const prismaAuditLogger: AuditLogger = { log: logAudit, logStrict: logAuditStrict };

// Quem está executando a ação (vem do JWT do painel).
export type Actor = { storeId: string; userId: string };
