// @vitest-environment node
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { AUDIT_ACTIONS_WITH_LABEL, auditActionLabel } from "./auditLabels";

// ONB-TUTORIAL: a Auditoria fala a língua do dono. Toda ação que a API grava (action: "x.y" / logAudit…("x.y")) tem frase.
function sources(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return sources(path);
    return entry.name.endsWith(".ts") ? [readFileSync(path, "utf8")] : [];
  });
}

describe("rótulos da Auditoria", () => {
  it("toda ação gravada pela API tem frase simples", () => {
    const code = sources(fileURLToPath(new URL("../../../api/src/", import.meta.url))).join("\n");
    const actions = new Set([...code.matchAll(/action: "([a-z0-9_]+\.[a-z0-9_.]+)"/g)].map((match) => match[1]));
    expect(actions.size).toBeGreaterThan(50);
    expect([...actions].filter((action) => !AUDIT_ACTIONS_WITH_LABEL.includes(action))).toEqual([]);
  });

  it("ação desconhecida não aparece só como código", () => {
    expect(auditActionLabel("cashier.open")).toBe("abriu o caixa");
    expect(auditActionLabel("nova.coisa")).toBe("outra ação (nova.coisa)");
  });
});
