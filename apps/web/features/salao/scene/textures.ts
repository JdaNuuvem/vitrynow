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
