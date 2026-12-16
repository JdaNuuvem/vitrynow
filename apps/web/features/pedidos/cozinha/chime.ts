// Aviso sonoro do modo cozinha: dois bipes curtos gerados no navegador (sem arquivo de áudio). O navegador só libera som depois
// de um toque na página; `unlockChime` é chamado no toque do botão de som para a cozinha já ficar pronta para tocar.
type Ctx = AudioContext;
let ctx: Ctx | null = null;

function context(): Ctx | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    ctx ??= new Ctor();
  } catch {
    return null;
  }
  return ctx;
}

export function unlockChime(): void {
  void context()?.resume().catch(() => undefined);
}

export function playChime(): void {
  const audio = context();
  if (!audio) return;
  void audio.resume().catch(() => undefined);
  const start = audio.currentTime;
  for (const [offset, frequency] of [[0, 880], [0.22, 1175]] as const) {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = "sine";
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start + offset);
    gain.gain.exponentialRampToValueAtTime(0.35, start + offset + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.18);
    osc.connect(gain).connect(audio.destination);
    osc.start(start + offset);
    osc.stop(start + offset + 0.2);
  }
}

export const CHIME_PREF_KEY = "vitrynow.cozinha.som";

/** Pedidos que chegaram à cozinha desde a última carga. A 1ª carga só registra (abrir a tela não apita) e quem já passou por
 *  aqui não apita de novo (um "Desfazer" que devolve o pedido à fila não é pedido novo). */
export function newArrivals(known: Set<string> | null, ids: string[]): { known: Set<string>; arrived: string[] } {
  if (known === null) return { known: new Set(ids), arrived: [] };
  const arrived = ids.filter((id) => !known.has(id));
  return { known: new Set([...known, ...arrived]), arrived };
}
