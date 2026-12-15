"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePanelServices } from "@/core/services/PanelServices";
import { Icon } from "@/shared/icons/Icon";
import { NoticesList } from "./components/NoticesList";
import { useNotices } from "./hooks/useNotices";
import "./ajuda.css";

export type HelpTab = "avisos" | "suporte" | "feedback";
type HelpView = HelpTab | "enviado";

type HelpApi = { openHelp: (tab: HelpTab) => void; closeHelp: () => void; unreadCount: number; opened: boolean };

const HelpContext = createContext<HelpApi | null>(null);

export function useHelp(): HelpApi {
  const api = useContext(HelpContext);
  if (!api) throw new Error("useHelp precisa estar dentro de <HelpProvider>");
  return api;
}

const TABS: { id: HelpTab; label: string }[] = [
  { id: "avisos", label: "Avisos" },
  { id: "suporte", label: "Suporte" },
  { id: "feedback", label: "Feedback" },
];

const SUPPORT_URL = process.env.NEXT_PUBLIC_SUPPORT_URL;

export function HelpProvider({ children }: { children: ReactNode }) {
  const { feedback } = usePanelServices();
  const { notices, unreadCount, markRead, loading, error: noticeError, reload } = useNotices();
  const [opened, setOpened] = useState(false);
  const [view, setView] = useState<HelpView>("avisos");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const panelRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const openHelp = useCallback((tab: HelpTab) => {
    triggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setView(tab);
    setOpened(true);
    panelRef.current?.focus();
  }, []);
  const closeHelp = useCallback(() => {
    setOpened(false);
    if (triggerRef.current?.isConnected) triggerRef.current.focus();
  }, []);
  useEffect(() => {
    if (!opened) return;
    panelRef.current?.focus();
    const dismissOutside = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Element) || panelRef.current?.contains(target) || target.closest(".shell-tool--help")) return;
      setOpened(false);
    };
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("focusin", dismissOutside);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("focusin", dismissOutside);
    };
  }, [opened]);
  const api = useMemo<HelpApi>(() => ({ openHelp, closeHelp, opened, unreadCount }), [openHelp, closeHelp, opened, unreadCount]);
  const activeTab = view === "enviado" ? "feedback" : view;

  async function sendFeedback() {
    setSending(true);
    setError(null);
    const result = await feedback.send(message.trim());
    setSending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setMessage("");
    setView("enviado");
  }

  return (
    <HelpContext.Provider value={api}>
      {children}
      <div className="help-widget">
        {opened && (
          <section id="shell-help" role="dialog" ref={panelRef} tabIndex={-1} className="help-widget__panel" aria-label="Ajuda, avisos e feedback"
            onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); closeHelp(); } }}>
            <header className="help-widget__header">
              <div className="help-widget__tabs" role="tablist" aria-label="Avisos e ajuda">
                {TABS.map((tab, index) => (
                  <button
                    key={tab.id}
                    id={`help-tab-${tab.id}`}
                    type="button"
                    role="tab"
                    aria-controls="help-tab-content"
                    tabIndex={activeTab === tab.id ? 0 : -1}
                    aria-selected={activeTab === tab.id}
                    className={activeTab === tab.id ? "is-selected" : undefined}
                    onClick={() => setView(tab.id)}
                    onKeyDown={(event) => {
                      if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
                      event.preventDefault();
                      const next = event.key === "Home" ? 0 : event.key === "End" ? TABS.length - 1
                        : (index + (event.key === "ArrowRight" ? 1 : -1) + TABS.length) % TABS.length;
                      setView(TABS[next].id);
                      document.getElementById(`help-tab-${TABS[next].id}`)?.focus();
                    }}
                  >
                    {tab.id === "avisos" && <Icon name="bell" size={16} />}
                    {tab.label}
                    {tab.id === "avisos" && unreadCount > 0 && <span className="help-widget__count">{unreadCount > 99 ? "99+" : unreadCount}</span>}
                  </button>
                ))}
              </div>
              <button type="button" className="help-widget__minimize" aria-label="Fechar ajuda" onClick={closeHelp}>
                <Icon name="close" size={20} />
              </button>
            </header>

            <div id="help-tab-content" role="tabpanel" aria-labelledby={`help-tab-${activeTab}`} tabIndex={0}>
            {view === "avisos" && (
              <div className="help-widget__body">
                {loading && <p role="status" className="help-widget__muted">Carregando avisos…</p>}
                {noticeError && <div className="help-widget__error" role="alert">{noticeError} <button type="button" className="ds-button ds-button--quiet" onClick={() => void reload()}>Atualizar</button></div>}
                {!loading && (!noticeError || notices.length > 0) && <NoticesList notices={notices} onRead={markRead} />}
              </div>
            )}

            {view === "suporte" && (
              <div className="help-widget__body help-widget__body--center">
                <Icon name="help" size={64} />
                {SUPPORT_URL ? (
                  <a className="help-widget__primary" href={SUPPORT_URL} target="_blank" rel="noopener noreferrer">
                    Obter suporte
                  </a>
                ) : (
                  <p className="help-widget__muted">O canal de suporte ainda não foi configurado.</p>
                )}
              </div>
            )}

            {view === "feedback" && (
              <div className="help-widget__body">
                <label htmlFor="help-suggestion" className="help-widget__question">Como podemos melhorar?</label>
                <textarea
                  id="help-suggestion"
                  value={message}
                  maxLength={2000}
                  placeholder="Descreva o problema ou uma sugestão"
                  onChange={(event) => setMessage(event.target.value)}
                />
                {error && <p className="help-widget__error" role="alert">{error}</p>}
                <button type="button" className="help-widget__primary" disabled={!message.trim() || sending} onClick={sendFeedback}>
                  {sending ? "Enviando..." : "Enviar"}
                </button>
              </div>
            )}

            {view === "enviado" && (
              <div className="help-widget__body help-widget__body--center">
                <Icon name="check" size={48} />
                <h3>Mensagem enviada</h3>
                <p className="help-widget__muted">Obrigado pelo feedback!</p>
                <button type="button" className="help-widget__primary" onClick={closeHelp}>
                  Fechar
                </button>
              </div>
            )}
            </div>
          </section>
        )}

      </div>
    </HelpContext.Provider>
  );
}
