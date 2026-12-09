"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { Category, Product, ProductInput } from "@/core/domain/catalog";
import { IMAGE_FILE_ACCEPT, MAX_IMAGE_BYTES, uploadImage } from "@/core/gateways/http/uploadImage";
import { validateStoreImageUrl } from "@/shared/format/imageUrl";
import { formatCents } from "@/shared/format/money";
import { MoneyInput } from "@/shared/ui/MoneyInput";
import { Modal } from "@/shared/ui/Modal";
import { Switch } from "@/shared/ui/Switch";
import { draftFromProduct, toProductInput, type ProductDraft } from "../productForm";
import { AdditionalsEditor, type AdditionalSource } from "./AdditionalsEditor";
import "./product-form-help.css";

type ProductFormProps = {
  categoryId: string;
  initial?: Product;
  categories?: Pick<Category, "id" | "name">[];
  onSave: (input: ProductInput, productId?: string) => Promise<string | null>;
  onClose: () => void;
  /** Produtos do cardápio que podem virar adicional. */
  menuProducts?: AdditionalSource[];
};

export function ProductForm({ categoryId, initial, categories, onSave, onClose, menuProducts = [] }: ProductFormProps) {
  const [draft, setDraft] = useState<ProductDraft>(() => draftFromProduct(initial));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [destination, setDestination] = useState(categoryId);
  const imageRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const imageErrorId = useId();
  const patch = (changes: Partial<ProductDraft>) => setDraft((prev) => ({ ...prev, ...changes }));
  // FACIL-1: nada do que o dono digitou se perde sem ele confirmar (toque fora, Esc ou "Cancelar").
  const [start] = useState<ProductDraft>(() => draftFromProduct(initial));
  const dirty = imageFile !== null || destination !== categoryId || JSON.stringify(draft) !== JSON.stringify(start);
  const [leaving, setLeaving] = useState(false);
  const requestClose = () => {
    if (saving) return;
    if (dirty) setLeaving(true);
    else onClose();
  };
  // FACIL-3: preço zerado ou muito baixo (o campo enche da direita: "25" vira R$ 0,25) pede confirmação antes de ir ao cardápio.
  const [priceWarning, setPriceWarning] = useState<number | null>(null);
  // Prévia da foto: a escolhida agora ou a que o produto já tem.
  const filePreview = useMemo(() => (imageFile ? URL.createObjectURL(imageFile) : null), [imageFile]);
  useEffect(() => () => { if (filePreview) URL.revokeObjectURL(filePreview); }, [filePreview]);
  const preview = filePreview ?? (draft.imageUrl.trim() || null);
  const uploadedPhoto = draft.imageUrl.startsWith("/"); // foto já enviada: o endereço interno não aparece no campo de link

  async function submit(confirmedPriceCents?: number) {
    if (!draft.name.trim()) return setError("Escreva o nome do produto. Ex.: X-Burger");
    const input = toProductInput(destination, draft);
    if (initial && (initial.imageUrl ?? "") === draft.imageUrl) delete input.imageUrl;
    const invalidImage = imageFile ? null : validateStoreImageUrl(input.imageUrl ?? "");
    setImageError(invalidImage);
    if (invalidImage) return imageRef.current?.focus();
    if (input.priceCents < 100 && confirmedPriceCents !== input.priceCents) return setPriceWarning(input.priceCents);
    setPriceWarning(null);
    setSaving(true);
    setError(null);
    try {
      if (imageFile) {
        const uploaded = await uploadImage("PRODUCT", imageFile);
        if (!uploaded.ok) return setImageError(uploaded.error);
        input.imageUrl = uploaded.data.image.url;
        patch({ imageUrl: input.imageUrl });
        setImageFile(null);
        if (fileRef.current) fileRef.current.value = "";
      }
      const failure = await onSave(input, initial?.id);
      if (failure) return setError(failure);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={requestClose} labelledBy="product-form-title" width={520} sheetOnMobile>
      <div className="catalogo-form">
        <h2 id="product-form-title">{initial ? "Editar produto" : "Novo produto"}</h2>

        <div className="catalogo-form__row">
          <label className="catalogo-field catalogo-field--grow">Nome do produto
            <input placeholder="Nome" maxLength={80} value={draft.name} onChange={(event) => patch({ name: event.target.value })} />
          </label>
          <label className="catalogo-field catalogo-form__price">Preço
            <MoneyInput name="product-price" value={draft.price} onChange={(price) => { patch({ price }); setPriceWarning(null); }} />
          </label>
        </div>
        <label className="catalogo-field">Descrição (opcional)
          <input
            placeholder="Ex.: pão, carne, queijo e salada"
            maxLength={300}
            value={draft.description}
            onChange={(event) => patch({ description: event.target.value })}
          />
        </label>
        {categories && categories.length > 1 && <label className="catalogo-field">Categoria
          <select value={destination} disabled={saving} onChange={(event) => setDestination(event.target.value)}>
            {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
        </label>}
        <fieldset className="catalogo-photo" disabled={saving}>
          <legend>Foto do produto (opcional)</legend>
          {preview && (
            <div className="product-photo__preview">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={preview} alt="Foto escolhida para o produto" />
              <button type="button" className="catalogo__btn" onClick={() => {
                setImageFile(null);
                if (fileRef.current) fileRef.current.value = "";
                patch({ imageUrl: "" });
                setImageError(null);
              }}>Tirar a foto</button>
            </div>
          )}
          <label>
            {preview ? "Trocar a foto" : "Escolher foto do celular ou do computador"}
            <input ref={fileRef} type="file" accept={IMAGE_FILE_ACCEPT} aria-describedby={imageError ? imageErrorId : undefined} onChange={(event) => {
              const file = event.target.files?.[0] ?? null;
              if (file && (file.size > MAX_IMAGE_BYTES || !IMAGE_FILE_ACCEPT.split(",").includes(file.type))) {
                setImageError("Essa foto não serve. Use uma foto JPG, PNG ou WebP de até 8 MB.");
                setImageFile(null);
                event.target.value = "";
                return;
              }
              setImageError(null);
              setImageFile(file);
            }} />
          </label>
          <details className="product-photo__link" open={Boolean(draft.imageUrl) && !uploadedPhoto}>
            <summary>Tenho o link da foto na internet</summary>
            <input
              ref={imageRef}
              placeholder="https://"
              maxLength={500}
              inputMode="url"
              aria-label="Link da foto na internet (opcional)"
              aria-invalid={imageError && !imageFile ? true : undefined}
              aria-describedby={imageError ? imageErrorId : undefined}
              disabled={Boolean(imageFile)}
              value={uploadedPhoto ? "" : draft.imageUrl}
              onChange={(event) => { patch({ imageUrl: event.target.value }); setImageError(null); }}
            />
          </details>
          {imageError && <p id={imageErrorId} role="alert" className="catalogo__error">{imageError}</p>}
        </fieldset>

        <div className="catalogo-form__toggles">
          <label>
            <Switch label="Aparece no cardápio" checked={draft.active} onChange={(active) => patch({ active })} /> Aparece no cardápio
          </label>
          <label>
            <Switch label="Destaque" checked={draft.featured} onChange={(featured) => patch({ featured })} /> Destaque
          </label>
        </div>

        <AdditionalsEditor additionals={draft.additionals} onChange={(additionals) => patch({ additionals })}
          products={menuProducts.filter((product) => product.id !== initial?.id)} />

        {error && <p className="catalogo__error">{error}</p>}

        {priceWarning !== null ? (
          <div className="product-form__check" role="alert">
            <p>{priceWarning === 0
              ? "O produto está sem preço (R$ 0,00): o cliente vai ver de graça. Se o preço vem das opções (ex.: tamanho da pizza), pode salvar assim."
              : `O preço ficou ${formatCents(priceWarning)}. Está certo?`}</p>
            <div className="catalogo-form__actions">
              <button type="button" className="catalogo__btn" onClick={() => setPriceWarning(null)}>Corrigir o preço</button>
              <button type="button" className="catalogo__btn catalogo__btn--primary" disabled={saving} onClick={() => void submit(priceWarning)}>Está certo, salvar</button>
            </div>
          </div>
        ) : leaving ? (
          <div className="product-form__check" role="alert">
            <p>Sair sem salvar? O que você digitou será perdido.</p>
            <div className="catalogo-form__actions">
              <button type="button" className="catalogo__btn catalogo__btn--primary" onClick={() => setLeaving(false)}>Continuar editando</button>
              <button type="button" className="catalogo__btn" onClick={onClose}>Sair sem salvar</button>
            </div>
          </div>
        ) : (
          <div className="catalogo-form__actions">
            <button type="button" className="catalogo__btn" onClick={requestClose}>
              Cancelar
            </button>
            <button type="button" className="catalogo__btn catalogo__btn--primary" disabled={saving} onClick={() => void submit()}>
              {saving ? "Salvando…" : "Salvar"}
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}
