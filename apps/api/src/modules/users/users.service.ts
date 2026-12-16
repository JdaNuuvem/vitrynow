import { normalizeStaffAreas, panelRoleSchema, STAFF_FUNCTION_PRESETS } from "@meucardapio/shared-types";
import type { ChangePasswordInput, CreateStaffUserInput, StaffAccessInput } from "@meucardapio/shared-types";
import type { Actor, AuditLogger } from "../../shared/audit";
import { BadRequestError, ConflictError, NotFoundError, UnauthorizedError } from "../../shared/errors";
import type { PasswordHasher } from "../../shared/passwordHasher";
import type { UsersRepository } from "./users.repository";

// Equipe da loja (convidar/remover) e troca de senha do próprio usuário.
export class UsersService {
  constructor(
    private readonly repo: UsersRepository,
    private readonly hasher: PasswordHasher,
    private readonly audit: AuditLogger,
  ) {}

  list(storeId: string) {
    return this.repo.listByStore(storeId);
  }

  // `laneKey`: a origem do pedido (`clientKey(ip)`), para a faixa de hash (SEC-34). O hash vem ANTES de qualquer escrita: 503 não deixa nada pela metade.
  async invite(actor: Actor, input: CreateStaffUserInput, laneKey: string) {
    const { storeId } = actor;
    if (await this.repo.findByEmail(input.email)) {
      throw new ConflictError("Já existe alguém da equipe com este e-mail.");
    }
    const passwordHash = await this.hasher.hash(input.password, laneKey);
    const role = input.role ?? panelRoleSchema.enum.STAFF;
    // Funcionário: função e áreas. Sem função = Gerente (todas as áreas), como era antes das funções; áreas vazias = as da função.
    const staffFunction = role === panelRoleSchema.enum.STAFF ? (input.staffFunction ?? "GERENTE") : null;
    const staffAreas = staffFunction
      ? normalizeStaffAreas(input.areas?.length ? input.areas : STAFF_FUNCTION_PRESETS[staffFunction].areas)
      : [];
    const created = await this.repo.create({ storeId, email: input.email, passwordHash, role, displayName: input.displayName?.trim() || null, staffFunction, staffAreas });
    // A23: convite entra na auditoria da loja (quem convidou, com que papel/função). Sem senha no rastro.
    await this.audit.log({ ...actor, action: "user.invite", targetType: "User", targetId: created.id, metadata: { email: input.email, role, staffFunction } });
    return created;
  }

  /** Função e áreas de um FUNCIONÁRIO (o dono não tem área: usa tudo). Vale na próxima requisição dele (relido do banco). */
  async updateAccess(actor: Actor, id: string, input: StaffAccessInput) {
    const target = await this.repo.findInStore(actor.storeId, id);
    if (!target) throw new NotFoundError("Pessoa da equipe não encontrada.");
    if (target.role !== panelRoleSchema.enum.STAFF) throw new BadRequestError("O dono da loja tem acesso a tudo.");
    const staffAreas = normalizeStaffAreas(input.areas);
    const member = await this.repo.updateAccess(id, input.staffFunction, staffAreas);
    this.audit.log({
      ...actor,
      action: "user.access_changed",
      targetType: "User",
      targetId: id,
      metadata: { email: target.email, from: { staffFunction: target.staffFunction, areas: target.staffAreas }, to: { staffFunction: input.staffFunction, areas: staffAreas } },
    });
    return member;
  }

  async remove(actor: Actor, id: string) {
    if (id === actor.userId) throw new BadRequestError("Você não pode remover o seu próprio acesso.");

    const target = await this.repo.findInStore(actor.storeId, id);
    if (!target) throw new NotFoundError("Pessoa da equipe não encontrada.");

    if (target.role === panelRoleSchema.enum.OWNER && (await this.repo.countOwners(actor.storeId)) <= 1) {
      throw new ConflictError("A loja precisa ter pelo menos um dono.");
    }

    await this.repo.delete(id);
    this.audit.log({ ...actor, action: "user.delete", targetType: "User", targetId: id, metadata: { email: target.email } });
  }

  // Qualquer usuário troca a própria senha, desde que saiba a atual (não depende de e-mail).
  async changePassword(userId: string, input: ChangePasswordInput, laneKey: string) {
    const user = await this.repo.findById(userId);
    if (!user || !(await this.hasher.verify(input.currentPassword, user.passwordHash, laneKey))) {
      throw new UnauthorizedError("senha atual incorreta");
    }
    const updated = await this.repo.updatePasswordHash(userId, await this.hasher.hash(input.newPassword, laneKey));
    await this.audit.log({ storeId: user.storeId, userId, action: "user.password_changed", targetType: "User", targetId: userId });
    return updated;
  }
}
