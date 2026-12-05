// @vitest-environment node
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ERROR_FIXES, ONBOARDING_GUIDE, SETUP_CHECKS, STAFF_LIMITS, TUTORIALS, errorFixFor } from "@meucardapio/shared-types";
import { errorMessages } from "@meucardapio/shared-types/errors";

// ONB-AVISOS/ONB-TUTORIAL: toda orientação leva a um lugar que EXISTE. Um botão "resolver" que cai numa página
// inexistente deixa o cliente mais perdido do que sem botão nenhum.
function staticPages(folder: string, href: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "page.tsx") return [href];
    if (!entry.isDirectory() || entry.name.startsWith("[")) return [];
    return staticPages(join(folder, entry.name), entry.name.startsWith("(") ? href : `${href}/${entry.name}`);
  });
}
const files = new Set(staticPages(fileURLToPath(new URL("../../app/dashboard/", import.meta.url)), "/dashboard"));
// "#seção" leva a um ponto da tela (ex.: /dashboard/conta#seguranca): o que precisa existir é a tela
const pages = { has: (href: string) => files.has(href.split("#")[0]) };

describe("orientação ao usuário: links e códigos válidos", () => {
  it("todo botão dos avisos ('Por que não aparece?') abre uma tela que existe", () => {
    const broken = Object.entries(SETUP_CHECKS).filter(([, check]) => !pages.has(check.fixHref)).map(([id, check]) => `${id}: ${check.fixHref}`);
    expect(broken).toEqual([]);
  });

  it("todo passo do guia e todo link dos tutoriais abrem uma tela que existe", () => {
    const guide = ONBOARDING_GUIDE.flatMap((track) => track.steps).filter((step) => !pages.has(step.href)).map((step) => `${step.id}: ${step.href}`);
    const tutorials = Object.entries(TUTORIALS).flatMap(([id, tutorial]) =>
      tutorial.steps.flatMap((step) => ("href" in step && step.href && !pages.has(step.href) ? [`${id}: ${step.href}`] : [])));
    expect([...guide, ...tutorials]).toEqual([]);
  });

  it("todo erro com botão 'como resolver' existe no catálogo de mensagens e leva a uma tela que existe", () => {
    const unknown = Object.keys(ERROR_FIXES).filter((code) => !(code in errorMessages));
    const broken = Object.entries(ERROR_FIXES).filter(([, fix]) => !pages.has(fix.href)).map(([code, fix]) => `${code}: ${fix.href}`);
    expect(unknown).toEqual([]);
    expect(broken).toEqual([]);
    expect(errorFixFor("CASH_REQUIRED")?.href).toBe("/dashboard/caixa");
    expect(errorFixFor("NAO_EXISTE")).toBeUndefined();
    expect(errorFixFor(undefined)).toBeUndefined();
  });

  it("todo aviso de 'só o dono' do funcionário está numa tela que existe", () => {
    expect(Object.keys(STAFF_LIMITS).filter((href) => !pages.has(href))).toEqual([]);
  });

  it("textos simples: avisos e tutoriais sem jargão solto (termo técnico só com a explicação junto)", () => {
    const texts = [
      ...Object.values(SETUP_CHECKS).flatMap((check) => [check.title, check.detail]),
      ...ONBOARDING_GUIDE.flatMap((track) => track.steps.flatMap((step) => [step.title, step.why])),
      ...Object.values(STAFF_LIMITS),
    ].join(" ");
    for (const jargon of ["CMV", "webhook", "OAuth", "slug", "print-client", "token"]) expect(texts).not.toContain(jargon);
    // "insumo" e "ficha técnica" só aparecem acompanhados da palavra simples
    expect(texts).not.toMatch(/insumo(?!s? =)/i);
  });
});
