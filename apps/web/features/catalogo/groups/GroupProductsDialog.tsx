import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { Category } from "@/core/domain/catalog";
import type { OptionGroup } from "@/core/domain/optionGroups";
import { usePanelServices } from "@/core/services/PanelServices";
import { Button, StateMessage } from "@/shared/design/components";
import { formatCents } from "@/shared/format/money";
import { Modal } from "@/shared/ui/Modal";

type Item = { id: string; name: string; priceCents: number; category: string };

/**
 * Vincular o grupo a vários produtos de uma vez (marca/desmarca). Quem decide se o produto aceita o grupo é o servidor,
 * com as MESMAS regras do vínculo feito no produto; os recusados voltam com o motivo e o resto é salvo.
 */
export function GroupProductsDialog({ group, onClose, onSaved }: { group: OptionGroup; onClose: () => void; onSaved: (count: number) => void }) {
  const { catalog } = usePanelServices();
  const title = useId();
  const [items, setItems] = useState<Item[] | null>(null);
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failures, setFailures] = useState<{ name: string; message: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  useEffect(() => {
    let active = true;
    Promise.all([catalog.listCategories(), catalog.listGroupProducts(group.id)]).then(([categories, linked]) => {
      if (!active) return;
      if (!categories.ok || !linked.ok) return setLoadError(!categories.ok ? categories.error : !linked.ok ? linked.error : null);
      setItems(categories.data.categories.flatMap((category: Category) => category.products
        // adicional não recebe grupo (regra do produto): nem aparece na lista
        .filter((product) => (product as { kind?: string }).kind !== "ADICIONAL")
        .map((product) => ({ id: product.id, name: product.name, priceCents: product.priceCents, category: category.name }))));
      const ids = new Set(linked.data.productIds);
      setSaved(ids);
      setChecked(new Set(ids));
    }).catch(() => { if (active) setLoadError("Não foi possível carregar os produtos. Confira a conexão."); });
    return () => { active = false; };
  }, [catalog, group.id]);

  const term = query.trim().toLocaleLowerCase("pt-BR");
  const byCategory = useMemo(() => {
    const map = new Map<string, Item[]>();
    for (const item of items ?? []) {
      if (term && !item.name.toLocaleLowerCase("pt-BR").includes(term) && !item.category.toLocaleLowerCase("pt-BR").includes(term)) continue;
      map.set(item.category, [...(map.get(item.category) ?? []), item]);
    }
    return [...map.entries()];
  }, [items, term]);

  const changed = checked.size !== saved.size || [...checked].some((id) => !saved.has(id));
  const toggle = (ids: string[], on: boolean) => setChecked((current) => {
    const next = new Set(current);
    for (const id of ids) if (on) next.add(id); else next.delete(id);
    return next;
  });

  async function save() {
    if (inFlight.current || !changed) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    setFailures([]);
    try {
      const result = await catalog.setGroupProducts(group.id, [...checked]);
      if (!result.ok) return setError(result.error);
      const ids = new Set(result.data.productIds);
      setSaved(ids);
      setChecked(new Set(ids));
      const failed = result.data.failures ?? [];
      if (failed.length) {
        const names = new Map((items ?? []).map((item) => [item.id, item.name]));
        setFailures(failed.map((failure) => ({ name: names.get(failure.productId) ?? "Produto", message: failure.message })));
        onSaved(ids.size);
      } else {
        onSaved(ids.size);
        onClose();
      }
    } catch {
      setError("Não foi possível salvar. Confira a conexão e tente novamente.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={() => { if (!inFlight.current) onClose(); }} labelledBy={title} width={620} sheetOnMobile>
      <div className="catalogo-form opcoes-products">
        <header>
          <h2 id={title}>Produtos com “{group.name}”</h2>
          <p className="catalogo-group__rule">Marque os produtos em que o cliente deve ver este grupo. Desmarcar tira o grupo só daquele produto; o grupo continua salvo.</p>
        </header>
        {loadError && <StateMessage tone="danger" title="Produtos indisponíveis">{loadError}</StateMessage>}
        {!items && !loadError && <StateMessage title="Carregando produtos" busy />}
        {items && items.length === 0 && <StateMessage title="Nenhum produto cadastrado">Cadastre produtos no Catálogo e volte aqui para ligar o grupo.</StateMessage>}
        {items && items.length > 0 && <>
          <div className="opcoes-products__bar">
            <label className="catalogo-field">Buscar produto
              <input type="search" placeholder="Nome ou categoria" value={query} onChange={(event) => setQuery(event.target.value)} />
            </label>
            <span className="opcoes-products__count" aria-live="polite">{checked.size} {checked.size === 1 ? "produto marcado" : "produtos marcados"}</span>
          </div>
          <div className="opcoes-products__list">
            {byCategory.length === 0 && <p className="catalogo-group__rule">Nenhum produto com esse nome.</p>}
            {byCategory.map(([category, list]) => {
              const all = list.every((item) => checked.has(item.id));
              return (
                <fieldset key={category} className="opcoes-products__category">
                  <legend>
                    <label className="catalogo-check"><input type="checkbox" checked={all} onChange={(event) => toggle(list.map((item) => item.id), event.target.checked)} />
                      {category} <small>({list.length})</small></label>
                  </legend>
                  {list.map((item) => (
                    <label key={item.id} className="opcoes-products__item" data-checked={checked.has(item.id) || undefined}>
                      <input type="checkbox" checked={checked.has(item.id)} onChange={(event) => toggle([item.id], event.target.checked)} />
                      <span>{item.name}</span>
                      <small>{formatCents(item.priceCents)}</small>
                    </label>
                  ))}
                </fieldset>
              );
            })}
          </div>
        </>}
        {failures.length > 0 && <div className="catalogo__notice catalogo__notice--error" role="alert">
          <strong>Alguns produtos não aceitaram o grupo (os outros foram salvos):</strong>
          <ul>{failures.map((failure) => <li key={failure.name + failure.message}><strong>{failure.name}:</strong> {failure.message}</li>)}</ul>
        </div>}
        {error && <p className="catalogo__error" role="alert">{error}</p>}
        <div className="catalogo-form__actions">
          <Button onClick={onClose} disabled={busy}>{failures.length ? "Fechar" : "Cancelar"}</Button>
          <Button variant="primary" busy={busy} disabled={!items || !changed} onClick={() => void save()}>Salvar produtos</Button>
        </div>
      </div>
    </Modal>
  );
}
