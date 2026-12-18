// AbacatePay (cobranças da PLATAFORMA): formato da chamada, tradução de estados, descrição sem emoji e a dupla verificação do webhook.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AbacatePayError,
  abacatePayConfigured,
  checkPlatformPix,
  createPlatformPix,
  mapAbacateStatus,
  safeDescription,
  signAbacateBody,
  verifyAbacateWebhook,
} from "../../src/lib/abacatePay";

const env = { ABACATEPAY_API_KEY: "abc_dev_chave", ABACATEPAY_WEBHOOK_SECRET: "segredo-do-webhook" } as NodeJS.ProcessEnv;

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
  vi.stubGlobal("fetch", fn);
  return fn;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("abacatePay — configuração e estados", () => {
  it("só se considera configurada com a chave preenchida", () => {
    expect(abacatePayConfigured(env)).toBe(true);
    expect(abacatePayConfigured({} as NodeJS.ProcessEnv)).toBe(false);
    expect(abacatePayConfigured({ ABACATEPAY_API_KEY: "   " } as NodeJS.ProcessEnv)).toBe(false);
  });

  it("traduz os estados da AbacatePay; desconhecido vira null (não aplica nada)", () => {
    expect(mapAbacateStatus("PENDING")).toBe("PENDENTE");
    expect(mapAbacateStatus("PAID")).toBe("APROVADO");
    expect(mapAbacateStatus("APPROVED")).toBe("APROVADO");
    expect(mapAbacateStatus("EXPIRED")).toBe("EXPIRADO");
    expect(mapAbacateStatus("CANCELLED")).toBe("CANCELADO");
    expect(mapAbacateStatus("FAILED")).toBe("REJEITADO");
    expect(mapAbacateStatus("REFUNDED")).toBe("REEMBOLSADO");
    expect(mapAbacateStatus("UNDER_DISPUTE")).toBe("CONTESTADO");
    expect(mapAbacateStatus("REDEEMED")).toBeNull();
    expect(mapAbacateStatus(undefined)).toBeNull();
  });

  it("descrição sem emoji nem caractere especial, travessão vira hífen, no máximo 140", () => {
    expect(safeDescription("Assinatura Vitry Premium — Pizzaria do Zé 🍕!")).toBe("Assinatura Vitry Premium - Pizzaria do Zé");
    expect(safeDescription("a".repeat(200))).toHaveLength(140);
  });
});

describe("abacatePay — chamadas", () => {
  it("cria o Pix com o corpo da v2 e devolve o QR sem o prefixo data:", async () => {
    const fetchMock = mockFetch(200, {
      data: { id: "pix_char_1", status: "PENDING", brCode: "000201abc", brCodeBase64: "data:image/png;base64,QUJD", expiresAt: "2026-12-18T12:30:00.000Z", devMode: true },
      error: null,
    });
    const pix = await createPlatformPix(
      { externalId: "compra-1", amountCents: 990, description: "Créditos 3D 🎉", expiresInSeconds: 60, metadata: { kind: "credits", storeId: "s1" } },
      env,
    );
    expect(pix).toEqual({ providerPaymentId: "pix_char_1", status: "PENDING", pixQrCode: "000201abc", pixQrCodeBase64: "QUJD", expiresAt: new Date("2026-12-18T12:30:00.000Z") });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.abacatepay.com/v2/transparents/create");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer abc_dev_chave");
    expect(JSON.parse(init.body as string)).toEqual({
      method: "PIX",
      data: { amount: 990, description: "Créditos 3D", expiresIn: 300, externalId: "compra-1", metadata: { kind: "credits", storeId: "s1" } },
    });
  });

  it("erro do provedor vira AbacatePayError com o status, sem a mensagem crua", async () => {
    mockFetch(400, { data: null, error: "cpf 123.456.789-00 inválido" });
    const failure = await createPlatformPix({ externalId: "x", amountCents: 990, description: "x", expiresInSeconds: 600 }, env).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(AbacatePayError);
    expect((failure as AbacatePayError).status).toBe(400);
    expect((failure as Error).message).not.toContain("123.456");
  });

  it("sem chave não chama a rede", async () => {
    const fetchMock = mockFetch(200, {});
    await expect(checkPlatformPix("pix_char_1", {} as NodeJS.ProcessEnv)).rejects.toBeInstanceOf(AbacatePayError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("consulta o estado pelo id", async () => {
    const fetchMock = mockFetch(200, { data: { id: "pix_char_1", status: "PAID", expiresAt: null }, error: null });
    expect(await checkPlatformPix("pix_char_1", env)).toEqual({ id: "pix_char_1", status: "PAID" });
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toBe("https://api.abacatepay.com/v2/transparents/check?id=pix_char_1");
  });
});

describe("abacatePay — webhook (segredo + assinatura)", () => {
  const raw = JSON.stringify({ event: "transparent.completed", data: { transparent: { id: "pix_char_1" } } });

  it("aceita só com o segredo certo E a assinatura do corpo cru", () => {
    const signature = signAbacateBody(raw, env);
    expect(verifyAbacateWebhook({ rawBody: raw, signature, secret: "segredo-do-webhook" }, env)).toBe(true);
    expect(verifyAbacateWebhook({ rawBody: raw, signature, secret: "outro" }, env)).toBe(false);
    expect(verifyAbacateWebhook({ rawBody: raw, signature, secret: undefined }, env)).toBe(false);
    expect(verifyAbacateWebhook({ rawBody: raw, signature: undefined, secret: "segredo-do-webhook" }, env)).toBe(false);
    expect(verifyAbacateWebhook({ rawBody: `${raw} `, signature, secret: "segredo-do-webhook" }, env)).toBe(false); // corpo alterado
  });

  it("sem ABACATEPAY_WEBHOOK_SECRET configurado, recusa tudo", () => {
    const signature = signAbacateBody(raw, env);
    expect(verifyAbacateWebhook({ rawBody: raw, signature, secret: "" }, { ABACATEPAY_API_KEY: "k" } as NodeJS.ProcessEnv)).toBe(false);
    expect(verifyAbacateWebhook({ rawBody: raw, signature, secret: "qualquer" }, { ABACATEPAY_API_KEY: "k" } as NodeJS.ProcessEnv)).toBe(false);
  });
});
