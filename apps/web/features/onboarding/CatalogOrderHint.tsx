"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { FetchHttpClient } from "@/core/http/FetchHttpClient";
import { useCurrentRole } from "@/core/session/useCurrentRole";
import "./onboarding.css";

const http = new FetchHttpClient();
type CatalogOrder = { ingredients: number; products: number; productsWithoutRecipe: number; suggestIngredientsFirst: boolean };

// ONB-GUIA: no catálogo, sugere a ordem "insumos → produtos → ficha técnica" sem bloquear nada.
// Loja nova sem insumos: oferece ir ao estoque antes do primeiro produto (o dono pode pular de vez).
// Loja com insumos: avisa quantos produtos ainda não têm ficha técnica (o estoque não baixa para eles).
export function CatalogOrderHint() {
  const role = useCurrentRole();
  const [order, setOrder] = useState<CatalogOrder | null>(null);
  const [pending, setPending] = useState(false);

  const load = useCallback(async () => {
    const result = await http.get<{ catalogOrder?: CatalogOrder }>("/api/onboarding");
    if (result.ok) setOrder(result.data.catalogOrder ?? null);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function skipStock() {
    setPending(true);
    const result = await http.post("/api/onboarding/steps/INGREDIENTS", { status: "SKIPPED" });
    if (result.ok) await load();
    setPending(false);
  }

  if (!order) return null;
  if (order.suggestIngredientsFirst) {
    return (
      <aside className="order-hint" aria-label="Sugestão de ordem">
        <div>
          <strong>Antes do primeiro produto: cadastre os ingredientes</strong>
          <p>Quer controlar o estoque? Cadastre primeiro o que você compra (pão, carne, queijo). Depois, na receita de cada prato, é só escolher os ingredientes e o estoque baixa sozinho a cada venda.</p>
        </div>
        <div className="setup__actions">
          <Link className="ds-button ds-button--primary" href="/dashboard/estoque">Cadastrar ingredientes</Link>
          {role === "OWNER" && <button className="ds-button ds-button--secondary" type="button" disabled={pending} onClick={() => void skipStock()}>Não controlo estoque</button>}
        </div>
      </aside>
    );
  }
  if (order.productsWithoutRecipe > 0) {
    const n = order.productsWithoutRecipe;
    return (
      <aside className="order-hint" aria-label="Produtos sem ficha técnica">
        <div>
          <strong>{n === 1 ? "1 produto está sem receita" : `${n} produtos estão sem receita`}</strong>
          <p>O estoque só baixa nos produtos que têm receita (quanto de cada ingrediente vai no prato). No Estoque, use a aba &quot;Receitas dos pratos&quot;.</p>
        </div>
        <div className="setup__actions">
          <Link className="ds-button ds-button--secondary" href="/dashboard/estoque">Montar receitas</Link>
        </div>
      </aside>
    );
  }
  return null;
}
