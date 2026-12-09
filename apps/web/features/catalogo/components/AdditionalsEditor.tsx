"use client";

import { useId } from "react";
import type { Product } from "@/core/domain/catalog";
import { formatCents } from "@/shared/format/money";
import { MoneyInput } from "@/shared/ui/MoneyInput";
import { centsToMasked, emptyAdditional, type AdditionalDraft } from "../productForm";

export type AdditionalSource = Pick<Product, "id" | "name" | "priceCents">;

export function AdditionalsEditor({
  additionals,
  onChange,
  products = [],
}: {
  additionals: AdditionalDraft[];
  onChange: (next: AdditionalDraft[]) => void;
  /** Produtos do cardápio que podem virar adicional (copia nome e preço; dá para ajustar depois). */
  products?: AdditionalSource[];
}) {
  const pickerId = useId();
  const update = (index: number, patch: Partial<AdditionalDraft>) =>
    onChange(additionals.map((additional, i) => (i === index ? { ...additional, ...patch } : additional)));
  const used = new Set(additionals.map((additional) => additional.name.trim().toLocaleLowerCase("pt-BR")));
  const available = products.filter((product) => !used.has(product.name.trim().toLocaleLowerCase("pt-BR")));

  function addProduct(id: string) {
    const product = products.find((item) => item.id === id);
    if (!product) return;
    const blank = additionals.findIndex((additional) => !additional.name.trim() && !additional.price);
    const next = { name: product.name.slice(0, 60), price: centsToMasked(product.priceCents) };
    onChange(blank >= 0 ? additionals.map((additional, i) => (i === blank ? { ...additional, ...next } : additional)) : [...additionals, next]);
  }

  return (
    <div className="catalogo-additionals">
      <span className="catalogo-form__label">Adicionais</span>
      {additionals.map((additional, index) => (
        <div key={index} className="catalogo-additionals__row">
          <input
            placeholder="Nome do adicional"
            aria-label={`Nome do adicional ${index + 1}`}
            maxLength={60}
            value={additional.name}
            onChange={(event) => update(index, { name: event.target.value })}
          />
          <div className="catalogo-additionals__price">
            <MoneyInput name={`additional-price-${index}`} value={additional.price} onChange={(price) => update(index, { price })} />
          </div>
          <button
            type="button"
            className="catalogo__btn catalogo__btn--danger"
            onClick={() => onChange(additionals.filter((_, i) => i !== index))}
          >
            remover
          </button>
        </div>
      ))}
      <div className="catalogo-additionals__add">
        <button type="button" className="catalogo__link" onClick={() => onChange([...additionals, emptyAdditional()])}>
          + adicional
        </button>
        {products.length > 0 && (
          <>
            <label className="catalogo-additionals__or" htmlFor={pickerId}>ou use um produto do cardápio</label>
            <select
              id={pickerId}
              className="catalogo-additionals__picker"
              value=""
              disabled={available.length === 0}
              onChange={(event) => addProduct(event.target.value)}
            >
              <option value="">{available.length ? "Escolher produto…" : "Todos já adicionados"}</option>
              {available.map((product) => (
                <option key={product.id} value={product.id}>{product.name} · {formatCents(product.priceCents)}</option>
              ))}
            </select>
          </>
        )}
      </div>
    </div>
  );
}
