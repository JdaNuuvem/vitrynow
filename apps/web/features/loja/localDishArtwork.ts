// Na demonstração o destaque tem um recorte próprio. A galeria continua usando a foto do catálogo.
const ramenkuCutouts: Readonly<Record<string, string>> = {
  "/local-ramenku/tonkotsu.webp": "/local-ramenku/tonkotsu-hero.png",
  "/local-ramenku/miso.webp": "/local-ramenku/miso-hero.png",
};

export function localDishCutouts(slug: string) {
  return process.env.NEXT_PUBLIC_LOCAL_RAMENKU === "1" && slug === "ramenku" ? ramenkuCutouts : undefined;
}
