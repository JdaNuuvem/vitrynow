"use client";

import { useId, useState, type ReactNode } from "react";
import { Icon } from "@/shared/icons/Icon";
import type { Category, Product, ProductAvailability, ProductInput } from "@/core/domain/catalog";
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog";
import { categoryDeleteCopy, productDeleteCopy, productToInput } from "../deleteFlow";
import { ProductForm } from "./ProductForm";
import type { AdditionalSource } from "./AdditionalsEditor";
import { ProductRow } from "./ProductRow";
import { CatalogOrderButtons } from "./CatalogOrderButtons";

type CategorySectionProps = {
  category: Category;
  visibleProducts?: Product[];
  onUpdateIcon: (id: string, icon: string) => void;
  // Cada ação devolve a mensagem de erro da API, ou null se deu certo.
  onDeleteCategory: (id: string) => Promise<string | null>;
  onDeleteProduct: (id: string) => Promise<string | null>;
  onSaveProduct: (input: ProductInput, productId?: string) => Promise<string | null>;
  onAvailability?: (id: string, value: ProductAvailability) => Promise<string | null>;
  canDelete?: boolean;
  actions?: ReactNode;
  categories?: Pick<Category, "id" | "name">[];
  menuProducts?: AdditionalSource[];
  onProductGroups?: (product: Product) => void;
  onMoveProduct?: (id: string, direction: -1 | 1) => void;
  ordering?: boolean;
};

type Pending = { kind: "product"; product: Product } | { kind: "category" } | null;

// Uma categoria com seus produtos. Qual produto está aberto no formulário é estado só daqui.
export function CategorySection({ category, visibleProducts = category.products, onUpdateIcon, onDeleteCategory, onDeleteProduct, onSaveProduct, onAvailability, canDelete = true, actions, categories, menuProducts, onProductGroups, onMoveProduct, ordering = false }: CategorySectionProps) {
  const [editing, setEditing] = useState<Product | null>(null);
  const [adding, setAdding] = useState(false);
  // FACIL: depois de salvar, o dono vê que deu certo e se o produto aparece no cardápio.
  const [saved, setSaved] = useState<string | null>(null);
  const saveAndTell = async (input: ProductInput, productId?: string) => {
    const failure = await onSaveProduct(input, productId);
    if (!failure) {
      setSaved(input.active === false ? `"${input.name}" salvo. Ele está escondido do cardápio.` : `"${input.name}" salvo. Já aparece no cardápio.`);
      window.setTimeout(() => setSaved(null), 6000);
    }
    return failure;
  };
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [managing, setManaging] = useState(false);
  const managementId = useId();

  const copy = pending ? (pending.kind === "product" ? productDeleteCopy(pending.product) : categoryDeleteCopy(category)) : null;

  function close() {
    if (busy) return;
    setPending(null);
    setError(null);
  }

  // Roda a ação; erro da API aparece DENTRO da janela (nada de alert() nativo) e a janela continua aberta.
  async function run(action: () => Promise<string | null>) {
    setBusy(true);
    setError(null);
    const failure = await action();
    setBusy(false);
    if (failure) return setError(failure);
    setPending(null);
  }

  function confirm() {
    if (!pending || !copy) return;
    if (copy.informOnly) return close();
    if (pending.kind === "category") return void run(() => onDeleteCategory(category.id));
    const product = pending.product;
    // Produto ativo: o botão principal OCULTA (reversível). Produto já oculto: o principal é excluir.
    if (product.active) return void run(() => onSaveProduct(productToInput(product, category.id, { active: false }), product.id));
    void run(() => onDeleteProduct(product.id));
  }

  function deleteForever() {
    if (pending?.kind === "product") void run(() => onDeleteProduct(pending.product.id));
  }

  return (
    <section className="catalogo-category">
      <header className="catalogo-category__header">
        <h2>
          <span className="catalogo-category__icon" aria-hidden="true">{category.icon || <Icon name="grid" size={18} />}</span>
          {category.name}
          <span className="catalogo-category__count" aria-label={`${visibleProducts.length} produtos na categoria`}>{visibleProducts.length}</span>
        </h2>
        <div className="catalogo-category__actions">
          <button type="button" className="catalogo__btn catalogo__btn--primary" onClick={() => setAdding(true)}><Icon name="plus" size={16} />Novo produto</button>
          <button type="button" className="catalogo__btn catalogo-category__manage" aria-label={`Organizar categoria ${category.name}`}
            aria-expanded={managing} aria-controls={managementId} onClick={() => setManaging((open) => !open)}>
            <Icon name="settings" size={16} />Organizar
          </button>
        </div>
      </header>
      <div id={managementId} className="catalogo-category__management" hidden={!managing}>
        <label>Ícone
          <input
            key={category.icon ?? ""}
            defaultValue={category.icon ?? ""}
            placeholder="emoji"
            maxLength={4}
            aria-label={`Emoji da categoria ${category.name}`}
            onBlur={(event) => {
              if (event.target.value !== (category.icon ?? "")) onUpdateIcon(category.id, event.target.value);
            }}
          />
        </label>
        {actions}
        {canDelete && <button type="button" className="catalogo__link catalogo__link--danger" onClick={() => setPending({ kind: "category" })}>
          excluir categoria
        </button>}
      </div>

      <div className="catalogo-category__products">
        {visibleProducts.map((product, index) => (
          <ProductRow
            key={product.id}
            product={product}
            onEdit={() => setEditing(product)}
            onAvailability={onAvailability}
            onDelete={canDelete ? () => setPending({ kind: "product", product }) : undefined}
            onGroups={onProductGroups ? () => onProductGroups(product) : undefined}
            orderActions={onMoveProduct && visibleProducts.length > 1 && <CatalogOrderButtons label={product.name} first={index === 0} last={index === visibleProducts.length - 1}
              busy={ordering} onMove={(direction) => onMoveProduct(product.id, direction)} />}
          />
        ))}
        {visibleProducts.length === 0 && <p className="catalogo-category__empty">Ainda não tem produto nesta categoria.</p>}
        {saved && <p className="catalogo__notice" role="status">{saved}</p>}
      </div>

      {editing && (
        <ProductForm categoryId={category.id} categories={categories} menuProducts={menuProducts} initial={editing} onSave={saveAndTell} onClose={() => setEditing(null)} />
      )}
      {adding && <ProductForm categoryId={category.id} menuProducts={menuProducts} onSave={saveAndTell} onClose={() => setAdding(false)} />}

      {copy && (
        <ConfirmDialog
          open
          title={copy.title}
          message={copy.message}
          confirmLabel={busy ? "Aguarde…" : copy.confirmLabel}
          tone={copy.confirmTone}
          busy={busy}
          error={error}
          alternative={copy.alternativeLabel ? { label: copy.alternativeLabel, onClick: deleteForever } : undefined}
          hideCancel={copy.informOnly}
          onConfirm={confirm}
          onCancel={close}
        />
      )}
    </section>
  );
}
