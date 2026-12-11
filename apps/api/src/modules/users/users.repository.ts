import { panelRoleSchema } from "@meucardapio/shared-types";
import type { StaffFunction, User, UserRole, prisma as prismaClient } from "@meucardapio/db";

type Db = typeof prismaClient;

// O que a API expõe de um usuário (nunca o hash da senha).
export type TeamMember = Pick<User, "id" | "email" | "role" | "createdAt" | "displayName" | "staffFunction" | "staffAreas">;
export type NewMember = { storeId: string; email: string; passwordHash: string; role: UserRole; displayName?: string | null; staffFunction?: StaffFunction | null; staffAreas?: string[] };

const memberSelect = { id: true, email: true, role: true, displayName: true, staffFunction: true, staffAreas: true, createdAt: true } as const;

export interface UsersRepository {
  listByStore(storeId: string): Promise<TeamMember[]>;
  findByEmail(email: string): Promise<User | null>;
  findById(id: string): Promise<User | null>;
  findInStore(storeId: string, id: string): Promise<User | null>;
  countOwners(storeId: string): Promise<number>;
  create(data: NewMember): Promise<TeamMember>;
  delete(id: string): Promise<void>;
  updateAccess(id: string, staffFunction: StaffFunction, staffAreas: string[]): Promise<TeamMember>;
  // Troca o hash e incrementa tokenVersion (derruba as demais sessões); devolve a nova versão.
  updatePasswordHash(id: string, passwordHash: string): Promise<{ tokenVersion: number }>;
}

export class PrismaUsersRepository implements UsersRepository {
  constructor(private readonly db: Db) {}

  listByStore(storeId: string) {
    return this.db.user.findMany({ where: { storeId }, select: memberSelect, orderBy: { createdAt: "asc" } });
  }

  findByEmail(email: string) {
    return this.db.user.findUnique({ where: { email } });
  }

  findById(id: string) {
    return this.db.user.findUnique({ where: { id } });
  }

  findInStore(storeId: string, id: string) {
    return this.db.user.findFirst({ where: { id, storeId } });
  }

  countOwners(storeId: string) {
    return this.db.user.count({ where: { storeId, role: panelRoleSchema.enum.OWNER } });
  }

  create(data: NewMember) {
    return this.db.user.create({ data, select: memberSelect });
  }

  updateAccess(id: string, staffFunction: StaffFunction, staffAreas: string[]) {
    return this.db.user.update({ where: { id }, data: { staffFunction, staffAreas }, select: memberSelect });
  }

  async delete(id: string) {
    await this.db.user.delete({ where: { id } });
  }

  async updatePasswordHash(id: string, passwordHash: string) {
    const user = await this.db.user.update({
      where: { id },
      data: { passwordHash, tokenVersion: { increment: 1 } },
      select: { tokenVersion: true },
    });
    return { tokenVersion: user.tokenVersion };
  }
}
