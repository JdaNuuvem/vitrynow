"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { HIDDEN_PRODUCT_REASONS, SETUP_CHECKS, type SetupSeverity, storeMenuPath } from "@meucardapio/shared-types";
import { Button, PageHeading, StateMessage } from "@/shared/design/components";
import { useStore } from "@/features/shell/StoreProvider";
import { issuesFor, loadSetupCheck, type SetupCheckResult } from "./setupCheck";
import { SetupIssueList } from "./SetupHints";
import "./onboarding.css";

const GROUPS: { severity: SetupSeverity; title: string; empty?: string }[] = [
  { severity: "BLOCK", title: "O que impede o cliente de ver o cardápio ou pedir" },
  { severity: "WARN", title: "O que precisa de ajuste" },
  { severity: "INFO", title: "Dicas para sua loja" },
];

// ONB-AVISOS: "Por que não aparece?" — o dono abre e entende, em português simples, por que algo não aparece
// no cardápio ou não funciona, com o botão que leva direto para resolver.
export function WhyNotShowingPage() {
  const store = useStore();
  const [data, setData] = useState<SetupCheckResult | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (force: boolean) => {
    setLoading(true);
    const result = await loadSetupCheck(force);
    setData(result);
    setFailed(!result);
    setLoading(false);
  }, []);
  useEffect(() => { void load(true); }, [load]);

  const issues = data ? issuesFor(data) : [];
  const menuHref = store ? storeMenuPath(store.slug) : null;

  return (
    <main className="setup">
      <PageHeading title="Por que não aparece?"
        description="Veja o que pode impedir o cliente de ver o cardápio ou fazer um pedido e como resolver."
        actions={<>
          <Button disabled={loading} onClick={() => void load(true)}>{loading ? "Conferindo…" : "Conferir de novo"}</Button>
          {menuHref && <Link className="ds-button ds-button--secondary" href={menuHref} target="_blank">Ver meu cardápio</Link>}
        </>} />

      {failed && <StateMessage title="Não foi possível conferir agora" tone="danger" action={<Button onClick={() => void load(true)}>Tentar de novo</Button>}>Verifique a internet e tente de novo.</StateMessage>}
      {!data && !failed && <StateMessage title="Conferindo a sua loja…" busy />}

      {data && issues.length === 0 && (
        <StateMessage title="Tudo certo!" tone="success">
          Não encontramos nenhum bloqueio nos pedidos ou no cardápio. Sua loja tem {data.visibleProducts} {data.visibleProducts === 1 ? "produto" : "produtos"} à venda.
        </StateMessage>
      )}

      {data && GROUPS.map((group) => {
        const list = issues.filter((issue) => SETUP_CHECKS[issue.id].severity === group.severity);
        if (list.length === 0) return null;
        return (
          <section key={group.severity} className="setup__steps" aria-label={group.title}>
            <header><h2>{group.title}</h2><p>{list.length}</p></header>
            <SetupIssueList issues={list} />
          </section>
        );
      })}

      {data && data.hiddenProducts.length > 0 && (
        <section className="setup__steps" aria-labelledby="produtos-escondidos">
          <header><h2 id="produtos-escondidos">Produtos que o cliente não vê ou não consegue pedir</h2><p>{data.hiddenProducts.length}</p></header>
          <ul className="setup__list">
            {data.hiddenProducts.map((product) => (
              <li key={product.id}>
                <div>
                  <strong>{product.name}</strong>
                  {product.categoryName && <p>{product.categoryName}</p>}
                  <p className="setup__before">{product.reasons.map((reason) => HIDDEN_PRODUCT_REASONS[reason]).join(" · ")}</p>
                </div>
                <div className="setup__actions">
                  <Link className="setup__button" href={product.reasons.includes("REQUIRED_OPTIONS_OFF") ? "/dashboard/catalogo/opcoes" : "/dashboard/catalogo"}>Resolver</Link>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
