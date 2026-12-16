import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RESYNC_EVENT } from "../RealtimeGateway";
import { OFFLINE_RESYNC_MS, RETRY_MAX_MS, WebSocketRealtimeGateway, retryDelayMs } from "./WebSocketRealtimeGateway";

// Socket falso: a gente decide quando abre, chega mensagem ou cai.
class FakeSocket {
  static all: FakeSocket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  closed = false;
  constructor(public url: string) {
    FakeSocket.all.push(this);
  }
  close() {
    this.closed = true;
    this.onclose?.();
  }
  open() { this.onopen?.(); }
  drop() { this.onclose?.(); }
  send(data: unknown) { this.onmessage?.({ data: JSON.stringify(data) }); }
}
const last = () => FakeSocket.all[FakeSocket.all.length - 1];

describe("WebSocketRealtimeGateway: reconexão (C1)", () => {
  beforeEach(() => {
    FakeSocket.all = [];
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", FakeSocket);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("espera crescente de 1 s até 30 s, com sorteio dentro da metade de cima", () => {
    expect(retryDelayMs(0, () => 0)).toBe(500);
    expect(retryDelayMs(0, () => 1)).toBe(1_000);
    expect(retryDelayMs(3, () => 1)).toBe(8_000);
    expect(retryDelayMs(20, () => 1)).toBe(RETRY_MAX_MS);
  });

  it("repassa as mensagens; caiu ⇒ reconecta sozinho e avisa para recarregar (RESYNC) ao voltar", async () => {
    const onEvent = vi.fn();
    const stop = new WebSocketRealtimeGateway().subscribe(onEvent);
    last().open();
    last().send({ type: "order.created" });
    expect(onEvent).toHaveBeenLastCalledWith({ type: "order.created" });
    expect(onEvent).not.toHaveBeenCalledWith(RESYNC_EVENT); // 1ª conexão não é "volta"

    last().drop();
    expect(FakeSocket.all).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(FakeSocket.all).toHaveLength(2);
    last().open();
    expect(onEvent).toHaveBeenLastCalledWith(RESYNC_EVENT);
    stop();
  });

  it("fora do ar por muito tempo: continua tentando e avisa a cada 30 s para as telas recarregarem pelo HTTP", async () => {
    const onEvent = vi.fn();
    const stop = new WebSocketRealtimeGateway().subscribe(onEvent);
    last().open();
    last().drop();
    for (let i = 0; i < 6; i += 1) {
      await vi.advanceTimersByTimeAsync(RETRY_MAX_MS);
      last().drop(); // cada tentativa falha
    }
    expect(FakeSocket.all.length).toBeGreaterThan(5);
    expect(onEvent.mock.calls.filter(([event]) => event === RESYNC_EVENT).length).toBeGreaterThanOrEqual(5);
    // voltou: o aviso periódico para
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS);
    last().open();
    const count = onEvent.mock.calls.length;
    await vi.advanceTimersByTimeAsync(OFFLINE_RESYNC_MS * 3);
    expect(onEvent.mock.calls.length).toBe(count);
    stop();
  });

  it("aba visível de novo: tenta na hora, sem esperar o recuo", async () => {
    const stop = new WebSocketRealtimeGateway().subscribe(vi.fn());
    last().open();
    last().drop();
    await vi.advanceTimersByTimeAsync(1_000);
    last().drop(); // agora a próxima tentativa seria em ~2 s
    const before = FakeSocket.all.length;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(FakeSocket.all.length).toBe(before + 1);
    stop();
  });

  it("sair da tela fecha o socket e não reconecta nem avisa mais nada", async () => {
    const onEvent = vi.fn();
    const stop = new WebSocketRealtimeGateway().subscribe(onEvent);
    last().open();
    stop();
    expect(last().closed).toBe(true);
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS * 4);
    expect(FakeSocket.all).toHaveLength(1);
    expect(onEvent).not.toHaveBeenCalled();
    window.dispatchEvent(new Event("online"));
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("A17: várias assinaturas na mesma aba dividem UMA conexão e cada uma recebe os eventos", () => {
    const gateway = new WebSocketRealtimeGateway();
    const a = vi.fn();
    const b = vi.fn();
    const stopA = gateway.subscribe(a);
    const stopB = gateway.subscribe(b);
    expect(FakeSocket.all).toHaveLength(1);
    last().open();
    last().send({ type: "order.created" });
    expect(a).toHaveBeenLastCalledWith({ type: "order.created" });
    expect(b).toHaveBeenLastCalledWith({ type: "order.created" });

    stopA();
    expect(last().closed).toBe(false); // ainda há quem ouça
    last().send({ type: "order.updated" });
    expect(a).not.toHaveBeenCalledWith({ type: "order.updated" });
    expect(b).toHaveBeenLastCalledWith({ type: "order.updated" });

    stopB();
    expect(last().closed).toBe(true); // o último saiu: fecha
    gateway.subscribe(vi.fn())(); // assinar de novo abre outra conexão
    expect(FakeSocket.all).toHaveLength(2);
  });

  it("A17: uma tela que falha ao tratar o evento não cala as outras", () => {
    const gateway = new WebSocketRealtimeGateway();
    const ok = vi.fn();
    const stop1 = gateway.subscribe(() => { throw new Error("tela quebrada"); });
    const stop2 = gateway.subscribe(ok);
    last().open();
    last().send({ type: "order.created" });
    expect(ok).toHaveBeenCalledWith({ type: "order.created" });
    stop1();
    stop2();
  });
});

describe("WebSocketRealtimeGateway: aviso de conexão (P14)", () => {
  beforeEach(() => {
    FakeSocket.all = [];
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", FakeSocket);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("avisa na hora o estado atual e depois só quando muda: caiu, voltou", async () => {
    const gateway = new WebSocketRealtimeGateway();
    const onChange = vi.fn();
    const unwatch = gateway.watchConnection(onChange);
    expect(onChange).toHaveBeenLastCalledWith(true);
    const stop = gateway.subscribe(vi.fn());
    last().open();
    expect(onChange).toHaveBeenCalledTimes(1);
    last().drop();
    expect(onChange).toHaveBeenLastCalledWith(false);
    await vi.advanceTimersByTimeAsync(1_000);
    last().drop(); // tentativa falhou: segue fora, sem aviso repetido
    expect(onChange).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS);
    last().open();
    expect(onChange).toHaveBeenLastCalledWith(true);
    stop();
    unwatch();
  });

  it("sair da tela com a conexão caída não deixa o aviso preso; parar de ouvir não recebe mais nada", () => {
    const gateway = new WebSocketRealtimeGateway();
    const onChange = vi.fn();
    const unwatch = gateway.watchConnection(onChange);
    const stop = gateway.subscribe(vi.fn());
    last().drop();
    expect(onChange).toHaveBeenLastCalledWith(false);
    stop();
    expect(onChange).toHaveBeenLastCalledWith(true);
    unwatch();
    const again = gateway.subscribe(vi.fn());
    last().drop();
    expect(onChange).toHaveBeenCalledTimes(3);
    again();
  });

  it("aparelho sem rede (evento offline do navegador) avisa mesmo com o socket ainda aberto", () => {
    const gateway = new WebSocketRealtimeGateway();
    const onChange = vi.fn();
    const unwatch = gateway.watchConnection(onChange);
    const stop = gateway.subscribe(vi.fn());
    last().open();
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    window.dispatchEvent(new Event("offline"));
    expect(onChange).toHaveBeenLastCalledWith(false);
    onLine.mockReturnValue(true);
    window.dispatchEvent(new Event("online"));
    expect(onChange).toHaveBeenLastCalledWith(true);
    stop();
    unwatch();
  });
});
