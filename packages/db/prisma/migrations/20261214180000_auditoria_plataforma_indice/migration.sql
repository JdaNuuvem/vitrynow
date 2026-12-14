-- Tela /plataforma/auditoria: lista os registros mais recentes primeiro, sem filtro de pessoa ou loja.
CREATE INDEX "PlatformAuditLog_createdAt_idx" ON "PlatformAuditLog"("createdAt");
