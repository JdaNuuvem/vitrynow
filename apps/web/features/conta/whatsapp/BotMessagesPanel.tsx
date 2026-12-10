"use client";

import { useEffect, useState } from "react";
import { Button, StateMessage } from "@/shared/design/components";
import { api } from "./botApi";

// Personalização das mensagens do robô: uma aba por mensagem (Saudação, Ausência, status do pedido…), cada uma com
// "Ativo", a mensagem padrão, a mensagem própria da loja e "Restaurar padrão". Só o dono vê (as rotas são do dono).

type MessageItem = {
  kind: string;
  label: string;
  hint: string;
  trigger: string;
  enabled: boolean;
  custom: boolean;
  text: string | null;
  defaultText: string;
  variables: string[];
  preview: string;
  defaultPreview: string;
};
type MessagesView = { greetingIntervalMinutes: number; variables: { key: string; label: string }[]; items: MessageItem[] };

export function BotMessagesPanel() {
  const [view, setView] = useState<MessagesView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState("GREETING");
  const [draft, setDraft] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [interval, setIntervalMinutes] = useState("90");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void api<MessagesView>("/api/store/whatsapp/bot/messages").then((result) => {
      if (result.ok && result.data) setView(result.data);
      else setLoadError(result.error ?? "Não foi possível carregar as mensagens.");
    });
  }, []);

  const item = view?.items.find((entry) => entry.kind === selected) ?? null;

  // Trocar de aba (ou recarregar) põe no editor o que está salvo daquela mensagem.
  useEffect(() => {
    if (!item || !view) return;
    setDraft(item.text ?? item.defaultText);
    setEnabled(item.enabled);
    setIntervalMinutes(String(view.greetingIntervalMinutes));
    setError(null);
    setSaved(false);
  }, [item?.kind, view]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save(text: string | null) {
    if (!item) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    // Texto igual ao padrão = usar o padrão (assim um padrão melhorado no futuro chega à loja).
    const body = { enabled, text: text === null || text.trim() === item.defaultText.trim() ? null : text };
    let result = await api<MessagesView>(`/api/store/whatsapp/bot/messages/${item.kind}`, { method: "PUT", body: JSON.stringify(body) });
    if (result.ok && item.kind === "GREETING" && Number(interval) !== view?.greetingIntervalMinutes) {
      result = await api<MessagesView>("/api/store/whatsapp/bot/greeting-interval", { method: "PUT", body: JSON.stringify({ minutes: Number(interval) }) });
    }
    setBusy(false);
    if (!result.ok || !result.data) {
      setError(result.error ?? "Não foi possível salvar.");
      return;
    }
    setView(result.data);
    setSaved(true);
  }

  function insertVariable(key: string) {
    setDraft((current) => `${current}{${key}}`);
    setSaved(false);
  }

  if (loadError) return <StateMessage tone="danger" title="Personalização indisponível">{loadError}</StateMessage>;
  if (!view || !item) return null;

  const labelOf = (key: string) => view.variables.find((variable) => variable.key === key)?.label ?? key;

  return (
    <section className="botmsg" aria-label="Personalização das mensagens do robô">
      <nav className="botmsg__side">
        <h2 className="botmsg__title">Personalização</h2>
        <p className="botmsg__lead">Personalize as mensagens do seu robô! Todas as alterações são registradas.</p>
        <ul className="botmsg__tabs" role="tablist">
          {view.items.map((entry) => (
            <li key={entry.kind}>
              <button
                type="button"
                role="tab"
                aria-selected={entry.kind === selected}
                className={`botmsg__tab${entry.kind === selected ? " is-active" : ""}${entry.enabled ? "" : " is-off"}`}
                onClick={() => setSelected(entry.kind)}
              >
                <span>{entry.label}</span>
                {!entry.enabled && <small>desligada</small>}
                {entry.kind === selected && <span aria-hidden="true">›</span>}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <div className="botmsg__editor" role="tabpanel">
        <h3 className="botmsg__name">{item.label}</h3>
        <p className="botmsg__hint">{item.hint}</p>

        <label className="whatsappbot__switch">
          <input type="checkbox" checked={enabled} onChange={(event) => { setEnabled(event.target.checked); setSaved(false); }} />
          <span>{enabled ? "Ativo" : "Desligada: o robô não envia esta mensagem"}</span>
        </label>

        {item.kind === "GREETING" && (
          <label className="botmsg__interval">
            <span>Intervalo (minutos)</span>
            <input type="number" min={1} max={10080} value={interval} onChange={(event) => { setIntervalMinutes(event.target.value); setSaved(false); }} />
            <small>A saudação volta a ser enviada quando o cliente fica esse tempo sem escrever.</small>
          </label>
        )}

        <div className="botmsg__chat">
          <p className="botmsg__chat-label">Quando:</p>
          <p className="botmsg__bubble botmsg__bubble--in">{item.trigger}</p>
          <p className="botmsg__chat-label">Mensagem padrão:</p>
          <p className="botmsg__bubble">{item.defaultPreview}</p>
        </div>

        <label className="botmsg__custom">
          <span>Mensagem personalizada</span>
          <textarea rows={7} maxLength={1000} value={draft} onChange={(event) => { setDraft(event.target.value); setSaved(false); }} />
        </label>
        <div className="botmsg__vars">
          <span>Variáveis:</span>
          {item.variables.map((key) => (
            <button key={key} type="button" className="botmsg__var" title={labelOf(key)} onClick={() => insertVariable(key)}>
              {`{${key}}`}
            </button>
          ))}
        </div>

        {item.custom && (
          <div className="botmsg__chat">
            <p className="botmsg__chat-label">Como o cliente recebe hoje (exemplo):</p>
            <p className="botmsg__bubble">{item.preview}</p>
          </div>
        )}

        {error && <p className="whatsappbot__error">{error}</p>}
        {saved && <p className="whatsappbot__connected">Salvo.</p>}
        <div className="botmsg__actions">
          <Button type="button" variant="primary" busy={busy} onClick={() => void save(draft)}>Salvar</Button>
          <Button type="button" variant="quiet" disabled={busy} onClick={() => { setDraft(item.defaultText); void save(null); }}>Restaurar padrão</Button>
        </div>
      </div>
    </section>
  );
}
