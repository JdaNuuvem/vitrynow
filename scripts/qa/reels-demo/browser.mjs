import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const requireWeb = createRequire(new URL("../../../apps/web/package.json", import.meta.url));
const {
  chromium
} = requireWeb("playwright-core");
const directory = fileURLToPath(new URL("../../../docs/frontend/evidence/reels-mobile/", import.meta.url));
const viewer = "http://127.0.0.1:3480/loja/ramenku";
const chrome = process.env.VITRY_QA_BROWSER || ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync);
assert.ok(chrome, "Defina VITRY_QA_BROWSER com o executável do Chrome ou Edge");
await mkdir(directory, {
  recursive: true
});
const results = [],
  screenshots = [],
  pageErrors = [],
  requestFailures = [];
const browser = await chromium.launch({
  executablePath: chrome,
  headless: true
});
function completed(label) {
  results.push(label);
  console.log(label);
}
function inspect(page) {
  page.setDefaultTimeout(60000);
  page.setDefaultNavigationTimeout(150000);
  page.on("pageerror", e => pageErrors.push(e.message));
  page.on("response", r => {
    if (r.status() >= 400) requestFailures.push(r.status() + " " + new URL(r.url()).pathname);
  });
}
async function picture(page, name) {
  await page.screenshot({
    path: path.join(directory, name + ".png"),
    animations: "disabled"
  });
  screenshots.push(name + ".png");
}
async function fits(page, width) {
  assert.ok(await page.evaluate(w => document.documentElement.scrollWidth <= w, width), "Rolagem horizontal a " + width + " px");
}
const current = page => page.locator(".reels-menu__slide:not([aria-hidden=true])");
async function slide(page, name) {
  await page.waitForFunction(p => document.querySelector(".reels-menu__slide:not([aria-hidden=true]) h2")?.textContent === p, name);
}
async function playingOnly(page, name) {
  await page.waitForFunction(n => {
    const list = [...document.querySelectorAll("video")].filter(el => !el.paused);
    return list.length === 1 && list[0].getAttribute("aria-label") === "Vídeo de " + n && list[0].videoWidth > 0 && list[0].currentTime > 0.05;
  }, name);
}
const markets = await fetch("http://127.0.0.1:3481/stores/ramenku/reels").then(r => r.json());
const ranged = await fetch("http://127.0.0.1:3480" + markets.reels[0].videoUrl, {
  headers: {
    range: "bytes=0-511"
  }
});
assert.equal(ranged.status, 206);
assert.equal((await ranged.arrayBuffer()).byteLength, 512);
const publicNav = p => p.goto(viewer, {
  waitUntil: "domcontentloaded"
});
try {
  const desktop = await browser.newContext({
    viewport: {
      width: 1440,
      height: 900
    },
    locale: "pt-BR",
    colorScheme: "light"
  });
  const d = await desktop.newPage();
  inspect(d);
  await publicNav(d);
  await slide(d, "Tonkotsu ramen");
  await playingOnly(d, "Tonkotsu ramen");
  await fits(d, 1440);
  await picture(d, "desktop");
  assert.equal(await current(d).locator(".reels-menu__info").evaluate(el => getComputedStyle(el).animationName), "reel-menu-info");
  await current(d).getByRole("button", {
    name: "Pausar vídeo"
  }).click();
  await d.waitForFunction(() => document.querySelector("video").paused);
  await current(d).getByRole("button", {
    name: "Reproduzir vídeo"
  }).click();
  await playingOnly(d, "Tonkotsu ramen");
  await d.getByRole("region", {
    name: "Produtos do cardápio"
  }).focus();
  await d.keyboard.press("ArrowDown");
  await slide(d, "Miso ramen");
  await playingOnly(d, "Miso ramen");
  await current(d).getByRole("button", {
    name: "Ligar o som"
  }).click();
  assert.ok(await d.locator("video").evaluate(v => !v.muted));
  await d.waitForFunction(() => document.querySelector("video").webkitAudioDecodedByteCount > 0);
  await current(d).getByRole("button", {
    name: "Desligar o som"
  }).click();
  await d.getByRole("button", {
    name: "Próximo produto",
    exact: true
  }).click();
  await slide(d, "Shoyu ramen");
  assert.equal(await current(d).getByRole("button", {
    name: "Esgotado Shoyu ramen"
  }).isDisabled(), true);
  assert.equal(await d.locator("video").count(), 0);
  await d.getByRole("navigation", {
    name: "Categorias"
  }).getByRole("button", {
    name: "Acompanhamentos"
  }).click();
  await slide(d, "Gyoza da casa");
  assert.notEqual(await current(d).locator(".reel-artwork").evaluate(el => getComputedStyle(el).animationName), "none");
  await current(d).getByRole("button", {
    name: "Detalhes"
  }).click();
  await d.getByRole("button", {
    name: "Voltar ao cardápio"
  }).first().click();
  await slide(d, "Gyoza da casa");
  await current(d).getByRole("button", {
    name: "Adicionar Gyoza da casa"
  }).click();
  await d.getByRole("button", {
    name: /Ver carrinho: 1 item/
  }).click();
  const cart = d.getByRole("dialog", {
    name: "Seu carrinho"
  });
  await cart.waitFor();
  assert.ok((await cart.innerText()).includes("Gyoza da casa"));
  await d.keyboard.press("Escape");
  await cart.waitFor({
    state: "hidden"
  });
  await slide(d, "Gyoza da casa");
  await d.getByRole("button", {
    name: "Ver em lista"
  }).click();
  const strip = d.getByRole("region", {
    name: "Pratos em vídeo"
  });
  await strip.waitFor();
  await strip.getByRole("button", {
    name: "Ver vídeo: Miso ramen"
  }).click();
  const modal = d.getByRole("dialog", {
    name: "Pratos em vídeo"
  });
  await modal.waitFor();
  await playingOnly(d, "Miso ramen");
  await picture(d, "visualizador");
  await d.keyboard.press("Escape");
  await modal.waitFor({
    state: "hidden"
  });
  await d.getByRole("navigation", {
    name: "Navegação do cardápio"
  }).getByRole("button", {
    name: "Buscar"
  }).click();
  const search = d.getByRole("textbox", {
    name: "Pesquisar no cardápio"
  });
  await search.fill("Gyoza");
  await d.locator(".loja__item-name").filter({
    hasText: "Gyoza da casa"
  }).first().waitFor();
  await d.getByRole("navigation", {
    name: "Navegação do cardápio"
  }).getByRole("button", {
    name: "Cardápio"
  }).click();
  await d.getByRole("button", {
    name: "Ver em Reels"
  }).click();
  await slide(d, "Gyoza da casa");
  completed("Desktop 1440×900: vídeo H.264 ativo único, pausa, retomada, mudo/som, esgotado, navegação por categoria, detalhe, carrinho, lista clássica, busca e visualizador secundário.");
  await desktop.close();
  const phone = await browser.newContext({
    viewport: {
      width: 390,
      height: 844
    },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1,
    locale: "pt-BR"
  });
  const m = await phone.newPage();
  inspect(m);
  await publicNav(m);
  await slide(m, "Tonkotsu ramen");
  await playingOnly(m, "Tonkotsu ramen");
  await fits(m, 390);
  await picture(m, "celular");
  const tracks = await m.locator(".reels-menu__scroller").boundingBox();
  const x = Math.round(tracks.x + tracks.width * .5),
    from = Math.round(tracks.y + tracks.height * .78),
    to = Math.round(tracks.y + tracks.height * .19);
  const cdp = await phone.newCDPSession(m);
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{
      x,
      y: from
    }]
  });
  for (let n = 1; n <= 12; n++) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{
        x,
        y: Math.round(from + (to - from) * n / 12)
      }]
    });
    await new Promise(done => setTimeout(done, 32));
  }
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: []
  });
  await slide(m, "Miso ramen");
  await playingOnly(m, "Miso ramen");
  await current(m).getByRole("button", {
    name: "Adicionar Miso ramen"
  }).click();
  await m.getByRole("button", {
    name: /Ver carrinho: 1 item/
  }).click();
  await m.getByRole("dialog", {
    name: "Seu carrinho"
  }).waitFor();
  assert.equal(await m.locator("video").count(), 0);
  await picture(m, "carrinho");
  await m.keyboard.press("Escape");
  await playingOnly(m, "Miso ramen");
  completed("Celular 390×844: gesto tátil simulando dedo arrastado na vertical mudou para Miso ramen. O vídeo anterior parou, a compra usou o carrinho da loja e a camada do carrinho suspendeu o vídeo.");
  await phone.close();
  const compact = await browser.newContext({
    viewport: {
      width: 320,
      height: 568
    },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1,
    reducedMotion: "reduce"
  });
  const small = await compact.newPage();
  inspect(small);
  await publicNav(small);
  await slide(small, "Tonkotsu ramen");
  await small.locator("video").waitFor({
    state: "attached"
  });
  await small.waitForFunction(() => document.querySelector("video")?.readyState >= 1);
  assert.equal(await current(small).locator(".reels-menu__info").evaluate(el => getComputedStyle(el).animationName), "none");
  assert.ok(await small.locator("video").evaluate(v => v.paused && v.currentTime === 0));
  await fits(small, 320);
  await small.getByRole("button", {
    name: "Reproduzir vídeo"
  }).click();
  await playingOnly(small, "Tonkotsu ramen");
  const cta = current(small).getByRole("button", {
    name: "Adicionar Tonkotsu ramen"
  });
  const b = await cta.boundingBox();
  assert.ok(b && b.x >= 0 && b.x + b.width <= 320.5 && b.y >= 0 && b.y + b.height <= 568.5, "Compra fora do viewport compacto");
  await picture(small, "compacto");
  completed("320×568: compra cabe no viewport. Movimento reduzido deixa o vídeo parado em 0 até a reprodução manual.");
  await compact.close();
  const manager = await browser.newContext({
    viewport: {
      width: 1440,
      height: 900
    }
  });
  const a = await manager.newPage();
  inspect(a);
  await a.goto("http://127.0.0.1:3481/demo/painel", {
    waitUntil: "domcontentloaded"
  });
  await a.waitForFunction(() => document.querySelectorAll(".reels-panel__item").length === 5);
  await a.getByRole("searchbox", {
    name: /Buscar prato/
  }).fill("inexistente-qa");
  await a.getByText(/Nenhum prato/i).first().waitFor();
  await a.getByRole("searchbox", {
    name: /Buscar prato/
  }).fill("miso");
  await a.waitForFunction(() => document.querySelectorAll(".reels-panel__item").length === 1);
  const item = a.locator(".reels-panel__item");
  await item.getByText("Miso ramen", {
    exact: true
  }).waitFor();
  assert.equal(await item.count(), 1);
  await item.getByRole("button", {
    name: "Ver vídeo"
  }).click();
  const preview = a.getByRole("dialog", {
    name: "Miso ramen"
  });
  await preview.waitFor();
  await a.waitForFunction(() => document.querySelector('[role=dialog] video')?.videoWidth > 0);
  await picture(a, "painel");
  await a.keyboard.press("Escape");
  await preview.waitFor({
    state: "hidden"
  });
  await a.setViewportSize({
    width: 390,
    height: 844
  });
  await fits(a, 390);
  const trigger = a.getByRole("button", {
    name: "Menu completo",
    exact: true
  });
  await trigger.click();
  const directoryMenu = a.getByRole("dialog", {
    name: "Todas as páginas"
  });
  await directoryMenu.waitFor();
  await picture(a, "menu-completo-celular");
  await directoryMenu.getByRole("searchbox", {
    name: "Buscar página"
  }).fill("video");
  const link = directoryMenu.getByRole("link", {
    name: "Reels",
    exact: true
  });
  await link.waitFor();
  await link.click();
  await directoryMenu.waitFor({
    state: "hidden"
  });
  await a.getByRole("heading", {
    name: "Reels",
    exact: true
  }).waitFor();
  completed("Menu completo do painel no celular abre Todas as páginas. A busca por video localiza Reels, o toque fecha o menu e deixa a página certa visível.");
  completed("Painel com sessão fictícia OWNER: buscou um prato, conferiu o vídeo e fechou a prévia com Escape.");
  await manager.close();
  const unavailable = await browser.newContext({
    viewport: {
      width: 390,
      height: 844
    },
    isMobile: true,
    hasTouch: true
  });
  const e = await unavailable.newPage();
  e.setDefaultTimeout(30000);
  let release;
  const held = new Promise(done => {
    release = done;
  });
  await e.route("**/stores/ramenku/reels", async route => {
    await held;
    await route.continue();
  });
  await e.route("**/media/stores/**/reels/*.mp4", route => route.fulfill({
    status: 404
  }));
  await publicNav(e);
  await slide(e, "Tonkotsu ramen");
  assert.ok(await current(e).getByRole("button", {
    name: "Adicionar Tonkotsu ramen"
  }).isEnabled());
  await e.waitForFunction(() => document.querySelector(".reels-menu__slide img")?.complete && document.querySelector(".reels-menu__slide img")?.naturalWidth > 0);
  release();
  await current(e).getByText("Vídeo indisponível").waitFor();
  await current(e).getByRole("button", {
    name: "Adicionar Tonkotsu ramen"
  }).click();
  await e.getByRole("button", {
    name: /Ver carrinho: 1 item/
  }).waitFor();
  const unauthorized = await fetch("http://127.0.0.1:3481/api/reels");
  assert.equal(unauthorized.status, 401);
  completed("Carga parcial e falha controladas: foto e CTA seguem disponíveis durante a consulta e com o MP4 ausente. A busca sem resultado recupera a listagem e a API da fixture exige sessão de demonstração para o painel.");
  await unavailable.close();
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(requestFailures, []);
} finally {
  await browser.close();
  await writeFile(path.join(directory, "navegador.json"), JSON.stringify({
    results,
    screenshots,
    pageErrors,
    requestFailures
  }, null, 2) + "\n");
}
