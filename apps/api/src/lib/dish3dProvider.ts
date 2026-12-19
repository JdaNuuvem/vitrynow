import { randomUUID } from "node:crypto";
import { dish3dEnabled } from "./dish3dSwitch";

// PRATO 3D: contrato do provedor de "fotos -> modelo 3D". O resto do sistema só conhece esta interface;
// trocar de provedor (Rodin, TRELLIS, Tripo, Meshy) é trocar a implementação, sem mexer em rota nem tela.
// Configuração: DISH3D_PROVIDER=fake|fal (sem valor = recurso indisponível, fail-closed) e FAL_KEY para o fal.

export type Dish3dPhoto = { bytes: Buffer; mime: "image/jpeg" | "image/png" | "image/webp" };

export type Dish3dStatusResult =
  | { state: "running" }
  | { state: "done"; modelUrl: string }
  | { state: "failed"; error: string };

/** O que foi pedido ao provedor: endpoint exato, parâmetros (sem as fotos) e custo, para rastrear versão e gasto de cada geração. */
export type Dish3dSubmitResult = { requestId: string; endpoint: string; params: Record<string, unknown>; costUsdCents: number };

export interface Dish3dProvider {
  readonly name: string;
  /** Quantas vezes o preço base em créditos esta configuração custa (ex.: HighPack do Rodin = 3x). */
  readonly creditMultiplier: number;
  submit(photos: Dish3dPhoto[]): Promise<Dish3dSubmitResult>;
  status(requestId: string): Promise<Dish3dStatusResult>;
  /** Baixa o GLB do resultado (limite de tamanho aplicado pelo chamador). */
  download(url: string, maxBytes: number): Promise<Buffer>;
  /** Pede ao provedor para parar uma geração abandonada (melhor esforço: erro é ignorado pelo chamador). */
  cancel(requestId: string): Promise<void>;
}

export class Dish3dProviderError extends Error {
  constructor(readonly code: string, message?: string, readonly httpStatus?: number) {
    super(message ?? code);
  }
}

/** Erros do provedor que não passam com o tempo: a geração termina na hora, com o motivo real (não espera o prazo de 1 h). */
export const DISH3D_DEFINITIVE_ERRORS = new Set(["PROVIDER_AUTH", "PROVIDER_NO_BALANCE", "MODEL_TOO_LARGE"]);

// GLB mínimo válido (cabeçalho glTF binário + chunk JSON) para o Fake: o visualizador abre um modelo vazio.
export function minimalGlb(): Buffer {
  const json = Buffer.from(JSON.stringify({ asset: { version: "2.0", generator: "vitry-fake" }, scenes: [{ nodes: [] }], scene: 0 }));
  const pad = (4 - (json.length % 4)) % 4;
  const jsonChunk = Buffer.concat([json, Buffer.alloc(pad, 0x20)]);
  const header = Buffer.alloc(12);
  header.write("glTF", 0, "ascii");
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonChunk.length, 8);
  const chunkHeader = Buffer.alloc(8);
  chunkHeader.writeUInt32LE(jsonChunk.length, 0);
  chunkHeader.write("JSON", 4, "ascii");
  return Buffer.concat([header, chunkHeader, jsonChunk]);
}

/**
 * Caixa de teste (o fake devolve isto): uma malha de verdade, numa escala ARBITRÁRIA como a do Rodin (2 x 0,8 x 1,6 unidades),
 * para o fluxo de tamanho real ter o que medir. Só posições + índices (sem textura).
 */
export function fakeBoxGlb(): Buffer {
  const [x, y, z] = [1, 0.8, 0.8];
  const v = [[-x, 0, -z], [x, 0, -z], [x, y, -z], [-x, y, -z], [-x, 0, z], [x, 0, z], [x, y, z], [-x, y, z]];
  const positions = Buffer.alloc(v.length * 12);
  v.forEach((p, i) => p.forEach((c, k) => positions.writeFloatLE(c, i * 12 + k * 4)));
  const faces = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2, 0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5];
  const indices = Buffer.alloc(faces.length * 2);
  faces.forEach((f, i) => indices.writeUInt16LE(f, i * 2));
  const bin = Buffer.concat([positions, indices, Buffer.alloc((4 - ((positions.length + indices.length) % 4)) % 4)]);
  const json = Buffer.from(JSON.stringify({
    asset: { version: "2.0", generator: "vitry-fake" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: positions.length, target: 34962 }, { buffer: 0, byteOffset: positions.length, byteLength: indices.length, target: 34963 }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: v.length, type: "VEC3", min: [-x, 0, -z], max: [x, y, z] },
      { bufferView: 1, componentType: 5123, count: faces.length, type: "SCALAR" },
    ],
  }));
  const jsonChunk = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
  const header = Buffer.alloc(12);
  header.write("glTF", 0, "ascii");
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonChunk.length + 8 + bin.length, 8);
  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonChunk.length, 0);
  jsonHeader.write("JSON", 4, "ascii");
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(bin.length, 0);
  binHeader.write("BIN\0", 4, "ascii");
  return Buffer.concat([header, jsonHeader, jsonChunk, binHeader, bin]);
}

export function isGlb(buf: Buffer): boolean {
  return buf.length >= 12 && buf.toString("ascii", 0, 4) === "glTF" && buf.readUInt32LE(4) === 2;
}

/** Fake: conclui na primeira consulta (ou falha, se a requisição foi marcada). Sem rede, sem custo. */
export class FakeDish3dProvider implements Dish3dProvider {
  readonly name = "fake";
  creditMultiplier = 1;
  readonly submitted: Dish3dPhoto[][] = [];
  readonly cancelled: string[] = [];
  failNext = false;
  /** Próxima consulta de status lança este erro (simula pane do provedor na consulta). */
  statusError: Dish3dProviderError | Error | null = null;
  private failed = new Set<string>();

  async submit(photos: Dish3dPhoto[]) {
    this.submitted.push(photos);
    const requestId = `fake-${randomUUID()}`;
    if (this.failNext) {
      this.failed.add(requestId);
      this.failNext = false;
    }
    return { requestId, endpoint: "fake/box", params: { photos: photos.length }, costUsdCents: 0 };
  }

  async cancel(requestId: string) {
    this.cancelled.push(requestId);
  }

  async status(requestId: string): Promise<Dish3dStatusResult> {
    if (this.statusError) {
      const error = this.statusError;
      this.statusError = null;
      throw error;
    }
    if (this.failed.has(requestId)) return { state: "failed", error: "PROVIDER_FAILED" };
    return { state: "done", modelUrl: `fake://${requestId}.glb` };
  }

  async download(_url: string, _maxBytes: number) {
    return fakeBoxGlb();
  }
}

// Qualidade do Rodin por configuração (todas as opções custam o mesmo, US$ 0,40; só o HighPack custa 3x):
// - DISH3D_MODEL: gen2 (padrão: Rodin Gen-2, geometria e textura mais fiéis) | gen1 (o Rodin anterior);
// - DISH3D_MESH (Gen-2): tamanho da malha. Padrão "150K Triangle": detalhe de sobra para um prato e leve no celular/AR
//   (o "500K Triangle" do fal gera arquivo pesado demais para abrir na câmera em 4G);
// - DISH3D_QUALITY (Gen-1): high (padrão) | medium | low | extra-low;
// - DISH3D_HIGHPACK=true: texturas 4K.
export const RODIN_MODELS = ["gen2", "gen1"] as const;
export type RodinModel = (typeof RODIN_MODELS)[number];
export const RODIN_QUALITIES = ["high", "medium", "low", "extra-low"] as const;
export type RodinQuality = (typeof RODIN_QUALITIES)[number];
export const RODIN_MESHES = ["4K Quad", "8K Quad", "18K Quad", "50K Quad", "2K Triangle", "20K Triangle", "150K Triangle", "500K Triangle"] as const;
export type RodinMesh = (typeof RODIN_MESHES)[number];
export type RodinOptions = { model: RodinModel; quality: RodinQuality; mesh: RodinMesh; highPack: boolean };
const pick = <T extends string>(list: readonly T[], value: string | undefined, fallback: T): T => (value && (list as readonly string[]).includes(value) ? (value as T) : fallback);
export function rodinOptions(env: NodeJS.ProcessEnv = process.env): RodinOptions {
  return {
    model: pick(RODIN_MODELS, env.DISH3D_MODEL, "gen2"),
    quality: pick(RODIN_QUALITIES, env.DISH3D_QUALITY, "high"),
    mesh: pick(RODIN_MESHES, env.DISH3D_MESH, "150K Triangle"),
    highPack: env.DISH3D_HIGHPACK === "true",
  };
}

const FAL_QUEUE = "https://queue.fal.run";
// Upload de arquivos para o CDN do fal (o mesmo do cliente oficial @fal-ai/client: initiate + PUT). Configurável por FAL_REST_URL.
const FAL_REST = "https://rest.alpha.fal.ai";
const RODIN_BASE_USD_CENTS = 40; // US$ 0,40 por geração (Gen-1 e Gen-2); HighPack = 3x
const SUBMIT_TIMEOUT_MS = 60_000;
const FAL_ENDPOINT: Record<RodinModel, string> = { gen2: "fal-ai/hyper3d/rodin/v2", gen1: "fal-ai/hyper3d/rodin" };
const FAL_APP = "fal-ai/hyper3d"; // as URLs de status/resultado usam só dono/app (vale para as duas gerações)
const TIMEOUT_MS = 30_000;
// Gen-2 aceita uma descrição junto das fotos (sem ela, a IA inventa uma). Dizer que é comida servida num prato evita
// que ela "feche" o prato como objeto sólido ou troque a comida por plástico.
const GEN2_PROMPT = "A real plate of food as served in a restaurant, photorealistic, accurate food textures and colors, the dish and its contents only, no table, no background.";

/** Rodin (Hyper3D) pela fila HTTP do fal.ai. Várias fotos do MESMO prato viram um modelo só. */
export class FalRodinProvider implements Dish3dProvider {
  readonly name = "fal-rodin";
  readonly creditMultiplier: number;
  constructor(
    private readonly key: string,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly options: RodinOptions = rodinOptions(),
    private readonly restUrl: string = process.env.FAL_REST_URL || FAL_REST,
  ) {
    this.creditMultiplier = options.highPack ? 3 : 1;
  }

  private async call(url: string, init: RequestInit = {}, timeoutMs = TIMEOUT_MS) {
    const res = await this.fetchImpl(url, {
      ...init,
      headers: { Authorization: `Key ${this.key}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status === 401 || res.status === 403) {
      // a fal.ai devolve 403 "User is locked. Reason: Exhausted balance" quando a conta fica sem saldo: não é chave errada
      const detail = await res.text().catch(() => "");
      throw new Dish3dProviderError(/balance/i.test(detail) ? "PROVIDER_NO_BALANCE" : "PROVIDER_AUTH");
    }
    if (res.status === 402) throw new Dish3dProviderError("PROVIDER_NO_BALANCE");
    if (res.status === 429) throw new Dish3dProviderError("PROVIDER_BUSY");
    if (!res.ok) throw new Dish3dProviderError("PROVIDER_HTTP", `fal ${res.status}`, res.status);
    return res.json() as Promise<Record<string, unknown>>;
  }

  /**
   * Sobe a foto para o CDN do fal e devolve a URL (o pedido de geração fica com poucos KB, em vez de ~8 MB de base64).
   * Os arquivos expiram em 7 dias. Se o upload falhar, devolve null e o chamador manda a foto como data URI (como antes).
   */
  async uploadPhoto(photo: Dish3dPhoto): Promise<string | null> {
    try {
      const ext = photo.mime.split("/")[1];
      const init = await this.call(`${this.restUrl.replace(/\/+$/, "")}/storage/upload/initiate?storage_type=fal-cdn-v3`, {
        method: "POST",
        body: JSON.stringify({ content_type: photo.mime, file_name: `prato-${randomUUID()}.${ext}` }),
        headers: { "X-Fal-Object-Lifecycle": JSON.stringify({ expiration_duration_seconds: 7 * 24 * 3600 }) },
      });
      const uploadUrl = init.upload_url;
      const fileUrl = init.file_url;
      if (typeof uploadUrl !== "string" || typeof fileUrl !== "string" || !uploadUrl.startsWith("https://") || !fileUrl.startsWith("https://")) return null;
      const put = await this.fetchImpl(uploadUrl, { method: "PUT", body: new Uint8Array(photo.bytes), headers: { "Content-Type": photo.mime }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      return put.ok ? fileUrl : null;
    } catch {
      return null;
    }
  }

  /** Corpo do pedido de cada geração do Rodin (os parâmetros são diferentes entre elas). As fotos chegam como URL ou data URI. */
  requestBody(imageUrls: string[]): Record<string, unknown> {
    const common = {
      input_image_urls: imageUrls,
      geometry_file_format: "glb",
      material: "PBR", // o visualizador e o AR usam PBR; "All" do Gen-2 mandaria arquivos a mais
      ...(this.options.highPack ? { addons: "HighPack" } : {}), // texturas 4K: 3x o preço
    };
    if (this.options.model === "gen1") return { ...common, condition_mode: "concat", quality: this.options.quality, tier: "Regular" };
    return { ...common, prompt: GEN2_PROMPT, quality_mesh_option: this.options.mesh };
  }

  async submit(photos: Dish3dPhoto[]): Promise<Dish3dSubmitResult> {
    const uploaded = await Promise.all(photos.map((p) => this.uploadPhoto(p)));
    const imageUrls = photos.map((p, i) => uploaded[i] ?? `data:${p.mime};base64,${p.bytes.toString("base64")}`);
    const fallbacks = uploaded.filter((u) => u === null).length;
    if (fallbacks > 0) console.warn(`[dish3d] upload para o CDN do fal falhou em ${fallbacks} de ${photos.length} fotos; enviando como data URI`);
    const body = this.requestBody(imageUrls);
    const endpoint = FAL_ENDPOINT[this.options.model];
    const data = await this.call(`${FAL_QUEUE}/${endpoint}`, {
      method: "POST",
      body: JSON.stringify(body),
      // o arquivo gerado fica 7 dias no CDN do fal; nós copiamos para o nosso armazenamento antes disso
      headers: { "X-Fal-Object-Lifecycle-Preference": JSON.stringify({ expiration_duration_seconds: 7 * 24 * 3600 }) },
    }, SUBMIT_TIMEOUT_MS);
    const requestId = data.request_id;
    if (typeof requestId !== "string" || !/^[\w-]{1,100}$/.test(requestId)) throw new Dish3dProviderError("PROVIDER_BAD_RESPONSE");
    // registro: tudo menos as fotos (URLs temporárias ou base64)
    const { input_image_urls: _urls, ...params } = body;
    return { requestId, endpoint, params: { ...params, photos: photos.length, photosAsDataUri: fallbacks }, costUsdCents: RODIN_BASE_USD_CENTS * this.creditMultiplier };
  }

  async cancel(requestId: string) {
    await this.call(`${FAL_QUEUE}/${FAL_APP}/requests/${encodeURIComponent(requestId)}/cancel`, { method: "PUT" });
  }

  async status(requestId: string): Promise<Dish3dStatusResult> {
    const s = await this.call(`${FAL_QUEUE}/${FAL_APP}/requests/${encodeURIComponent(requestId)}/status`);
    if (s.status === "IN_QUEUE" || s.status === "IN_PROGRESS") return { state: "running" };
    if (s.status !== "COMPLETED") return { state: "failed", error: "PROVIDER_BAD_RESPONSE" };
    if (s.error) return { state: "failed", error: "PROVIDER_FAILED" };
    let result: Record<string, unknown>;
    try {
      result = await this.call(`${FAL_QUEUE}/${FAL_APP}/requests/${encodeURIComponent(requestId)}`);
    } catch (error) {
      // terminou com erro no fal: o resultado responde 4xx (ex.: 422 fotos recusadas). Não é passageiro; 408/429/5xx são.
      const status = error instanceof Dish3dProviderError ? error.httpStatus : undefined;
      if (error instanceof Dish3dProviderError && error.code === "PROVIDER_HTTP" && status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
        return { state: "failed", error: "PROVIDER_FAILED" };
      }
      throw error;
    }
    const url = (result.model_mesh as { url?: unknown } | undefined)?.url;
    if (typeof url !== "string" || !url.startsWith("https://")) return { state: "failed", error: "PROVIDER_BAD_RESPONSE" };
    return { state: "done", modelUrl: url };
  }

  async download(url: string, maxBytes: number) {
    const host = new URL(url).hostname;
    // só baixa do CDN do fal (evita SSRF caso a resposta venha adulterada)
    if (!/(^|\.)fal\.media$/.test(host) && !/(^|\.)fal\.run$/.test(host)) throw new Dish3dProviderError("PROVIDER_BAD_RESPONSE");
    const res = await this.fetchImpl(url, { signal: AbortSignal.timeout(120_000) });
    if (!res.ok) throw new Dish3dProviderError("PROVIDER_HTTP", `download ${res.status}`);
    const len = Number(res.headers.get("content-length") ?? 0);
    if (len > maxBytes) throw new Dish3dProviderError("MODEL_TOO_LARGE");
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) throw new Dish3dProviderError("MODEL_TOO_LARGE");
    return buf;
  }
}

let override: Dish3dProvider | null | undefined;

/** Provedor configurado, ou null quando o recurso está desligado neste ambiente. */
export function getDish3dProvider(env: NodeJS.ProcessEnv = process.env): Dish3dProvider | null {
  if (!dish3dEnabled()) return null; // stand-by (DISH3D_ENABLED): nem o job consulta o provedor
  if (override !== undefined) return override;
  const kind = env.DISH3D_PROVIDER;
  if (kind === "fake") return (override = new FakeDish3dProvider());
  if (kind === "fal") {
    if (!env.FAL_KEY) return null;
    return (override = new FalRodinProvider(env.FAL_KEY));
  }
  return null;
}

export function setDish3dProvider(provider: Dish3dProvider | null | undefined): void {
  override = provider;
}

/**
 * Créditos por geração (1 crédito = R$ 0,01 vendido pela plataforma; Rodin custa US$ 0,40). DISH3D_CREDITS é o preço da
 * configuração BÁSICA; o provedor multiplica pelo custo da dele (HighPack = 3x), para nunca vender abaixo do custo.
 */
export function dish3dCredits(env: NodeJS.ProcessEnv = process.env, provider: Pick<Dish3dProvider, "creditMultiplier"> | null = getDish3dProvider(env)): number {
  const n = Number(env.DISH3D_CREDITS ?? 300);
  const base = Number.isInteger(n) && n >= 0 && n <= 100_000 ? n : 300;
  return base * (provider?.creditMultiplier ?? 1);
}

export const DISH3D_MAX_MODEL_BYTES = 40 * 1024 * 1024;
export const DISH3D_TIMEOUT_MS = 60 * 60 * 1000; // desiste depois de 1 h
