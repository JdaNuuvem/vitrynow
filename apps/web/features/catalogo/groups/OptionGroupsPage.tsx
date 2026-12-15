"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { GroupChange, OptionGroup, OptionGroupInput } from "@/core/domain/optionGroups";
import { usePanelServices } from "@/core/services/PanelServices";
import { useCurrentRole } from "@/core/session/useCurrentRole";
import { Button, PageHeading, StateMessage, StatusBadge } from "@/shared/design/components";
import { formatCents } from "@/shared/format/money";
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog";
import { customerRule } from "./groupRules";
import { GroupProductsDialog } from "./GroupProductsDialog";
import { linkOf, OptionGroupForm } from "./OptionGroupForm";
import "../catalogo.css";
import "./opcoes.css";
import { SetupHints } from "@/features/onboarding/SetupHints";
import { HowTo } from "@/features/onboarding/HowTo";

// OPÇÕES DE PRODUTOS — biblioteca de grupos (tamanho, ponto da carne, adicionais...). Cada cartão mostra o grupo como o
// cliente entende, as opções (com liga/desliga rápido) e em quantos produtos ele aparece, com atalho para escolher os
// produtos aqui mesmo. Duplicar abre o formulário com os dados do grupo, criando um NOVO.

type Filter = "ALL" | "SUM" | "BASE";
type Editing = { group?: OptionGroup; duplicate?: boolean } | null;

/** O grupo como payload de edição, sem perder nada (inclusive o vínculo de opções com Adicionais). */
function toInput(group: OptionGroup, options = group.options): OptionGroupInput {
  return {
    name: group.name, helpText: group.helpText ?? null, minSelect: group.minSelect, maxSelect: group.maxSelect,
    maxPerOption: group.maxPerOption, priceMode: group.priceMode,
    options: options.map((option) => ({ id: option.id, ...linkOf(option), name: option.name, priceCents: option.priceCents, active: option.active })),
  };
}

export function OptionGroupsPage() {
  const { catalog } = usePanelServices();
  const role = useCurrentRole();
  const [groups, setGroups] = useState<OptionGroup[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("ALL");
  const [editing, setEditing] = useState<Editing>(null);
  const [linking, setLinking] = useState<OptionGroup | null>(null);
  const [deleting, setDeleting] = useState<OptionGroup | null>(null);
  const [working, setWorking] = useState(false);
  const [toggling, setToggling] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ title: string; warnings: string[]; error?: boolean } | null>(null);
  const version = useRef(0);
  const mutation = useRef(false);

  const reload = useCallback(async () => {
    const current = ++version.current;
    setError(null);
    try {
      const result = await catalog.listOptionGroups();
      if (current !== version.current) return;
      if (!result.ok) setError(result.error);
      else setGroups(result.data.groups.filter((group) => group.source !== "LEGACY_ADDITIONALS"));
    } catch {
      if (current === version.current) setError("Não foi possível carregar os grupos. Confira a conexão.");
    }
  }, [catalog]);

  useEffect(() => {
    void reload();
    return () => { version.current += 1; };
  }, [reload]);

  function onSaved(result: GroupChange) {
    const created = !editing?.group || !!editing.duplicate;
    setEditing(null);
    setNotice({ title: created ? `Grupo “${result.group.name}” criado. Agora escolha em quais produtos ele aparece.` : "Grupo salvo.", warnings: result.warnings.map((warning) => warning.message) });
    void reload().then(() => { if (created) setLinking(result.group); });
  }

  /** Liga/desliga uma opção sem abrir o formulário (salva o grupo inteiro, como o formulário faz). */
  async function toggleOption(group: OptionGroup, optionId: string) {
    if (mutation.current) return;
    mutation.current = true;
    setToggling(optionId);
    try {
      const options = group.options.map((option) => option.id === optionId ? { ...option, active: !option.active } : option);
      const result = await catalog.saveOptionGroup(toInput(group, options), group.id);
      if (!result.ok) setNotice({ title: result.error, warnings: [], error: true });
      else {
        setGroups((current) => current?.map((item) => item.id === group.id ? { ...item, options } : item) ?? current);
        if (result.data.warnings.length) setNotice({ title: "Opção atualizada.", warnings: result.data.warnings.map((warning) => warning.message) });
      }
    } catch {
      setNotice({ title: "Não foi possível atualizar a opção. Confira a conexão.", warnings: [], error: true });
    } finally {
      mutation.current = false;
      setToggling(null);
    }
  }

  async function remove() {
    if (!deleting || mutation.current || role !== "OWNER") return;
    mutation.current = true;
    setWorking(true);
    setDeleteError(null);
    try {
      const result = await catalog.deleteOptionGroup(deleting.id);
      if (!result.ok) return setDeleteError(result.error);
      setDeleting(null);
      setNotice({ title: "Grupo excluído.", warnings: [] });
      await reload();
    } catch {
      setDeleteError("Não foi possível excluir o grupo. Confira a conexão e tente novamente.");
    } finally {
      mutation.current = false;
      setWorking(false);
    }
  }

  const term = query.trim().toLocaleLowerCase("pt-BR");
  const visible = groups?.filter((group) => (filter === "ALL" || group.priceMode === filter)
    && (group.name.toLocaleLowerCase("pt-BR").includes(term) || group.options.some((option) => option.name.toLocaleLowerCase("pt-BR").includes(term))));
  const count = (mode: Filter) => groups?.filter((group) => mode === "ALL" || group.priceMode === mode).length ?? 0;
  const unused = groups?.filter((group) => !group.productCount).length ?? 0;

  return (
    <main className="catalogo opcoes">
      <Link className="catalogo__link" href="/dashboard/catalogo">← Voltar ao catálogo</Link>
      <PageHeading title="Opções de produtos" description="Crie grupos de opções, como tamanho, ponto da carne ou adicionais. Use o mesmo grupo em vários produtos para o cliente escolher ao pedir."
        actions={<Button variant="primary" icon="plus" onClick={() => setEditing({})}>Novo grupo</Button>} />
      <SetupHints screen="opcoes" />
      <HowTo id="opcoes" />
      {notice && <div className={"catalogo__notice opcoes__notice" + (notice.error ? " catalogo__notice--error" : "")} role={notice.error ? "alert" : "status"}>
        <strong>{notice.title}</strong>
        {notice.warnings.length > 0 && <ul>{notice.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
        <button type="button" className="catalogo__btn" onClick={() => setNotice(null)}>Ok</button>
      </div>}
      {error && <StateMessage title="Grupos indisponíveis" tone="danger"
        action={<Button onClick={() => void reload()}>Tentar novamente</Button>}>{error}</StateMessage>}
      {!groups && !error && <StateMessage title="Carregando grupos" busy />}

      {groups?.length === 0 && !error && (
        <section className="opcoes__empty">
          <h2>Crie o seu primeiro grupo de opções</h2>
          <p>Um grupo junta escolhas parecidas. Você cria uma vez e usa em quantos produtos quiser.</p>
          <ul>
            <li><strong>Complementos:</strong> somam ao preço. Ex.: “Borda” (Catupiry + R$ 8,00), “Ponto da carne”.</li>
            <li><strong>Variação de preço:</strong> o cliente escolhe 1 e ela define o preço. Ex.: “Tamanho” P, M, G.</li>
          </ul>
          <Button variant="primary" icon="plus" onClick={() => setEditing({})}>Criar grupo</Button>
        </section>
      )}

      {!!groups?.length && (
        <div className="opcoes__toolbar">
          <label className="catalogo-field opcoes__search">Buscar
            <input type="search" placeholder="Nome do grupo ou da opção" value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <div className="opcoes__filters" role="group" aria-label="Filtrar por tipo">
            {([["ALL", "Todos"], ["SUM", "Complementos"], ["BASE", "Variações de preço"]] as const).map(([id, label]) => (
              <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>{label} <small>{count(id)}</small></button>
            ))}
          </div>
          {unused > 0 && <p className="opcoes__unused">{unused === 1 ? "1 grupo não está" : `${unused} grupos não estão`} em nenhum produto: o cliente ainda não vê.</p>}
        </div>
      )}
      {!!groups?.length && visible?.length === 0 && <StateMessage title="Nenhum grupo encontrado">Busque por outro nome ou troque o filtro.</StateMessage>}

      <div className="opcoes__grid">
        {visible?.map((group) => {
          const used = group.productCount ?? 0;
          const off = group.options.filter((option) => !option.active).length;
          return (
            <article key={group.id} className="opcoes__card" aria-labelledby={`grupo-${group.id}`}>
              <header className="opcoes__card-head">
                <div>
                  <h2 id={`grupo-${group.id}`}>{group.name}</h2>
                  <p>{customerRule(group)}</p>
                </div>
                <StatusBadge tone={group.priceMode === "BASE" ? "info" : "neutral"}>{group.priceMode === "BASE" ? "Variação de preço" : "Complementos"}</StatusBadge>
              </header>
              {group.helpText && <p className="opcoes__help">“{group.helpText}”</p>}
              <ul className="opcoes__options" aria-label={`Opções de ${group.name}`}>
                {group.options.map((option) => (
                  <li key={option.id} data-off={!option.active || undefined}>
                    <span className="opcoes__option-name">{option.name}{option.productId && <small>Adicional</small>}</span>
                    <strong>{group.priceMode === "BASE" ? formatCents(option.priceCents) : option.priceCents > 0 ? `+ ${formatCents(option.priceCents)}` : "Grátis"}</strong>
                    <label className="opcoes__switch" title={option.active ? "Disponível: toque para esconder" : "Indisponível: toque para mostrar"}>
                      <input type="checkbox" role="switch" checked={option.active} disabled={toggling !== null}
                        aria-label={`${option.name} disponível`} onChange={() => void toggleOption(group, option.id)} />
                      <span aria-hidden="true" />
                    </label>
                  </li>
                ))}
                {!group.options.length && <li className="opcoes__options-empty">Sem opções cadastradas. Toque em Editar para adicionar.</li>}
              </ul>
              {off > 0 && <p className="opcoes__off">{off === 1 ? "1 opção escondida" : `${off} opções escondidas`} do cliente.</p>}
              <div className="opcoes__usage" data-unused={used === 0 || undefined}>
                <span>{used === 0 ? "Ainda não está em nenhum produto" : `Em ${used} ${used === 1 ? "produto" : "produtos"}`}</span>
                <Button variant={used === 0 ? "primary" : "secondary"} onClick={() => setLinking(group)}>{used === 0 ? "Escolher produtos" : "Ver produtos"}</Button>
              </div>
              <footer className="opcoes__card-actions">
                <Button onClick={() => setEditing({ group })}>Editar</Button>
                <Button variant="quiet" onClick={() => setEditing({ group, duplicate: true })}>Duplicar</Button>
                {role === "OWNER" && <Button variant="quiet" className="opcoes__delete" onClick={() => { setDeleteError(null); setDeleting(group); }}>Excluir</Button>}
              </footer>
            </article>
          );
        })}
      </div>
      {editing && <OptionGroupForm initial={editing.group} duplicate={editing.duplicate} save={(input, id) => catalog.saveOptionGroup(input, id)}
        onSaved={onSaved} onClose={() => setEditing(null)} />}
      {linking && <GroupProductsDialog group={linking} onClose={() => setLinking(null)}
        onSaved={(total) => { setGroups((current) => current?.map((item) => item.id === linking.id ? { ...item, productCount: total } : item) ?? current); }} />}
      {deleting && <ConfirmDialog open title={`Excluir ${deleting.name}?`}
        message={`O grupo será removido de ${deleting.productCount ?? 0} produto(s). Os pedidos antigos mantêm as escolhas registradas.`}
        confirmLabel="Excluir grupo" tone="danger" busy={working} error={deleteError} onConfirm={() => void remove()}
        onCancel={() => { if (!working) setDeleting(null); }} />}
    </main>
  );
}
