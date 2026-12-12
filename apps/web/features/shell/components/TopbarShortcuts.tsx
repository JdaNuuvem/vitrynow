"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { PAGE_GROUPS, panelMenuEntries, tabGroupOf, type PanelRoute } from "@/core/navigation/panelNavigation";
import { Icon } from "@/shared/icons/Icon";
import { MAX_SHORTCUTS, readShortcuts, writeShortcuts } from "../topbarShortcuts";
import "./topbar-shortcuts.css";

/** Atalhos extras do menu de cima: lê e grava a escolha do usuário. `fixedIds` = seções que já estão sempre na barra. */
export function useTopbarShortcuts(allRoutes: readonly PanelRoute[], fixedIds: readonly string[]) {
  const [ids, setIds] = useState<string[]>([]);
  // Mesmo menu enxuto da lateral: páginas irmãs (ex.: Impressoras + Fila) viram UM atalho, com o nome do grupo.
  const routes = useMemo(() => panelMenuEntries(allRoutes), [allRoutes]);
  const allowed = useMemo(() => new Set(routes.map((route) => route.id).filter((id) => !fixedIds.includes(id))), [routes, fixedIds]);
  // Lê depois de montar (o servidor não tem localStorage) e de novo quando muda o que este usuário pode abrir.
  // Atalho antigo de uma página que agora é aba (ex.: "fila") passa a valer pelo item do grupo ("impressoras").
  useEffect(() => {
    const entryOf = (id: string) => routes.find((route) => route.members.some((member) => member.id === id))?.id ?? id;
    setIds(readShortcuts(allowed, entryOf));
  }, [allowed, routes]);

  const save = useCallback((next: string[]) => { setIds(next); writeShortcuts(next); }, []);
  const add = useCallback((id: string) => { if (!ids.includes(id) && ids.length < MAX_SHORTCUTS) save([...ids, id]); }, [ids, save]);
  const remove = useCallback((id: string) => save(ids.filter((current) => current !== id)), [ids, save]);

  const extras = ids.flatMap((id) => routes.filter((route) => route.id === id));
  const candidates = routes.filter((route) => allowed.has(route.id) && !ids.includes(route.id));
  return { extras, candidates, add, remove };
}

type Props = ReturnType<typeof useTopbarShortcuts>;

// Botão "+" no fim do menu de cima: escolhe páginas para virarem atalho (ex.: Estoque) e tira as que não quer mais.
export function ShortcutPicker({ extras, candidates, add, remove }: Props) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const full = extras.length >= MAX_SHORTCUTS;

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); trigger.current?.focus(); } };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onPointer); document.removeEventListener("keydown", onKey); };
  }, [open]);

  return (
    <div className="shell-shortcuts" ref={root}>
      <button ref={trigger} type="button" className="shell-shortcuts__add" aria-expanded={open} aria-controls={panelId}
        aria-label="Adicionar atalho no menu" title="Adicionar atalho no menu" onClick={() => setOpen((value) => !value)}>
        <Icon name="plus" size={18} />
      </button>
      {open && (
        <div className="shell-shortcuts__panel" id={panelId} role="dialog" aria-label="Atalhos do menu">
          <strong className="shell-shortcuts__title">Atalhos do menu</strong>
          <p className="shell-shortcuts__hint">Escolha as páginas que você mais usa para ficarem no menu. Até {MAX_SHORTCUTS}.</p>

          {extras.length > 0 && (
            <ul className="shell-shortcuts__list" aria-label="Seus atalhos">
              {extras.map((route) => (
                <li key={route.id}>
                  <span className="shell-shortcuts__item shell-shortcuts__item--on"><Icon name={route.icon} size={18} />{route.label}</span>
                  <button type="button" className="shell-shortcuts__remove" onClick={() => remove(route.id)} aria-label={`Tirar ${route.label} do menu`}>
                    <Icon name="close" size={16} />Tirar
                  </button>
                </li>
              ))}
            </ul>
          )}

          {full && <p className="shell-shortcuts__hint shell-shortcuts__hint--full">O menu está cheio. Tire um atalho para pôr outro.</p>}
          {PAGE_GROUPS.map((group) => {
            const items = candidates.filter((route) => route.group === group);
            if (items.length === 0) return null;
            return (
              <section key={group} className="shell-shortcuts__group" aria-label={group}>
                <span className="shell-shortcuts__group-title">{group}</span>
                <ul className="shell-shortcuts__list">
                  {items.map((route) => (
                    <li key={route.id}>
                      <button type="button" className="shell-shortcuts__item" disabled={full} onClick={() => add(route.id)} title={route.tooltip}>
                        <Icon name={route.icon} size={18} />{route.label}
                        <span className="shell-shortcuts__plus" aria-hidden="true"><Icon name="plus" size={16} /></span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
