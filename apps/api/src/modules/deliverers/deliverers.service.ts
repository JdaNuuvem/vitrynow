import { prisma, type Deliverer } from "@meucardapio/db";
import { DELIVERER_PAY_FIELDS, panelRoleSchema, type CreateDelivererInput, type UpdateDelivererInput } from "@meucardapio/shared-types";
import { assignDeliverer, dayIn, deliveryTimes, logDelivererEvent, ongoingByDeliverer, unpaidFor } from "../../lib/deliveries";
import { storeTimeZone } from "../../lib/storeTz";
import type { AuditLogger } from "../../shared/audit";
import { CodedError, ConflictError, NotFoundError } from "../../shared/errors";
import type { StoreEvents } from "../../shared/storeEvents";

export type PanelActor = { storeId: string; userId: string; role: string };
const isOwner = (a: PanelActor) => a.role === panelRoleSchema.enum.OWNER;

// Entregadores da loja: cadastro completo, disponibilidade e atribuição a pedidos. Valores de remuneração são do DONO
// (a equipe não vê nem altera); nada de histórico se perde: quem já entregou só se desativa.
export class DeliverersService {
  constructor(
    private readonly db: typeof prisma,
    private readonly audit: AuditLogger,
    private readonly events: StoreEvents,
  ) {}

  view(d: Deliverer, owner: boolean, extra: { ongoing: number; deliveredToday: number; pendingCents?: number }) {
    return {
      id: d.id, name: d.name, phone: d.phone, active: d.active, available: d.available, bond: d.bond, document: d.document, vehicle: d.vehicle, note: d.note,
      createdAt: d.createdAt, ongoing: extra.ongoing, deliveredToday: extra.deliveredToday,
      ...(owner ? { payMode: d.payMode, perDeliveryCents: d.perDeliveryCents, dailyCents: d.dailyCents, pendingCents: extra.pendingCents ?? 0 } : {}),
    };
  }

  async list(actor: PanelActor) {
    const rows = await this.db.deliverer.findMany({ where: { storeId: actor.storeId }, orderBy: [{ active: "desc" }, { name: "asc" }] });
    const tz = await storeTimeZone(actor.storeId);
    const load = await ongoingByDeliverer(this.db, actor.storeId);
    const today = dayIn(new Date(), tz);
    const recent = await this.db.order.findMany({ where: { storeId: actor.storeId, status: "CONCLUIDO", delivererId: { not: null }, updatedAt: { gte: new Date(Date.now() - 36 * 3600_000) } }, select: { id: true, delivererId: true } });
    const times = await deliveryTimes(this.db, recent.map((o) => o.id));
    const todayCount = new Map<string, number>();
    for (const o of recent) {
      const done = times.get(o.id)?.doneAt;
      if (done && dayIn(done, tz) === today) todayCount.set(o.delivererId!, (todayCount.get(o.delivererId!) ?? 0) + 1);
    }
    const owner = isOwner(actor);
    const pending = new Map<string, number>();
    if (owner) for (const d of rows) pending.set(d.id, (await unpaidFor(this.db, actor.storeId, d, tz)).totalCents);
    return rows.map((d) => this.view(d, owner, { ongoing: load.get(d.id) ?? 0, deliveredToday: todayCount.get(d.id) ?? 0, pendingCents: pending.get(d.id) }));
  }

  private guardPay(actor: PanelActor, input: Record<string, unknown>) {
    if (!isOwner(actor) && DELIVERER_PAY_FIELDS.some((f) => input[f] !== undefined)) throw new CodedError(403, "DELIVERER_PAY_OWNER_ONLY", "Só o dono define quanto o entregador recebe.");
  }

  async create(actor: PanelActor, input: CreateDelivererInput) {
    this.guardPay(actor, input);
    const deliverer = await this.db.$transaction(async (tx) => {
      const d = await tx.deliverer.create({ data: { storeId: actor.storeId, ...input } });
      await logDelivererEvent(tx, { storeId: actor.storeId, delivererId: d.id, type: "CREATED", data: { name: d.name }, userId: actor.userId });
      return d;
    });
    this.audit.log({ storeId: actor.storeId, userId: actor.userId, action: "deliverer.create", targetType: "Deliverer", targetId: deliverer.id, metadata: { name: deliverer.name } });
    return this.view(deliverer, isOwner(actor), { ongoing: 0, deliveredToday: 0 });
  }

  async update(actor: PanelActor, id: string, input: UpdateDelivererInput) {
    this.guardPay(actor, input);
    const before = await this.require(actor.storeId, id);
    const deliverer = await this.db.$transaction(async (tx) => {
      const d = await tx.deliverer.update({ where: { id }, data: input });
      const changes: string[] = [];
      if (input.active !== undefined && input.active !== before.active) changes.push(input.active ? "ACTIVATED" : "DEACTIVATED");
      if (input.available !== undefined && input.available !== before.available) changes.push(input.available ? "AVAILABLE" : "UNAVAILABLE");
      const other = Object.keys(input).filter((k) => k !== "active" && k !== "available");
      if (other.length) changes.push("UPDATED");
      for (const type of changes) await logDelivererEvent(tx, { storeId: actor.storeId, delivererId: id, type, data: type === "UPDATED" ? { fields: other } : undefined, userId: actor.userId });
      return d;
    });
    if (DELIVERER_PAY_FIELDS.some((f) => input[f] !== undefined)) {
      this.audit.log({ storeId: actor.storeId, userId: actor.userId, action: "deliverer.pay_update", targetType: "Deliverer", targetId: id, metadata: { payMode: deliverer.payMode, perDeliveryCents: deliverer.perDeliveryCents, dailyCents: deliverer.dailyCents } });
    }
    const load = await ongoingByDeliverer(this.db, actor.storeId);
    return this.view(deliverer, isOwner(actor), { ongoing: load.get(id) ?? 0, deliveredToday: 0 });
  }

  // Excluir só quem nunca entregou nem recebeu: quem tem histórico se DESATIVA (o histórico e os pagamentos ficam).
  async delete(actor: PanelActor, id: string) {
    const deliverer = await this.require(actor.storeId, id);
    const [orders, payouts] = await Promise.all([this.db.order.count({ where: { delivererId: id } }), this.db.delivererPayout.count({ where: { delivererId: id } })]);
    if (orders > 0 || payouts > 0) throw new ConflictError(`${deliverer.name} já tem entregas no histórico: desative o cadastro em vez de excluir.`);
    const assignedEvents = await this.db.delivererEvent.count({ where: { delivererId: id, type: { in: ["ASSIGNED", "ORDER_CANCELED"] } } });
    if (assignedEvents > 0) throw new ConflictError(`${deliverer.name} já tem entregas no histórico: desative o cadastro em vez de excluir.`);
    await this.db.$transaction([this.db.delivererEvent.deleteMany({ where: { delivererId: id } }), this.db.deliverer.delete({ where: { id } })]);
    this.audit.log({ storeId: actor.storeId, userId: actor.userId, action: "deliverer.delete", targetType: "Deliverer", targetId: id, metadata: { name: deliverer.name } });
  }

  // delivererId null tira o entregador do pedido.
  async assignToOrder(actor: PanelActor, orderId: string, delivererId: string | null) {
    const result = await this.db.$transaction((tx) => assignDeliverer(tx, { storeId: actor.storeId, orderId, delivererId, userId: actor.userId }));
    if (result.changed) this.events.orderUpdated(actor.storeId, orderId);
    return result;
  }

  async detail(actor: PanelActor, id: string) {
    const d = await this.require(actor.storeId, id);
    const owner = isOwner(actor);
    const tz = await storeTimeZone(actor.storeId);
    const load = await ongoingByDeliverer(this.db, actor.storeId);
    const recentOrders = await this.db.order.findMany({ where: { storeId: actor.storeId, delivererId: id }, orderBy: { createdAt: "desc" }, take: 30, select: { id: true, code: true, status: true, address: true, customerName: true, deliveryFeeCents: true, delivererFeeCents: true, delivererPayoutId: true, deliveryIssue: true, createdAt: true } });
    const times = await deliveryTimes(this.db, recentOrders.map((o) => o.id));
    const unpaid = owner ? await unpaidFor(this.db, actor.storeId, d, tz) : null;
    const payouts = owner ? await this.db.delivererPayout.findMany({ where: { delivererId: id }, orderBy: { createdAt: "desc" }, take: 20 }) : [];
    return {
      deliverer: this.view(d, owner, { ongoing: load.get(id) ?? 0, deliveredToday: 0, pendingCents: unpaid?.totalCents }),
      orders: recentOrders.map((o) => ({ ...o, ...(times.get(o.id) ?? { readyAt: null, outAt: null, doneAt: null }), paid: !!o.delivererPayoutId, delivererFeeCents: owner ? o.delivererFeeCents : undefined, delivererPayoutId: undefined })),
      ...(owner ? { unpaid: { deliveries: unpaid!.deliveries.length, days: unpaid!.days.length, totalCents: unpaid!.totalCents }, payouts } : {}),
    };
  }

  private async require(storeId: string, id: string) {
    const deliverer = await this.db.deliverer.findFirst({ where: { id, storeId } });
    if (!deliverer) throw new NotFoundError("Entregador não encontrado.");
    return deliverer;
  }
}


