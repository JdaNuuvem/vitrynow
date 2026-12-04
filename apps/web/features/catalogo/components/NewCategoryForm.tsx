"use client";

import { useState } from "react";

export function NewCategoryForm({ onCreate }: { onCreate: (name: string, icon: string) => Promise<string | null> }) {
  const [name, setName] = useState("");
  const [icon, setIcon] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!name.trim()) return;
    setError(null);
    const failure = await onCreate(name, icon);
    // Erro na própria tela, anunciado ao leitor de tela (antes era alert() nativo).
    if (failure) return setError(failure);
    setName("");
    setIcon("");
  }

  return (
    <div className="catalogo-new">
      <input
        className="catalogo-new__icon"
        aria-label="Emoji da nova categoria"
        placeholder="Emoji"
        value={icon}
        onChange={(event) => setIcon(event.target.value)}
        maxLength={4}
      />
      <input placeholder="Nome da categoria" aria-label="Nome da nova categoria" maxLength={50} value={name} onChange={(event) => setName(event.target.value)} />
      <button type="button" className="catalogo__btn catalogo__btn--primary" onClick={submit}>
        Adicionar categoria
      </button>
      {error && (
        <p className="catalogo__error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
