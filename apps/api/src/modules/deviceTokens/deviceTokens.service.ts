import { createHash } from "node:crypto";
import type { AuthorizePrinterLinkInput, CreateDeviceTokenInput, ExchangePrinterLinkInput } from "@meucardapio/shared-types";
import type { Actor, AuditLogger } from "../../shared/audit";
import { CodedError, NotFoundError } from "../../shared/errors";
import { hashToken, tokenPreview } from "../../lib/tokenHash";
import type { DeviceTokensRepository } from "./deviceTokens.repository";

// Também usado pela saúde da impressão (GET /api/print-jobs/health): a mesma regra de "online" nas duas telas.
export const ONLINE_AFTER_MINUTES = 3;

export type DeviceTokensClock = {
  now(): Date;
  generateToken(): string;
};

/** Tempo entre o dono autorizar no navegador e o programa buscar a chave: o navegador volta na hora, então minutos sobram. */
export const LINK_CODE_TTL_MS = 5 * 60 * 1000;

// Janela exclusiva por loja para contar e criar sem corrida (lib/subscription.ts); `max` null = sem limite no plano.
export type PrinterLimitWindow = (storeId: string) => Promise<{ max: number | null; release(): void }>;

// Chamado depois de revogar: fecha os WebSockets abertos daquela chave (NG-06).
export type DeviceRevokedHook = (deviceTokenId: string) => void;

// "Chaves de impressora" do print-client. Relógio e gerador de token vêm de fora pra que o
// teste não dependa de hora real nem de aleatoriedade.
export class DeviceTokensService {
  constructor(
    private readonly repo: DeviceTokensRepository,
    private readonly audit: AuditLogger,
    private readonly clock: DeviceTokensClock,
    private readonly onRevoked: DeviceRevokedHook = () => {},
    private readonly printerLimit: PrinterLimitWindow = async () => ({ max: null, release() {} }),
  ) {}

  // "online" = viu o heartbeat do print-client nos últimos 3 minutos.
  async list(storeId: string) {
    const tokens = await this.repo.list(storeId);
    const cutoff = new Date(this.clock.now().getTime() - ONLINE_AFTER_MINUTES * 60 * 1000);
    return tokens.map((token) => ({ ...token, online: !!token.lastSeenAt && token.lastSeenAt > cutoff }));
  }

  async create(actor: Actor, input: CreateDeviceTokenInput) {
    // O valor em texto só existe aqui e na resposta desta chamada: nunca é gravado nem listado.
    const plain = this.clock.generateToken();
    const record = await this.repo.create({
      storeId: actor.storeId,
      tokenHash: hashToken(plain),
      tokenPreview: tokenPreview(plain),
      label: input.label,
    });
    this.audit.log({ ...actor, action: "device_token.create", targetType: "DeviceToken", targetId: record.id });
    return { ...record, token: plain };
  }

  // Login do programa da impressora, passo 1: o dono autoriza no navegador. Ainda não existe chave; só um código de uso único,
  // que não serve para nada sem o `verifier` guardado no computador que pediu.
  async authorizeLink(actor: Actor, input: AuthorizePrinterLinkInput) {
    if (input.replaceTokenId && !(await this.repo.find(actor.storeId, input.replaceTokenId))) throw new NotFoundError("Dispositivo não encontrado.");
    const code = this.clock.generateToken();
    const expiresAt = new Date(this.clock.now().getTime() + LINK_CODE_TTL_MS);
    await this.repo.createLinkCode({
      storeId: actor.storeId,
      userId: actor.userId,
      codeHash: hashToken(code),
      challenge: input.challenge,
      label: input.label,
      replaceTokenId: input.replaceTokenId,
      expiresAt,
    });
    return { code, expiresAt };
  }

  // Passo 2: o programa troca o código pela chave. O código é gasto ANTES de conferir o `verifier`: errou, queimou.
  async exchangeLink(input: ExchangePrinterLinkInput) {
    const now = this.clock.now();
    const link = await this.repo.spendLinkCode(hashToken(input.code), now);
    if (!link || createHash("sha256").update(input.verifier, "ascii").digest("base64url") !== link.challenge) {
      throw new CodedError(400, "PRINTER_LINK_INVALID", "Esta autorização venceu ou já foi usada. Clique em \"Entrar com a Vitry\" de novo no programa da impressora.");
    }

    const actor: Actor = { storeId: link.storeId, userId: link.userId };
    const window = await this.printerLimit(link.storeId);
    try {
      if (window.max !== null) {
        const current = await this.repo.countActive(link.storeId, link.replaceTokenId);
        if (current >= window.max) {
          throw new CodedError(402, "LIMIT_REACHED", "Você atingiu o limite do seu plano.", { details: { limit: "maxPrinters", max: window.max, current } });
        }
      }
      const plain = this.clock.generateToken();
      const { record, replaced } = await this.repo.createReplacing(
        { storeId: link.storeId, tokenHash: hashToken(plain), tokenPreview: tokenPreview(plain), label: link.label ?? undefined },
        link.replaceTokenId,
        now,
      );
      if (replaced) {
        this.onRevoked(replaced);
        this.audit.log({ ...actor, action: "device_token.revoke", targetType: "DeviceToken", targetId: replaced });
      }
      this.audit.log({ ...actor, action: "device_token.create", targetType: "DeviceToken", targetId: record.id, metadata: { via: "browser_login" } });
      return { token: plain, storeName: await this.repo.storeName(link.storeId) };
    } finally {
      window.release();
    }
  }

  async revoke(actor: Actor, id: string) {
    const token = await this.repo.find(actor.storeId, id);
    if (!token) throw new NotFoundError("Dispositivo não encontrado.");
    await this.repo.revoke(id, this.clock.now());
    this.onRevoked(id);
    this.audit.log({ ...actor, action: "device_token.revoke", targetType: "DeviceToken", targetId: id });
  }
}
