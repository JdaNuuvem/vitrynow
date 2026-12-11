import { describe, expect, it } from "vitest";
import { FEATURE_LABELS, UNKNOWN_FEATURE_LABEL, featureLabel } from "./planPresentation";

describe("featureLabel: a tela Planos nunca mostra o código interno do recurso", () => {
  it("todo recurso conhecido tem nome em português", () => {
    for (const code of ["multi_user", "table_qr", "tab_service", "scheduled_orders", "advanced_reports", "whatsapp_auto"]) {
      expect(featureLabel(code)).toBe(FEATURE_LABELS[code]);
      expect(featureLabel(code)).not.toMatch(/_/);
    }
  });

  it("código novo ainda sem nome vira um texto genérico, nunca o código cru", () => {
    expect(featureLabel("recurso_futuro")).toBe(UNKNOWN_FEATURE_LABEL);
    expect(featureLabel("toString")).toBe(UNKNOWN_FEATURE_LABEL);
  });
});

describe("planos Básico e Premium (10/12/2026)", () => {
  it("o Premium lista só o que tem a mais (3D); o primeiro plano lista tudo", async () => {
    const { extraFeatures, featureLabel } = await import("./planPresentation");
    const basico = { features: ["multi_user", "table_qr", "whatsapp_auto"] };
    const premium = { features: ["multi_user", "table_qr", "whatsapp_auto", "floor_3d", "dish_3d"] };
    expect(extraFeatures(premium, basico)).toEqual(["floor_3d", "dish_3d"]);
    expect(extraFeatures(basico, undefined)).toEqual(basico.features);
    expect(featureLabel("floor_3d")).toBe("Salão 3D: mapa das mesas em tempo real");
    expect(featureLabel("dish_3d")).toBe("Prato 3D: o cliente gira o prato no cardápio");
  });
});
