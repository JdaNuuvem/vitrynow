// Smoke dos controles cujo contraste é medido em contraste.mjs.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";

const web = createRequire(new URL("../../../apps/web/package.json", import.meta.url));
const { chromium } = web("playwright-core");
const executablePath = process.env.VITRY_QA_BROWSER || [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome", "/usr/bin/chromium",
].find(existsSync);
assert.ok(executablePath, "Indique o caminho do Chromium em VITRY_QA_BROWSER");

const origin = "http://127.0.0.1:3480";
const browser = await chromium.launch({ headless: true, executablePath });
const results = [];
try {
  for (const [theme, width] of [["light", 1440], ["dark", 390]]) {
    const context = await browser.newContext({
      viewport: { width, height: width === 390 ? 844 : 900 },
      colorScheme: theme, locale: "pt-BR", reducedMotion: "reduce",
    });
    try {
      const session = await context.request.get("http://127.0.0.1:3481/demo/dashboard", { maxRedirects: 0 });
      assert.equal(session.status(), 303);
      await context.addInitScript(t => {
        if (location.origin === "http://127.0.0.1:3480") localStorage.setItem("vitrynow-theme", t);
      }, theme);
      const page = await context.newPage();
      await page.goto(origin + "/dashboard", { waitUntil: "domcontentloaded" });
      await page.getByRole("link", { name: /Novo pedido/ }).first().click();
      await page.waitForURL(origin + "/dashboard/pedidos/novo");
      await page.getByText("Tonkotsu ramen", { exact: true }).first().waitFor();

      await page.goto(origin + "/loja/ramenku?reel=tonkotsu", { waitUntil: "domcontentloaded" });
      const viewer = page.getByRole("dialog", { name: "Pratos em vídeo" });
      const heart = viewer.getByRole("button", { name: "Curtir Tonkotsu ramen" });
      await heart.click();
      assert.equal(await heart.getAttribute("aria-pressed"), "true");
      assert.ok(await heart.locator("svg").evaluate(icon => {
        const style = getComputedStyle(icon);
        return style.fill === style.color && style.fill !== "none";
      }));
      await heart.click();
      assert.equal(await heart.getAttribute("aria-pressed"), "false");
      assert.equal(await heart.locator("svg").evaluate(icon => getComputedStyle(icon).fill), "none");

      await viewer.getByRole("button", { name: "Próximo prato" }).click();
      await viewer.getByRole("heading", { name: "Miso ramen" }).waitFor();
      await viewer.getByRole("button", { name: "Pedir", exact: true }).click();
      await viewer.waitFor({ state: "hidden" });
      await page.getByRole("heading", { name: "Miso ramen", exact: true }).first().waitFor();
      await page.getByRole("button", { name: /^Adicionar ·/ }).waitFor();
      results.push({ tema: theme, largura: width, novoPedido: true, curtir: true,
        descurtir: true, avancarPrato: true, pedirPratoSelecionado: true });
      console.log(theme, width, "— novo pedido, curtir, descurtir, avançar e pedir aprovados");
    } finally { await context.close(); }
  }
} finally { await browser.close(); }

const output = new URL("../../../docs/frontend/evidence/contraste/", import.meta.url);
await mkdir(output, { recursive: true });
await writeFile(new URL("interacoes.json", output), JSON.stringify(results, null, 2) + "\n");
