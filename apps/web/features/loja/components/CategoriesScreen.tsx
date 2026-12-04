import { useEffect, useRef } from "react";
import type { Category } from "@/core/domain/storefront";
import { Icon } from "@/shared/icons/Icon";
import { CloseIcon } from "../icons";
import { CategoryThumbnail } from "./CategoryNav";

export function CategoriesScreen({
  categories,
  onClose,
  onSelect,
}: {
  categories: Category[];
  onClose: () => void;
  onSelect: (id: string) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  return (
    <main className="loja__screen menu-index" id="cardapio-conteudo" tabIndex={-1}
      onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
      <div className="loja__screen-bar loja__screen-bar--between">
        <h1 className="loja__screen-title" tabIndex={-1} ref={heading}>Categorias</h1>
        <button type="button" aria-label="Voltar ao cardápio" onClick={onClose} className="loja__close">
          <CloseIcon />
        </button>
      </div>
      <div className="loja__screen-body menu-index__grid">
        {categories.map((category) => (
          <button type="button" key={category.id} onClick={() => onSelect(category.id)} className="menu-index__category">
            <span className="menu-index__photo" aria-hidden="true"><CategoryThumbnail category={category} large /></span>
            <span className="menu-index__label"><strong>{category.name}</strong><small>{category.products.length} {category.products.length === 1 ? "item" : "itens"}</small></span>
            <Icon name="chevronRight" size={18} />
          </button>
        ))}
      </div>
    </main>
  );
}
