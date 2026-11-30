// Execute com a demonstração local em execução. A API de leitura fornece os dados fictícios.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const web = createRequire(new URL("../../../apps/web/package.json", import.meta.url));
const { chromium } = web("playwright-core");
const eslint = createRequire(web.resolve("eslint-config-next/package.json"));
const axe = createRequire(eslint.resolve("eslint-plugin-jsx-a11y/package.json")).resolve("axe-core/axe.min.js");
const chrome = process.env.VITRY_QA_BROWSER || [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/google-chrome", "/usr/bin/chromium",
].find(existsSync);
assert.ok(chrome, "Defina VITRY_QA_BROWSER com o caminho do Chromium");

// Cada marcador confirma que o conteúdo avaliado terminou de carregar.
const routes = [
  ["pedidos", "Tonkotsu ramen"], ["pedidos/novo", "Tonkotsu ramen"],
  ["pedidos/historico", "Nenhum pedido encontrado"], ["catalogo", "Tonkotsu ramen"],
  ["caixa", "Abrir caixa"], ["mesas", "Mesa de teste"], ["reels", "Tonkotsu ramen"],
];
const browser = await chromium.launch({ headless: true, executablePath: chrome });
const results = [];
try {
  for (const theme of ["light", "dark"]) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme, locale: "pt-BR", reducedMotion: "reduce" });
    await context.addInitScript(value => localStorage.setItem("vitrynow-theme", value), theme);
    await context.request.get("http://127.0.0.1:3481/demo/painel", { maxRedirects: 0 });
    for (const [route, marker] of routes) {
      const page = await context.newPage();
      const pageErrors = [];
      page.on("pageerror", err => pageErrors.push(err.message));
      const result = { theme, route, pageErrors };
      try {
        await page.goto("http://127.0.0.1:3480/dashboard/" + route, { waitUntil: "domcontentloaded", timeout: 150000 });
        await page.getByText(marker, { exact: false }).first().waitFor({ state: "attached", timeout: 20000 });
        await page.waitForFunction(t => document.documentElement.dataset.theme === t, theme);
        await page.evaluate(() => document.fonts.ready);
        await page.addScriptTag({ path: axe });
        const scan = await page.evaluate(() => window.axe.run(document.querySelector("main"), { runOnly: ["color-contrast"] }));
        const compact = nodes => nodes.map(node => ({ target: node.target, message: node.failureSummary }));
        result.evaluated = scan.passes.flatMap(item => item.nodes).length;
        result.failures = scan.violations.flatMap(item => compact(item.nodes));
        result.manual = scan.incomplete.flatMap(item => item.nodes.map(node => node.target));
      } catch (error) {
        result.error = String(error).split("\n")[0];
      } finally {
        results.push(result);
        console.log(theme, route, result.error || (result.failures.length + " falhas; " + result.evaluated + " elementos aprovados"));
        await page.close();
      }
    }
    await context.close();
  }
} finally { await browser.close(); }
const output = new URL("../../../docs/frontend/evidence/contraste/", import.meta.url);
await mkdir(output, { recursive: true });
await writeFile(fileURLToPath(new URL("painel-rotas.json", output)), JSON.stringify(results, null, 2) + "\n");
assert.ok(results.every(r => !r.error && !r.pageErrors.length && r.evaluated > 0 && !r.failures.length), "Verifique as falhas e erros em painel-rotas.json");
