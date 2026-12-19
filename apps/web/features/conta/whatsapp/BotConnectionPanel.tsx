"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Panel, StatusBadge } from "@/shared/design/components";
import { Icon } from "@/shared/icons/Icon";
import { api, type ApiResult } from "./botApi";
import {
  type BotStatus, type ConnectResult,
  CONNECT_WAIT_MS, QR_REFRESH_MS, STATUS_POLL_MS,
  formatWhatsappNumber, overallBadge, secondsUntil,
} from "./botModel";

// Conectar e desconectar o WhatsApp da loja ao robô. Fala com /api/store/whatsapp/bot/{connect,disconnect}.
// Só por QR Code (renovado a cada 30 s), por decisão do dono: a tela não oferece o código de pareamento que a API aceita.

const FORBIDDEN_TEXT = "Essa ação é restrita ao dono da loja.";

type Session = { qrcode: string; startedAt: number; nextRefreshAt: number };
type Confirm = "disconnect" | "reset" | null;

function actionError(result: ApiResult<unknown>, fallback: string): string {
  if (result.status === 403) return result.code === "READ_ONLY" ? "A loja está em modo de consulta. Atualize o plano para mexer na conexão." : FORBIDDEN_TEXT;
  if (result.status === 402) return "O robô de WhatsApp faz parte dos planos pagos. Assine um plano para conectar.";
  if (result.status === 429) return "Muitos pedidos seguidos. Aguarde um minuto e tente de novo.";
  return result.error ?? fallback;
}

export function BotConnectionPanel({ payload, canEdit, onStatus, reload }: {
  payload: BotStatus;
  canEdit: boolean;
  onStatus: (next: BotStatus) => void;
  reload: () => Promise<void>;
}) {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [expired, setExpired] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<"connect" | "cancel" | "disconnect" | "reset" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const refreshing = useRef(false);
  const mounted = useRef(true);

  useEffect(() => () => { mounted.current = false; }, []);

  const requestConnect = useCallback(async () => {
    return api<ConnectResult>("/api/store/whatsapp/bot/connect", { method: "POST", body: JSON.stringify({ method: "qrcode" }) });
  }, []);

  async function start() {
    if (busy) return;
    setBusy("connect");
    setError(null);
    setNotice(null);
    setConfirm(null);
    const result = await requestConnect();
    if (!mounted.current) return;
    setBusy(null);
    if (!result.ok) {
      if (result.status === 401) return router.push("/login");
      return setError(actionError(result, "Não foi possível preparar a conexão agora. Tente de novo."));
    }
    const data = result.data!;
    if (data.status === "connected") {
      setSession(null);
      return void reload();
    }
    if (!data.qrcode) return setError("Não foi possível gerar o QR Code agora. Tente de novo.");
    const at = Date.now();
    setExpired(false);
    setNow(at);
    setSession({ qrcode: data.qrcode, startedAt: at, nextRefreshAt: at + QR_REFRESH_MS });
  }

  // Enquanto espera: consulta o status a cada 3 s e para quando conectar.
  const waiting = session !== null && !expired;
  useEffect(() => {
    if (!waiting) return;
    let alive = true;
    const poll = setInterval(async () => {
      const result = await api<BotStatus>("/api/store/whatsapp/bot");
      if (!alive || !result.ok) return;
      onStatus(result.data!);
      if (result.data!.connection.state === "open") {
        setSession(null);
        setNotice("WhatsApp conectado. O robô já responde aos clientes e avisa os pedidos.");
      }
    }, STATUS_POLL_MS);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { alive = false; clearInterval(poll); clearInterval(tick); };
  }, [waiting, onStatus]);

  // Tempo esgotado e renovação do QR (o do WhatsApp vence em ~40 s).
  useEffect(() => {
    if (!session || expired) return;
    if (now - session.startedAt >= CONNECT_WAIT_MS) {
      setExpired(true);
      return;
    }
    if (now < session.nextRefreshAt || refreshing.current) return;
    refreshing.current = true;
    void requestConnect().then((result) => {
      refreshing.current = false;
      if (!mounted.current) return;
      const fresh = result.ok ? result.data!.qrcode : null;
      if (result.ok && result.data!.status === "connected") {
        setSession(null);
        void reload();
        return;
      }
      // Falhou a renovação: tenta de novo em 10 s sem tirar o QR atual da tela.
      setSession((current) => current
        ? { ...current, qrcode: fresh ?? current.qrcode, nextRefreshAt: Date.now() + (fresh ? QR_REFRESH_MS : 10_000) }
        : current);
    });
  }, [now, session, expired, requestConnect, reload]);

  async function post(body: Record<string, unknown> | undefined, kind: "cancel" | "disconnect" | "reset", fallback: string) {
    if (busy) return false;
    setBusy(kind);
    setError(null);
    setNotice(null);
    const result = await api<{ disconnected: true; reset?: true }>("/api/store/whatsapp/bot/disconnect", {
      method: "POST",
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!mounted.current) return false;
    setBusy(null);
    if (!result.ok) {
      if (result.status === 401) router.push("/login");
      else setError(actionError(result, fallback));
      return false;
    }
    setConfirm(null);
    setSession(null);
    setExpired(false);
    await reload();
    return true;
  }

  async function cancel() {
    await post(undefined, "cancel", "Não foi possível cancelar agora. Tente de novo.");
  }

  async function disconnect() {
    if (await post(undefined, "disconnect", "Não foi possível desconectar agora. Tente de novo.")) {
      setNotice("WhatsApp desconectado. O robô parou de responder até você conectar de novo.");
    }
  }

  async function resetConnection() {
    if (await post({ reset: true }, "reset", "Não foi possível reiniciar a conexão agora. Tente de novo.")) {
      setNotice("Conexão reiniciada. Agora é só conectar de novo.");
    }
  }

  const { connection } = payload;
  const badge = overallBadge(payload);
  const storeNumber = formatWhatsappNumber(connection.number);
  const connectedNumber = formatWhatsappNumber(connection.connectedNumber);

  function body() {
    if (!payload.serverConfigured) {
      return <p className="whatsappbot__lead">O robô ainda não foi ligado no servidor. Assim que estiver ativo, a conexão aparece aqui. Fale com o suporte se demorar.</p>;
    }

    if (connection.state === "open") {
      return (
        <>
          <div className="whatsappbot__device">
            <span className="whatsappbot__device-icon" aria-hidden="true"><Icon name="check" size={20} /></span>
            <div>
              <strong>{connectedNumber || storeNumber || "WhatsApp conectado"}</strong>
              {connection.profileName && <span>{connection.profileName}</span>}
            </div>
          </div>
          {connection.sameNumber === false && (
            <p className="whatsappbot__warning" role="status">
              O WhatsApp conectado não é o mesmo de <Link href="/dashboard/conta">Minha loja</Link> ({storeNumber || "não definido"}).
              Os clientes vão falar com o número conectado. Se não era isso, desconecte e conecte o celular certo.
            </p>
          )}
          {canEdit && (confirm === "disconnect" ? (
            <div className="whatsappbot__confirm" role="group" aria-label="Confirmar desconexão">
              <p>Desconectar? O robô para de responder aos clientes e de avisar os pedidos até você conectar de novo.</p>
              <div className="whatsappbot__actions">
                <Button variant="danger" busy={busy === "disconnect"} onClick={() => void disconnect()}>Sim, desconectar</Button>
                <Button variant="quiet" disabled={busy === "disconnect"} onClick={() => setConfirm(null)}>Manter conectado</Button>
              </div>
            </div>
          ) : (
            <div className="whatsappbot__actions">
              <Button variant="secondary" onClick={() => { setConfirm("disconnect"); setNotice(null); }}>Desconectar WhatsApp</Button>
            </div>
          ))}
        </>
      );
    }

    if (!canEdit) {
      return <p className="whatsappbot__lead">O WhatsApp não está conectado. Só o dono da loja conecta o robô.</p>;
    }

    if (session) {
      const left = secondsUntil(session.startedAt + CONNECT_WAIT_MS, now);
      return (
        <div className="whatsappbot__wait" aria-live="polite">
          <div className="whatsappbot__qr">
            {!expired && (
              <img className="whatsappbot__qr-img" src={`data:image/png;base64,${session.qrcode}`} alt="QR Code para conectar o WhatsApp da loja" />
            )}
            <ol className="whatsappbot__steps">
              <li>No celular da loja, abra o WhatsApp.</li>
              <li>Toque em <strong>Aparelhos conectados</strong> e depois em <strong>Conectar aparelho</strong>.</li>
              <li>Aponte a câmera para este QR Code.</li>
            </ol>
            {!expired && <p className="whatsappbot__qr-caption">O QR Code se renova sozinho. Novo em {secondsUntil(session.nextRefreshAt, now)} s.</p>}
          </div>
          {expired ? (
            <>
              <p className="whatsappbot__warning" role="status">O tempo para conectar acabou. Gere um novo QR Code para tentar de novo.</p>
              <div className="whatsappbot__actions">
                <Button variant="primary" icon="whatsapp" busy={busy === "connect"} onClick={() => void start()}>Gerar de novo</Button>
                <Button variant="quiet" busy={busy === "cancel"} onClick={() => void cancel()}>Cancelar</Button>
              </div>
            </>
          ) : (
            <div className="whatsappbot__actions">
              <span className="whatsappbot__waiting">Esperando o celular… ({Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")})</span>
              <Button variant="quiet" busy={busy === "cancel"} onClick={() => void cancel()}>Cancelar</Button>
            </div>
          )}
        </div>
      );
    }

    return (
      <>
        <p className="whatsappbot__lead">
          {connection.state === "close" ? "O WhatsApp da loja está desconectado do robô. Conecte de novo para voltar a responder os clientes." : "Conecte o WhatsApp da loja para o robô responder os clientes e avisar os pedidos."}
          {" "}Abra esta tela no computador e escaneie o QR Code com o celular da loja.
        </p>
        <div className="whatsappbot__actions">
          <Button variant="primary" icon="whatsapp" busy={busy === "connect"} onClick={() => void start()}>{busy === "connect" ? "Gerando o QR Code…" : "Escanear QR Code"}</Button>
        </div>
      </>
    );
  }

  return (
    <Panel title="Conexão do WhatsApp" className="whatsappbot__connection" actions={<StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>}>
      {body()}
      {error && <p className="whatsappbot__error" role="alert">{error}</p>}
      {notice && <p className="whatsappbot__connected" role="status">{notice}</p>}
      {canEdit && payload.serverConfigured && connection.state !== "open" && !session && (
        <details className="whatsappbot__manual">
          <summary>Problemas para conectar?</summary>
          <ul className="whatsappbot__steps">
            <li>Confira se o celular está com internet e com o WhatsApp atualizado.</li>
            <li>O WhatsApp aceita até 4 aparelhos conectados: se já tiver 4, desconecte um no celular.</li>
            <li>Se nada funcionar, comece do zero: a conexão antiga é apagada e você conecta de novo.</li>
          </ul>
          {confirm === "reset" ? (
            <div className="whatsappbot__confirm" role="group" aria-label="Confirmar começar do zero">
              <p>Apagar a conexão atual e começar do zero? As mensagens e o modo teste continuam como estão.</p>
              <div className="whatsappbot__actions">
                <Button variant="danger" busy={busy === "reset"} onClick={() => void resetConnection()}>Sim, começar do zero</Button>
                <Button variant="quiet" disabled={busy === "reset"} onClick={() => setConfirm(null)}>Voltar</Button>
              </div>
            </div>
          ) : (
            <Button variant="quiet" onClick={() => setConfirm("reset")}>Começar do zero</Button>
          )}
        </details>
      )}
    </Panel>
  );
}
