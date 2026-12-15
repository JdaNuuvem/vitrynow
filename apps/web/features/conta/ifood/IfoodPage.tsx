"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useCurrentRole } from "@/core/session/useCurrentRole";
import { operationRequest } from "@/features/operacao/storeOperations";
import { Button, Field, PageHeading, Panel, StateMessage, StatusBadge } from "@/shared/design/components";
import { Icon } from "@/shared/icons/Icon";
import { formatInStoreTimezone } from "@/shared/format/storeTime";
import "./ifood.css";

// iFood (tela NOVA do lado backend): liga a loja ao iFood. Os pedidos de lá entram no Kanban como os outros; aceitar,
// preparar, pronto, despachar e cancelar no painel avisam o iFood sozinhos. Fala com /api/store/ifood.

type IfoodLink = { merchantId: string; name: string | null; active: boolean; lastPollAt: string | null; lastError: string | null; linkedAt: string };
type IfoodStatus = { available: boolean; link: IfoodLink | null; failedActions: number };

// A loja fica ONLINE no iFood enquanto consultamos os eventos (a cada 30 s). Mais de 2 min sem consulta = algo parou.
const STALE_MS = 2 * 60_000;

function badgeOf(status: IfoodStatus): { tone: "neutral" | "success" | "warning" | "danger" | "info"; label: string } {
  if (!status.available) return { tone: "neutral", label: "Indisponível" };
  if (!status.link) return { tone: "info", label: "Não conectado" };
  if (!status.link.active) return { tone: "warning", label: "Pausado" };
  if (status.link.lastError) return { tone: "danger", label: "Com erro" };
  if (!status.link.lastPollAt || Date.now() - new Date(status.link.lastPollAt).getTime() > STALE_MS) return { tone: "warning", label: "Conectando" };
  return { tone: "success", label: "Recebendo pedidos" };
}

export function IfoodPage() {
  const canEdit = useCurrentRole() === "OWNER";
  const [status, setStatus] = useState<IfoodStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [merchantId, setMerchantId] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    setLoadError(null);
    const result = await operationRequest<IfoodStatus>("/api/store/ifood");
    if (!result.ok) return setLoadError(result.error ?? "Não foi possível carregar a integração com o iFood.");
    setStatus(result.data);
  }, []);

  useEffect(() => {
    void reload();
    const timer = window.setInterval(() => void reload(), 30_000);
    return () => window.clearInterval(timer);
  }, [reload]);

  async function connect() {
    if (busy) return;
    setBusy(true);
    setFormError(null);
    const result = await operationRequest<{ link: IfoodLink }>("/api/store/ifood", "PUT", { merchantId: merchantId.trim() });
    setBusy(false);
    if (!result.ok) return setFormError(result.error ?? "Não foi possível conectar.");
    setMerchantId("");
    void reload();
  }

  async function setActive(active: boolean) {
    if (busy) return;
    setBusy(true);
    const result = await operationRequest<{ active: boolean }>("/api/store/ifood", "PATCH", { active });
    setBusy(false);
    if (!result.ok) return setFormError(result.error ?? "Não foi possível mudar agora.");
    void reload();
  }

  async function disconnect() {
    if (busy || !window.confirm("Desligar a loja do iFood? Ela fica offline lá e para de receber pedidos de lá.")) return;
    setBusy(true);
    const result = await operationRequest<null>("/api/store/ifood", "DELETE");
    setBusy(false);
    if (!result.ok && result.status !== 404) return setFormError(result.error ?? "Não foi possível desligar agora.");
    void reload();
  }

  const heading = (
    <PageHeading
      title="iFood"
      description="Acompanhe os pedidos do iFood e os da sua loja no mesmo painel da Vitry."
      actions={
        <Link className="ds-button ds-button--secondary" href="/dashboard/conta" aria-label="Voltar a Minha loja">
          <Icon name="chevronLeft" aria-hidden="true" />
          Voltar a Minha loja
        </Link>
      }
    />
  );

  if (!status && loadError) {
    return (
      <main className="ifood">
        {heading}
        <StateMessage tone="danger" title="Não foi possível carregar" action={<Button onClick={() => void reload()}>Tentar novamente</Button>}>
          {loadError}
        </StateMessage>
      </main>
    );
  }
  if (!status) {
    return (
      <main className="ifood">
        {heading}
        <StateMessage title="Carregando a integração com o iFood" busy />
      </main>
    );
  }

  const badge = badgeOf(status);
  const link = status.link;

  return (
    <main className="ifood">
      {heading}
      <Panel title="Situação">
        <div className="ifood__status-top">
          <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
          <Button variant="quiet" onClick={() => void reload()}>Atualizar</Button>
        </div>
        {link && (
          <ul className="ifood__checks">
            <li><span>Loja no iFood</span><strong>{link.name ?? link.merchantId}</strong></li>
            <li><span>ID da loja no iFood</span><strong>{link.merchantId}</strong></li>
            <li><span>Última consulta ao iFood</span><strong>{link.lastPollAt ? formatInStoreTimezone(link.lastPollAt, undefined) : "ainda não"}</strong></li>
            {link.lastError && <li><span>Último erro</span><strong>{link.lastError}</strong></li>}
            {status.failedActions > 0 && <li><span>Avisos que o iFood recusou</span><strong>{status.failedActions}</strong></li>}
          </ul>
        )}
      </Panel>

      {!status.available ? (
        <StateMessage tone="info" title="Integração ainda não liberada">
          A integração com o iFood ainda está sendo ativada na plataforma. Assim que estiver pronta, você poderá conectar a sua loja aqui.
        </StateMessage>
      ) : !link ? (
        <Panel title="Conectar a loja">
          <ol className="ifood__steps">
            <li>Entre no Portal do Parceiro do iFood com a conta da sua loja.</li>
            <li>Em Aplicativos, autorize o aplicativo da Vitry.</li>
            <li>Copie o ID da loja (aparece no Portal do Parceiro, em Perfil da loja) e cole abaixo.</li>
          </ol>
          {canEdit ? (
            <>
              <Field id="ifood-merchant" label="ID da loja no iFood" hint="Formato 00000000-0000-0000-0000-000000000000." error={formError ?? undefined}>
                <input id="ifood-merchant" value={merchantId} onChange={(e) => setMerchantId(e.target.value)} autoComplete="off" spellCheck={false} />
              </Field>
              <div className="ifood__actions">
                <Button onClick={() => void connect()} disabled={busy || merchantId.trim().length < 36}>{busy ? "Conectando…" : "Conectar"}</Button>
              </div>
            </>
          ) : (
            <p>Só o dono da loja pode conectar o iFood.</p>
          )}
        </Panel>
      ) : (
        <Panel title="Como funciona">
          <p>Os pedidos do iFood aparecem em Pedidos com o selo iFood. Aceite em até 8 minutos: depois disso o iFood cancela o pedido.</p>
          <p>Aceitar, iniciar o preparo, marcar como pronto e despachar no painel avisam o iFood automaticamente. Para cancelar, use o cancelamento do pedido: o iFood confirma e o pedido muda sozinho.</p>
          {canEdit && (
            <div className="ifood__actions">
              {link.active
                ? <Button variant="secondary" onClick={() => void setActive(false)} disabled={busy}>Pausar pedidos do iFood</Button>
                : <Button onClick={() => void setActive(true)} disabled={busy}>Retomar pedidos do iFood</Button>}
              <Button variant="quiet" onClick={() => void disconnect()} disabled={busy}>Desligar do iFood</Button>
            </div>
          )}
          {formError && <p className="ifood__error" role="alert">{formError}</p>}
        </Panel>
      )}
    </main>
  );
}
