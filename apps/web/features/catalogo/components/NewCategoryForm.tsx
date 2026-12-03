"use client";

import { useState } from "react";
import "./product-form-help.css";

export function NewCategoryForm({ onCreate }: { onCreate: (name: string, icon: string) => Promise<string | null> }) {
  const [name, setName] = useState("");
  const [icon, setIcon] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);

  async function submit() {
    setCreated(null);
    if (!name.trim()) return setError("Escreva o nome da categoria. Ex.: Lanches");
    setError(null);
    const failure = await onCreate(name, icon);
    // Erro na própria tela, anunciado ao leitor de tela (antes era alert() nativo).
    if (failure) return setError(failure);
    // FACIL: diz o próximo passo (antes a categoria aparecia sem nenhum aviso).
    setCreated(`Categoria "${name.trim()}" criada. Agora toque em "+ Adicionar produto" dentro dela.`);
    setName("");
    setIcon("");
  }

  return (
    <div className="catalogo-new">
      <input
        className="catalogo-new__icon"
        placeholder="Emoji"
        aria-label="Emoji da nova categoria (opcional)"
        value={icon}
        onChange={(event) => setIcon(event.target.value)}
        maxLength={4}
      />
      <input placeholder="Nova categoria (ex.: Lanches)" aria-label="Nome da nova categoria" maxLength={50} value={name} onChange={(event) => { setName(event.target.value); setError(null); }}
        onKeyDown={(event) => { if (event.key === "Enter") void submit(); }} />
      <button type="button" className="catalogo__btn catalogo__btn--primary" onClick={submit}>
        Adicionar categoria
      </button>
      {error && (
        <p className="catalogo__error" role="alert">
          {error}
        </p>
      )}
      {created && <p className="catalogo__notice" role="status">{created}</p>}
    </div>
  );
}
