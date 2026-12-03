"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { FetchHttpClient } from "@/core/http/FetchHttpClient";
import "./onboarding.css";

const http = new FetchHttpClient();
type CatalogOrder = { ingredients: number; products: number; productsWithoutRecipe: number };

// ONB-GUIA: o estoque é OPCIONAL. Quem só cadastra produtos não vê nada aqui. Só quem já usa o estoque (tem ingrediente)
// é avisado dos produtos sem receita, porque para eles o estoque não baixa.
export function CatalogOrderHint() {
  const [order, setOrder] = useState<CatalogOrder | null>(null);
  useEffect(() => {
    let active = true;
    void http.get<{ catalogOrder?: CatalogOrder }>("/api/onboarding").then((result) => {
      if (active && result.ok) setOrder(result.data.catalogOrder ?? null);
    });
    return () => { active = false; };
  }, []);

  if (!order || order.productsWithoutRecipe === 0) return null;
  const n = order.productsWithoutRecipe;
  return (
    <aside className="order-hint" aria-label="Produtos sem receita">
      <div>
        <strong>{n === 1 ? "1 produto está sem receita" : `${n} produtos estão sem receita`}</strong>
        <p>Você usa o estoque, mas o estoque só baixa nos produtos que têm receita (quanto de cada ingrediente vai no prato). No Estoque, use a aba &quot;Receitas dos pratos&quot;.</p>
      </div>
      <div className="setup__actions">
        <Link className="ds-button ds-button--secondary" href="/dashboard/estoque">Montar receitas</Link>
      </div>
    </aside>
  );
}
