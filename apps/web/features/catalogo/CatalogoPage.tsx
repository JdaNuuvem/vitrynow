"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Category, Product } from "@/core/domain/catalog";
import { useCurrentRole } from "@/core/session/useCurrentRole";
import { PageHeading } from "@/shared/design/components";
import { Icon } from "@/shared/icons/Icon";
import { CatalogOrderButtons, moveId } from "./components/CatalogOrderButtons";
import { CategoryManagementDialog } from "./components/CategoryManagementDialog";
import { CategorySection } from "./components/CategorySection";
import { NewCategoryForm } from "./components/NewCategoryForm";
import { CatalogOrderHint } from "@/features/onboarding/CatalogOrderHint";
import { SetupHints } from "@/features/onboarding/SetupHints";
import { useCatalogo } from "./hooks/useCatalogo";
import { ProductGroupsDialog } from "./groups/ProductGroupsDialog";
import "./catalogo.css";

type CatalogView = "grid" | "list";
const VIEW_KEY = "vitry-catalogo-vista";

export function CatalogoPage() {
  const catalogo = useCatalogo();
  const role = useCurrentRole();
  const [query, setQuery] = useState("");
  // Grade (cards com foto grande) ou lista (uma linha por produto, cabe muito mais na tela). Lembra a escolha neste navegador.
  const [view, setView] = useState<CatalogView>("grid");
  useEffect(() => {
    try { if (localStorage.getItem(VIEW_KEY) === "list") setView("list"); } catch { /* sem armazenamento: fica na grade */ }
  }, []);
  function chooseView(next: CatalogView) {
    setView(next);
    try { localStorage.setItem(VIEW_KEY, next); } catch { /* ignora */ }
  }
  const [categoryDialog, setCategoryDialog] = useState<{ kind: "edit" | "move"; category: Category } | null>(null);
  const [product, setProduct] = useState<Product | null>(null);
  const [ordering, setOrdering] = useState(false);
  const [actionMessage, setActionMessage] = useState<{ text: string; failed: boolean } | null>(null);
  const orderingRef = useRef(false);
  const term = query.trim().toLocaleLowerCase("pt-BR");
  const menuProducts = catalogo.categories.flatMap((category) => category.products)
    .map(({ id, name, priceCents }) => ({ id, name, priceCents }))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  const sections = catalogo.categories.map((category) => ({
    category,
    products: category.name.toLocaleLowerCase("pt-BR").includes(term)
      ? category.products
      : category.products.filter((product) => product.name.toLocaleLowerCase("pt-BR").includes(term)),
  })).filter(({ category, products }) => !term || products.length > 0 || category.name.toLocaleLowerCase("pt-BR").includes(term));

  async function reorder(ids: string[] | null, save: (ids: string[]) => Promise<string | null>) {
    if (!ids || orderingRef.current) return;
    orderingRef.current = true;
    setOrdering(true);
    setActionMessage(null);
    try {
      const error = await save(ids);
      setActionMessage({ failed: !!error, text: error ?? "Ordem atualizada." });
    } finally {
      orderingRef.current = false;
      setOrdering(false);
    }
  }

  async function moveProducts(fromId: string, toId: string) {
    const failure = await catalogo.moveProducts(fromId, toId);
    if (!failure) setActionMessage({ failed: false, text: "Produtos movidos." });
    return failure;
  }

  return (
    <main className="catalogo">
      <PageHeading title="Catálogo"
        actions={<>
          {role === "OWNER" && <Link className="ds-button ds-button--secondary" href="/dashboard/catalogo/importar"><Icon name="upload" size={17} />Importar planilha</Link>}
          <Link className="ds-button ds-button--secondary" href="/dashboard/catalogo/opcoes"><Icon name="products" size={18} /> Opções de produtos</Link>
        </>} />

      <SetupHints screen="catalogo" />
      {catalogo.categories.length > 0 && <CatalogOrderHint />}

      <div className="catalogo__tools">
        <label className="catalogo__search">
          <Icon name="search" size={18} />
          <input type="search" aria-label="Buscar produto ou categoria" placeholder="Buscar produto ou categoria" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <div className="catalogo__view" role="group" aria-label="Modo de exibição">
          <button type="button" className="catalogo__btn" aria-pressed={view === "grid"} onClick={() => chooseView("grid")}><Icon name="grid" size={16} /> Grade</button>
          <button type="button" className="catalogo__btn" aria-pressed={view === "list"} onClick={() => chooseView("list")}><Icon name="menu" size={16} /> Lista</button>
        </div>
        <details className="catalogo-create">
          <summary className="catalogo__btn">Nova categoria <Icon name="chevronDown" size={16} /></summary>
          <NewCategoryForm onCreate={catalogo.createCategory} />
        </details>
      </div>

      {catalogo.loading && <p role="status">Carregando catálogo…</p>}
      {catalogo.error && <div className="catalogo__notice" role="alert">
        {catalogo.error}
        <button type="button" className="catalogo__btn" disabled={catalogo.loading} onClick={catalogo.reload}>Tentar novamente</button>
      </div>}
      {actionMessage && <p className={`catalogo__notice${actionMessage.failed ? " catalogo__notice--error" : ""}`}
        role={actionMessage.failed ? "alert" : "status"}>{actionMessage.text}</p>}
      {!catalogo.loading && !catalogo.error && !sections.length &&
        <p className="catalogo__notice" role="status">{term ? "Nenhum produto ou categoria com esse nome. Tente buscar por uma parte do nome." : "Selecione “Nova categoria” para começar. Depois, adicione os produtos do cardápio."}</p>}

      <div className="catalogo__list" data-view={view}>
        {sections.map(({ category, products }, index) => (
          <CategorySection
            key={category.id}
            category={category}
            visibleProducts={products}
            onUpdateIcon={catalogo.updateCategoryIcon}
            onDeleteCategory={catalogo.deleteCategory}
            onDeleteProduct={catalogo.deleteProduct}
            onSaveProduct={catalogo.saveProduct}
            onAvailability={catalogo.setAvailability}
            canDelete={role === "OWNER"}
            categories={catalogo.categories}
            menuProducts={menuProducts}
            onProductGroups={setProduct}
            ordering={ordering || catalogo.loading}
            onMoveProduct={term ? undefined : (id, direction) => void reorder(moveId(category.products.map((row) => row.id), id, direction),
              (ids) => catalogo.reorderProducts(category.id, ids))}
            actions={<>
              {!term && sections.length > 1 && <CatalogOrderButtons label={`categoria ${category.name}`} first={index === 0} last={index === sections.length - 1}
                busy={ordering || catalogo.loading}
                onMove={(direction) => void reorder(moveId(catalogo.categories.map((row) => row.id), category.id, direction), catalogo.reorderCategories)} />}
              <button className="catalogo__btn" type="button" onClick={() => setCategoryDialog({ kind: "edit", category })}>Editar categoria</button>
              {category.products.length > 0 && catalogo.categories.length > 1 && <button className="catalogo__btn" type="button"
                onClick={() => setCategoryDialog({ kind: "move", category })}>Mover produtos</button>}
            </>}
          />
        ))}
      </div>
      {categoryDialog?.kind === "edit" && <CategoryManagementDialog kind="edit" category={categoryDialog.category}
        onClose={() => setCategoryDialog(null)} onSave={(input) => catalogo.updateCategory(categoryDialog.category.id, input)} />}
      {categoryDialog?.kind === "move" && <CategoryManagementDialog kind="move" category={categoryDialog.category}
        destinations={catalogo.categories.filter((row) => row.id !== categoryDialog.category.id)}
        onClose={() => setCategoryDialog(null)} onSave={(id) => moveProducts(categoryDialog.category.id, id)} />}
      {product && <ProductGroupsDialog product={product} onClose={() => setProduct(null)} onChange={catalogo.reload} />}
    </main>
  );
}
