import type { DeviceToken, prisma as prismaClient } from "@meucardapio/db";

type Db = typeof prismaClient;

// O que o painel pode ver de uma chave: nunca o token nem o hash (NG-06).
export type DeviceTokenView = Omit<DeviceToken, "tokenHash">;

const viewSelect = {
  id: true,
  storeId: true,
  tokenPreview: true,
  label: true,
  revokedAt: true,
  lastSeenAt: true,
  createdAt: true,
} as const;

export interface DeviceTokensRepository {
  list(storeId: string): Promise<DeviceTokenView[]>;
  find(storeId: string, id: string): Promise<DeviceTokenView | null>;
  create(data: { storeId: string; tokenHash: string; tokenPreview: string; label?: string }): Promise<DeviceTokenView>;
  revoke(id: string, at: Date): Promise<void>;
  createLinkCode(data: NewLinkCode): Promise<void>;
  /** Gasta o código (uso único, atômico) e devolve a autorização; null se não existe, venceu ou já foi usado. */
  spendLinkCode(codeHash: string, now: Date): Promise<SpentLinkCode | null>;
  countActive(storeId: string, exceptId?: string | null): Promise<number>;
  /** Cria a chave e revoga a substituída na MESMA transação. `replaced` = id realmente revogado (ou null). */
  createReplacing(
    data: { storeId: string; tokenHash: string; tokenPreview: string; label?: string },
    replaceTokenId: string | null,
    at: Date,
  ): Promise<{ record: DeviceTokenView; replaced: string | null }>;
  storeName(storeId: string): Promise<string>;
}

export type NewLinkCode = {
  storeId: string; userId: string; codeHash: string; challenge: string; label?: string; replaceTokenId?: string; expiresAt: Date;
};
export type SpentLinkCode = { storeId: string; userId: string; challenge: string; label: string | null; replaceTokenId: string | null };

export class PrismaDeviceTokensRepository implements DeviceTokensRepository {
  constructor(private readonly db: Db) {}

  list(storeId: string) {
    return this.db.deviceToken.findMany({ where: { storeId }, orderBy: { createdAt: "desc" }, select: viewSelect });
  }

  find(storeId: string, id: string) {
    return this.db.deviceToken.findFirst({ where: { id, storeId }, select: viewSelect });
  }

  create(data: { storeId: string; tokenHash: string; tokenPreview: string; label?: string }) {
    return this.db.deviceToken.create({ data, select: viewSelect });
  }

  async revoke(id: string, at: Date) {
    await this.db.deviceToken.update({ where: { id }, data: { revokedAt: at } });
  }

  async createLinkCode(data: NewLinkCode) {
    await this.db.printerLinkCode.create({ data });
  }

  async spendLinkCode(codeHash: string, now: Date) {
    const { count } = await this.db.printerLinkCode.updateMany({ where: { codeHash, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });
    if (count === 0) return null;
    return this.db.printerLinkCode.findUnique({
      where: { codeHash },
      select: { storeId: true, userId: true, challenge: true, label: true, replaceTokenId: true },
    });
  }

  countActive(storeId: string, exceptId?: string | null) {
    return this.db.deviceToken.count({ where: { storeId, revokedAt: null, ...(exceptId ? { id: { not: exceptId } } : {}) } });
  }

  createReplacing(data: { storeId: string; tokenHash: string; tokenPreview: string; label?: string }, replaceTokenId: string | null, at: Date) {
    return this.db.$transaction(async (tx) => {
      const revoked = replaceTokenId
        ? await tx.deviceToken.updateMany({ where: { id: replaceTokenId, storeId: data.storeId, revokedAt: null }, data: { revokedAt: at } })
        : { count: 0 };
      const record = await tx.deviceToken.create({ data, select: viewSelect });
      return { record, replaced: revoked.count > 0 ? replaceTokenId : null };
    });
  }

  async storeName(storeId: string) {
    return (await this.db.store.findUniqueOrThrow({ where: { id: storeId }, select: { name: true } })).name;
  }
}
