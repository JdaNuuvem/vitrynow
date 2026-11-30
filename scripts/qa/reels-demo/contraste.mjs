// Rode com a fixture descrita em README.md. VITRY_QA_BROWSER permite indicar o Chrome/Edge.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const requireWeb = createRequire(new URL("../../../apps/web/package.json", import.meta.url));
const { chromium } = requireWeb("playwright-core");
const requireNext = createRequire(requireWeb.resolve("eslint-config-next/package.json"));
const requireA11y = createRequire(requireNext.resolve("eslint-plugin-jsx-a11y/package.json"));
const axeSource = readFileSync(requireA11y.resolve("axe-core/axe.min.js"), "utf8");
const qaDir = fileURLToPath(new URL("../../../docs/frontend/evidence/contraste/", import.meta.url));
const web = "http://127.0.0.1:3480";
const api = "http://127.0.0.1:3481";
const chrome = process.env.VITRY_QA_BROWSER || [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome", "/usr/bin/chromium"
].find(existsSync);
assert(chrome, "Indique o executável do Chromium em VITRY_QA_BROWSER.");
await mkdir(qaDir, { recursive: true });

const summaries = [], failures = [], screenshots = [];
const contrastLimit = { text: 4.5, large: 3, icon: 3 };
function fail(message) { failures.push(message); console.error(message); }
function recordRatio(group, key, ratio, limit) {
  group.ratios[key] = Number(ratio.toFixed(2));
  if (ratio < limit) fail(group.id + " / " + key + " = " + ratio.toFixed(2) + " (mínimo " + limit + ")");
}


async function axe(page, group, area) {
  await page.evaluate(axeSource);
  const findings = await page.evaluate(async selector => {
    const result = await window.axe.run(selector, { runOnly: ["color-contrast"],
      resultTypes: ["violations", "incomplete"] });
    const nodes = category => result[category].flatMap(rule => rule.nodes.map(node => ({
      target: node.target.join(" "), reason: node.any.map(check => check.data?.contrastRatio || check.message).join(", ")
    })));
    return { violations: nodes("violations"), manual: nodes("incomplete").map(n => n.target) };
  }, area);
  group.axe = findings;
  for (const issue of findings.violations) fail(group.id + " / axe " + issue.target + ": " + issue.reason);
}

async function open(page, route, element) {
  await page.goto(web + route, { waitUntil: "domcontentloaded", timeout: 120000 });
  await page.locator(element).first().waitFor({ timeout: 90000 });
  await page.evaluate(() => document.fonts.ready);
}

function group(result, surface) {
  const g = { id: result.id + " / " + surface, ratios: {} };
  result.surfaces.push(g);
  console.log("Medindo",g.id);
  return g;
}

async function capture(page, name) {
  await page.screenshot({ path: path.join(qaDir, name), animations: "disabled" });
  screenshots.push(name);
}

// Obtém as posições e as cores do próprio Chrome. A máscara remove só a tinta do alvo,
// preservando gradientes, bordas, mídia, transparência e dimensões. O PNG vem do compositor.
async function sample(page, group, prefix, def) {
  const targets = await page.evaluate(spec => {
    const canvas = document.createElement("canvas").getContext("2d");
    function rgba(color) {
      canvas.clearRect(0,0,1,1); canvas.fillStyle=color; canvas.fillRect(0,0,1,1);
      return [...canvas.getImageData(0,0,1,1).data];
    }
    return Object.entries(spec).map(([label, [selector, kind]]) => {
      const el = document.querySelector(selector);
      if (!el) throw Error("Alvo ausente: " + selector);
      let box = el.getBoundingClientRect();
      if (!(el instanceof SVGElement) && el.childNodes.length) {
        const range = document.createRange(); range.selectNodeContents(el);
        const rect = range.getBoundingClientRect();
        if (rect.width && rect.height) box=rect;
      }
      let opacity = 1;
      for (let parent = el; parent; parent = parent.parentElement) opacity *= Number(getComputedStyle(parent).opacity);
      const style = getComputedStyle(el), color = rgba(style.color);
      color[3] *= opacity;
      el.dataset.qaContrastInk = "1";
      if (el instanceof SVGElement) el.setAttribute("data-qa-contrast-svg","1");
      return { label, kind, color, box:{ x:box.x, y:box.y, w:box.width, h:box.height } };
    });
  }, def);
  const mask = await page.addStyleTag({ content:
    '[data-qa-contrast-ink], [data-qa-contrast-ink] * { -webkit-text-fill-color:transparent!important; text-shadow:none!important; } [data-qa-contrast-ink] svg, [data-qa-contrast-svg] { visibility:hidden!important; }' });
  let png;
  try { png = (await page.screenshot({ animations:"disabled" })).toString("base64"); }
  finally {
    await mask.evaluate(el => el.remove());
    await page.evaluate(()=>document.querySelectorAll("[data-qa-contrast-ink]").forEach(el=>{
      el.removeAttribute("data-qa-contrast-ink"); el.removeAttribute("data-qa-contrast-svg");
    }));
  }
  const measured = await page.evaluate(async ({ png, targets })=>{
    const image = new Image(); image.src = "data:image/png;base64," + png; await image.decode();
    const canvas=document.createElement("canvas"); canvas.width=image.width; canvas.height=image.height;
    const ctx=canvas.getContext("2d"); ctx.drawImage(image,0,0); const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
    function lum(rgb){return [0.2126,0.7152,0.0722].reduce((sum,coef,i)=>{const c=rgb[i]/255;return sum+coef*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4);},0);}
    return targets.map(({label, kind, color, box})=>{
      let worst=Infinity;
      for (const dx of [.18,.36,.50,.65,.82]) for (const dy of [.3,.5,.7]) {
        const x=Math.floor(box.x+box.w*dx), y=Math.floor(box.y+box.h*dy);
        if(x<0||y<0||x>=canvas.width||y>=canvas.height) continue;
        const offset=(y*canvas.width+x)*4, bg=[pixels[offset],pixels[offset+1],pixels[offset+2]];
        const alpha=color[3]/255, ink=bg.map((v,i)=>color[i]*alpha+v*(1-alpha));
        const [hi,lo]=[lum(ink),lum(bg)].sort((a,b)=>b-a); worst=Math.min(worst,(hi+.05)/(lo+.05));
      }
      if(!Number.isFinite(worst)) throw Error("Alvo fora da área visível: "+label);
      return {label,kind,worst};
    });
  }, {png,targets});
  for (const {label,kind,worst} of measured) recordRatio(group,prefix+label,worst,contrastLimit[kind]);
}

async function focusByKeyboard(page, locator, group, name) {
  await locator.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  const focus = await locator.evaluate(el => {
    const c=getComputedStyle(el);
    return { reached:el===document.activeElement && el.matches(":focus-visible"), outline:c.outlineStyle+" "+c.outlineWidth+" "+c.outlineColor, shadow:c.boxShadow };
  });
  (group.focus ??= {})[name] = focus;
  if (!focus.reached || (focus.outline.startsWith("none") && focus.shadow==="none")) fail(group.id+" / foco invisível: "+name);
  const rect = await locator.boundingBox();
  const viewport = page.viewportSize();
  const x = Math.max(0,Math.floor(rect.x-10)), y = Math.max(0,Math.floor(rect.y-10));
  const clip = {x,y,width:Math.min(viewport.width-x,Math.ceil(rect.x+rect.width+10)-x),
    height:Math.min(viewport.height-y,Math.ceil(rect.y+rect.height+10)-y)};
  const focused = await page.screenshot({clip,animations:"disabled"});
  // Compara o mesmo ponto com e sem o indicador. Isso inclui anéis duplos sobre mídia clara/escura.
  await locator.evaluate(el=>el.setAttribute("data-qa-focus",""));
  const mask = await page.addStyleTag({content:"[data-qa-focus]:focus-visible { outline-color:transparent!important; box-shadow:none!important; }"});
  let baseline;
  try {baseline=await page.screenshot({clip,animations:"disabled"});}
  finally {await mask.evaluate(el=>el.remove()); await locator.evaluate(el=>el.removeAttribute("data-qa-focus"));}
  const ratio=await page.evaluate(async ({encoded,rect})=>{
    const images=await Promise.all(encoded.map(async data=>{
      const img=new Image();img.src="data:image/png;base64,"+data;await img.decode();
      const canvas=document.createElement("canvas");canvas.width=img.width;canvas.height=img.height;
      const ctx=canvas.getContext("2d");ctx.drawImage(img,0,0);return ctx.getImageData(0,0,img.width,img.height);
    }));
    function lum(image,x,y){
      const offset=4*(Math.floor(y)*image.width+Math.floor(x));
      return [.2126,.7152,.0722].reduce((out,k,i)=>{const v=image.data[offset+i]/255;
        return out+k*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4);},0);
    }
    const samples=[];
    for(const side of ["top","bottom","left","right"]){
      // O meio de cada aresta também representa um botão circular.
      let strongest=1;
      for(let offset=-9;offset<=9;offset++){
        let x=rect.x+rect.width/2,y=rect.y+rect.height/2;
        if(side==="top") y=rect.y-offset;
        if(side==="bottom") y=rect.y+rect.height+offset;
        if(side==="left") x=rect.x-offset;
        if(side==="right") x=rect.x+rect.width+offset;
        if(x<0||y<0||x>=images[0].width||y>=images[0].height) continue;
        const values=images.map(img=>lum(img,x,y));
        strongest=Math.max(strongest,(Math.max(...values)+.05)/(Math.min(...values)+.05));
      }
      samples.push(strongest);
    }
    return samples.sort((a,b)=>a-b)[1];
  },{encoded:[focused,baseline].map(b=>b.toString("base64")),rect:{...rect,x:rect.x-x,y:rect.y-y}});
  recordRatio(group,"foco / "+name,ratio,3);
}

async function primary(page, result, route, selector, scope, dashboard) {
  await open(page,route,selector);
  if (dashboard) await page.locator(".inicio .inicio-stat__value").first().waitFor();
  const g=group(result,dashboard?"dashboard":"pedidos");
  const action=page.locator(selector).first();
  await action.scrollIntoViewIfNeeded(); await page.mouse.move(0,0);
  const def={ "Novo pedido":[selector,"text"] };
  if(dashboard) def["Ícone +"]=[selector+" span","icon"];
  await sample(page,g,"normal / ",def);
  await action.hover(); await sample(page,g,"hover / ",def);
  await page.mouse.move(0,0); await focusByKeyboard(page,action,g,"Novo pedido");
  if(dashboard){
    await capture(page,"dashboard-"+result.id+".png");
    await page.evaluate(()=>window.scrollTo(0,0));
    const card=".inicio .inicio-stat:first-child";
    await page.locator(card).scrollIntoViewIfNeeded();
    await sample(page,g,"dados / ",{
      "título":[card+" h2","text"],"valor":[card+" .inicio-stat__value","large"],
      "período":[card+" .inicio-stat__period","text"],"visibilidade":[card+" button svg","icon"]
    });
  }
  await axe(page,g,scope);
}

const slide=".reels-menu__slide:not([aria-hidden=true]) ";
const story=".reels-viewer ";
const activeMedia=".reels-viewer__page[aria-hidden=false] ";
const mediaCases = {
  feed:{
    root:".reels-menu",target:slide+".reel-social__like",order:slide+".reels-menu__add",
    sample:{
      "prato":[slide+"h2","large"],"nota":[slide+".reel-rating","text"],"descrição":[slide+".reels-menu__description","text"],
      "preço":[slide+".reels-menu__price","text"],"comprar":[slide+".reels-menu__add","text"],"detalhes":[slide+".reels-menu__more","text"],
      "compartilhar":[slide+".reel-social button:last-of-type svg","icon"],"som":[slide+".reel-media__controls button:last-child svg","icon"],
      "reproduzir":[slide+".reel-media__controls button:first-child svg","icon"],"curtir":[slide+".reel-social__like svg","icon"]}},
  visualizador:{
    root:".reels-dialog .ui-modal__panel",target:story+".reel-social__like",order:story+".reels-viewer__order",
    sample:{
      "cabeçalho":[story+"h2","text"],"posição":[story+".reels-viewer__count","text"],"prato":[story+"h3","large"],
      "nota":[story+".reel-rating","text"],"descrição":[story+".reels-viewer__info p","text"],"preço":[story+".reels-viewer__price","text"],
      "comprar":[story+".reels-viewer__order","text"],"voltar":[story+"header button svg","icon"],
      "seguinte":[story+"button[aria-label='Próximo prato'] svg","icon"],"compartilhar":[story+".reel-social button:last-of-type svg","icon"],
      "som":[activeMedia+".reel-media__controls button:last-child svg","icon"],
      "reproduzir":[activeMedia+".reel-media__controls button:first-child svg","icon"],"curtir":[story+".reel-social__like svg","icon"]}}
};

async function media(page,result,surface){
  const spec=mediaCases[surface], viewer=surface==="visualizador";
  await open(page,"/loja/ramenku"+(viewer?"?reel=tonkotsu":""),spec.target);
  const g=group(result,surface);
  const heart=page.locator(spec.target), order=page.locator(spec.order);
  if(await heart.getAttribute("aria-pressed")==="false") await heart.click();
  assert.equal(await heart.getAttribute("aria-pressed"), "true", "A curtida deve aparecer como selecionada");
  assert.ok(await heart.locator("svg").evaluate(icon => {
    const style = getComputedStyle(icon);
    return style.fill === style.color && style.fill !== "none";
  }), "O coração selecionado precisa ficar preenchido");
  await page.mouse.move(0,0);
  await focusByKeyboard(page,heart,g,"Curtir");
  await focusByKeyboard(page,order,g,"Comprar");
  await capture(page,surface+"-"+result.id+".png");
  for(const [label,color] of [["claro","white"],["escuro","black"]]){
    const mat=await page.addStyleTag({content:".reel-media::after { content:''; position:absolute; inset:0; z-index:1; background:"+color+"; pointer-events:none; }"});
    try {
      await sample(page,g,label+" / ",spec.sample);
      await focusByKeyboard(page,heart,g,"Curtir, mídia "+label);
    }
    finally {await mat.evaluate(el=>el.remove());}
  }
  await order.hover(); await sample(page,g,"hover / ",{comprar:spec.sample.comprar});
  await axe(page,g,spec.root);
}

async function scenario(browser,width,theme) {
  const result={id:theme+"-"+width,surfaces:[]}; summaries.push(result);
  const viewport={width,height:width===390?844:900};
  const context=await browser.newContext({viewport,deviceScaleFactor:1,colorScheme:theme,locale:"pt-BR",reducedMotion:"reduce"});
  // Emulação por viewport, com ponteiro para testar hover também no layout compacto.
  await context.addInitScript(t=>{
    if (location.origin === "http://127.0.0.1:3480") localStorage.setItem("vitrynow-theme",t);
  },theme);
  await context.routeWebSocket("**/ws/panel", () => {});
  const page=await context.newPage(); page.setDefaultTimeout(30000);
  page.on("pageerror",error=>fail(result.id+" / JS: "+error.message+" ("+new URL(page.url()).pathname+")"));
  page.on("response",resp=>{if(resp.status()>=400)fail(result.id+" / HTTP "+resp.status()+" "+new URL(resp.url()).pathname);});
  try {
    const session=await context.request.get(api+"/demo/painel",{maxRedirects:0}); assert.equal(session.status(),303);
    await primary(page,result,"/dashboard",".inicio a.inicio-primary",".inicio",true);
    await primary(page,result,"/dashboard/pedidos","main a.ds-button--primary[href='/dashboard/pedidos/novo']","main",false);
    await media(page,result,"feed");
    await media(page,result,"visualizador");
    await open(page,"/dashboard/reels",".reels-panel__list .reels-panel__item");
    const admin=group(result,"gestão de Reels");
    await page.locator(".reels-panel__guide").scrollIntoViewIfNeeded();
    await sample(page,admin,"guia / ",{título:[".reels-panel__guide strong","text"],
      formato:[".reels-panel__guide p","text"],dicas:[".reels-panel__guide summary","text"]});
    await focusByKeyboard(page,page.locator(".reels-panel__guide summary"),admin,"Dicas");
    await axe(page,admin,".reels-panel");
    assert.equal(await page.locator("html").getAttribute("data-theme"),theme);
    console.log("Cenário concluído:",result.id);
  } finally {await context.close();}
}

const browser=await chromium.launch({executablePath:chrome,headless:true});
try {
  // Duas larguras simultâneas; cenários de tema separados para manter o uso de memória moderado.
  for(const theme of ["light","dark"]){
    const results=await Promise.allSettled([390,1440].map(width=>scenario(browser,width,theme)));
    for(const r of results) if(r.status==="rejected") fail(r.reason.message);
  }
} finally {
  const report={ data:new Date().toISOString(), navegador:browser.version(), axe:"color-contrast",
    metodo:"WCAG 2.2 AA, axe-core e amostragem de pixels de fundo com a tinta temporariamente removida. A mídia é substituída somente durante a medição pelos extremos branco e preto. Foco verificado com Shift+Tab/Tab; screenshots preservam a mídia real.",
    limites:contrastLimit, ambiente:"Next local, fixture Ramenku e GETs de relatórios/pedidos sintéticos; WebSocket local sem eventos.",
    cenarios:summaries, capturas:screenshots.sort(), falhas:failures };
  await writeFile(path.join(qaDir,"resultados.json"),JSON.stringify(report,null,2)+"\n");
  await browser.close();
}
if(failures.length) process.exitCode=1;
