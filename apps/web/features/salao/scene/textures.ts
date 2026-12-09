import { CanvasTexture, Color, RepeatWrapping, SRGBColorSpace } from "three";
import { MATERIALS } from "./palette";

// SALÃO 3D — texturas desenhadas no navegador (nada é baixado). Sorteio com semente fixa: o piso sai igual a cada visita.

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

/** Piso de tábuas corridas. Um quadro de textura = 2 m × 2 m (12 tábuas de ~17 cm). */
export const FLOOR_TILE_METERS = 2;

export function woodFloorTexture(): CanvasTexture {
  const size = 1024;
  const rows = 12;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  const texture = new CanvasTexture(canvas);
  if (!ctx) return texture;
  const rand = seeded(7);
  const base = new Color(MATERIALS.floor);
  const rowH = size / rows;
  const plank = (x: number, y: number, len: number, tone: Color, grain: number[]) => {
    ctx.fillStyle = `#${tone.getHexString()}`;
    ctx.fillRect(x, y, len, rowH);
    // veios da madeira: linhas finas e onduladas, quase transparentes
    ctx.strokeStyle = `#${tone.clone().offsetHSL(0, 0, -0.08).getHexString()}`;
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = 1;
    for (let g = 0; g < grain.length; g += 2) {
      ctx.beginPath();
      for (let gx = 0; gx <= len; gx += 16) ctx.lineTo(x + gx, y + grain[g] + Math.sin(gx / 60 + grain[g + 1]) * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = MATERIALS.floorGap;
    ctx.fillRect(x + len - 2, y, 2, rowH); // emenda da tábua
  };
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    // emendas desencontradas entre fileiras; cada tábua é desenhada também deslocada de uma volta (x - size),
    // então a fileira fecha sem costura quando a textura se repete
    let x = rand() * size;
    const end = x + size;
    while (x < end) {
      const len = Math.min(size * (0.45 + rand() * 0.55), end - x);
      const tone = base.clone().offsetHSL((rand() - 0.5) * 0.012, (rand() - 0.5) * 0.05, (rand() - 0.5) * 0.05);
      const grain = Array.from({ length: 5 }, () => [6 + rand() * (rowH - 12), rand() * Math.PI * 2]).flat();
      plank(x, y, len, tone, grain);
      plank(x - size, y, len, tone, grain);
      x += len;
    }
    ctx.fillStyle = MATERIALS.floorGap;
    ctx.fillRect(0, y, size, 2); // fresta entre fileiras
  }
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/** Disco com borda esfumada (brilho do status embaixo da mesa). Branco: a cor vem do material. */
export function softDiscTexture(): CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, "rgba(255,255,255,0.9)");
    g.addColorStop(0.6, "rgba(255,255,255,0.45)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  return new CanvasTexture(canvas);
}

function makeCanvas(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return { canvas, ctx: canvas.getContext("2d") };
}

/** Vidro da janela à noite: céu escuro em cima, brilho quente da rua embaixo e algumas luzes desfocadas da cidade. */
export function nightWindowTexture(): CanvasTexture {
  const { canvas, ctx } = makeCanvas(128, 256);
  if (ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, MATERIALS.windowNight);
    g.addColorStop(0.65, `#${new Color(MATERIALS.windowNight).lerp(new Color(MATERIALS.windowWarm), 0.35).getHexString()}`);
    g.addColorStop(1, MATERIALS.windowWarm);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 256);
    const rand = seeded(11);
    for (let i = 0; i < 18; i++) {
      const x = rand() * 128;
      const y = 120 + rand() * 120;
      const r = 3 + rand() * 7;
      const dot = ctx.createRadialGradient(x, y, 0, x, y, r);
      dot.addColorStop(0, "rgba(255,226,170,0.55)");
      dot.addColorStop(1, "rgba(255,226,170,0)");
      ctx.fillStyle = dot;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // reflexo diagonal no vidro
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    ctx.beginPath();
    ctx.moveTo(20, 0); ctx.lineTo(60, 0); ctx.lineTo(0, 120); ctx.lineTo(0, 40);
    ctx.fill();
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** Quadro abstrato (formas orgânicas em tons quentes). A semente muda a composição: cada quadro sai diferente. */
export function artTexture(seed: number): CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 320);
  if (ctx) {
    const rand = seeded(seed);
    const hue = 15 + rand() * 30;
    ctx.fillStyle = `hsl(${hue}, 30%, 88%)`;
    ctx.fillRect(0, 0, 256, 320);
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = `hsla(${(hue + i * 37 + rand() * 40) % 360}, ${35 + rand() * 30}%, ${35 + rand() * 30}%, 0.85)`;
      ctx.beginPath();
      ctx.ellipse(40 + rand() * 176, 40 + rand() * 240, 30 + rand() * 70, 25 + rand() * 60, rand() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = "rgba(40,28,20,0.7)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let x = 0; x <= 256; x += 8) ctx.lineTo(x, 200 + Math.sin(x / 30 + seed) * 30);
    ctx.stroke();
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** Lambri de madeira: réguas verticais com frisos. Um quadro = 1,2 m de parede. */
export const WAINSCOT_TILE_METERS = 1.2;

export function wainscotTexture(): CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 128);
  if (ctx) {
    const base = new Color(MATERIALS.wainscot);
    const rand = seeded(3);
    const boards = 8;
    for (let i = 0; i < boards; i++) {
      ctx.fillStyle = `#${base.clone().offsetHSL(0, 0, (rand() - 0.5) * 0.05).getHexString()}`;
      ctx.fillRect((i * 256) / boards, 0, 256 / boards, 128);
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.fillRect((i * 256) / boards, 0, 2, 128);
      ctx.fillStyle = "rgba(255,255,255,0.06)";
      ctx.fillRect((i * 256) / boards + 2, 0, 1, 128);
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** Faixa vertical que some de cima para baixo (luz de sanca lavando a parede). Branca: a cor vem do material. */
export function fadeTexture(): CanvasTexture {
  const { canvas, ctx } = makeCanvas(4, 128);
  if (ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, "rgba(255,255,255,0.9)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 4, 128);
  }
  return new CanvasTexture(canvas);
}
