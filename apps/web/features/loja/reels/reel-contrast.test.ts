import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "postcss";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "../theme";

function declaration(file: string, selector: string, property: string) {
  const sheet = parse(readFileSync(resolve(__dirname, file), "utf8"));
  let value: string | undefined;
  sheet.walkRules(selector, (rule) => {
    rule.walkDecls(property, (decl) => { value = decl.value; });
  });
  if (!value) throw new Error(`Declaração ausente em ${selector}: ${property}`);
  return value;
}

function blackOverWhite(opacity: number) {
  const channel = Math.round(255 * (1 - opacity)).toString(16).padStart(2, "0");
  return "#" + channel.repeat(3);
}

// Branco é o pior quadro para texto claro sobre uma camada preta translúcida.
function lightestBackdrop(background: string) {
  const stops = [...background.matchAll(/rgb\(0 0 0 \/ ([.\d]+)\)/g)];
  if (!stops.length || background.includes("transparent")) throw new Error("Camada de contraste ausente");
  return blackOverWhite(Math.min(...stops.map((stop) => Number(stop[1]))));
}

describe("contraste dos Reels sobre a mídia do restaurante", () => {
  it("mantém o coração preenchido e os controles reconhecíveis até sobre um quadro branco", () => {
    const surface = lightestBackdrop(declaration("reel-media.css", ".reel-control", "background"));
    const active = declaration("../../../shared/design/tokens.css", "html", "--brand-guava");
    expect(declaration("reel-engagement.css", '.reel-social__like[aria-pressed="true"] svg', "color")).toBe("var(--brand-guava)");
    expect(contrastRatio(active, surface)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio("#ffffff", surface)).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ["reels.css", ".reels-strip__play"],
    ["reels.css", ".reels-viewer__header"],
    ["reels.css", ".reels-viewer__footer"],
    ["reel-media.css", ".reel-media__notice"],
    ["reel-engagement.css", ".reel-social__response"],
  ])("protege texto ou ícone em %s %s", (file, selector) => {
    const background = declaration(file, selector, "background");
    expect(contrastRatio("#ffffff", lightestBackdrop(background))).toBeGreaterThanOrEqual(4.5);
  });
});
