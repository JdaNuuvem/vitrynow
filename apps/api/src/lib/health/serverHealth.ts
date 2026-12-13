import { monitorEventLoopDelay, type IntervalHistogram } from "node:perf_hooks";
import { getHeapStatistics } from "node:v8";

// SAÚDE DA PLATAFORMA — o processo da API: atraso do event loop e CPU medidos em janelas de 1 min (o retrato é o do último minuto fechado),
// memória e tempo no ar lidos na hora. Começa quando o plugin de métricas sobe e para no `onClose` (o intervalo é `unref`: não segura o processo).

export type ProcessHealth = {
  uptimeSeconds: number;
  version: string | null;
  node: string;
  memory: { rssMb: number; heapUsedMb: number; heapLimitMb: number; heapPercent: number };
  eventLoop: { p50Ms: number | null; p99Ms: number | null; maxMs: number | null; measuredAt: string | null };
  cpuPercent: number | null; // % de UM núcleo no último minuto
};

const MB = 1024 * 1024;
const round1 = (n: number) => Math.round(n * 10) / 10;

let histogram: IntervalHistogram | null = null;
let timer: NodeJS.Timeout | null = null;
let lastCpu = process.cpuUsage();
let lastCpuAt = Date.now();
let lastMinute: { p50Ms: number; p99Ms: number; maxMs: number; cpuPercent: number; at: string } | null = null;

function closeMinute() {
  if (!histogram) return;
  const now = Date.now();
  const cpu = process.cpuUsage(lastCpu);
  const elapsedMs = Math.max(1, now - lastCpuAt);
  lastMinute = {
    p50Ms: round1(histogram.percentile(50) / 1e6),
    p99Ms: round1(histogram.percentile(99) / 1e6),
    maxMs: round1(histogram.max / 1e6),
    cpuPercent: round1(((cpu.user + cpu.system) / 1000 / elapsedMs) * 100),
    at: new Date(now).toISOString(),
  };
  histogram.reset();
  lastCpu = process.cpuUsage();
  lastCpuAt = now;
}

export function startProcessMonitor(intervalMs = 60_000): void {
  if (histogram) return;
  histogram = monitorEventLoopDelay({ resolution: 20 });
  histogram.enable();
  lastCpu = process.cpuUsage();
  lastCpuAt = Date.now();
  timer = setInterval(closeMinute, intervalMs);
  timer.unref();
}

export function stopProcessMonitor(): void {
  if (timer) clearInterval(timer);
  histogram?.disable();
  timer = null;
  histogram = null;
}

export function processHealth(): ProcessHealth {
  const memory = process.memoryUsage();
  const heapLimit = getHeapStatistics().heap_size_limit;
  return {
    uptimeSeconds: Math.round(process.uptime()),
    version: process.env.APP_VERSION?.trim() || null,
    node: process.version,
    memory: {
      rssMb: Math.round(memory.rss / MB),
      heapUsedMb: Math.round(memory.heapUsed / MB),
      heapLimitMb: Math.round(heapLimit / MB),
      heapPercent: heapLimit ? round1((memory.heapUsed / heapLimit) * 100) : 0,
    },
    eventLoop: lastMinute
      ? { p50Ms: lastMinute.p50Ms, p99Ms: lastMinute.p99Ms, maxMs: lastMinute.maxMs, measuredAt: lastMinute.at }
      : { p50Ms: null, p99Ms: null, maxMs: null, measuredAt: null },
    cpuPercent: lastMinute?.cpuPercent ?? null,
  };
}
