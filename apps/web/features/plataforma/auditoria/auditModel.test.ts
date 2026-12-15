import { PLATFORM_AUDIT_ACTION_KEYS } from "@meucardapio/shared-types";
import { describe, expect, it } from "vitest";
import { formatCents } from "@/shared/format/money";
import {
  actionLabel,
  actionOptionLabel,
  actionsForKind,
  auditDetails,
  auditFiltersSearch,
  PLATFORM_ACTION_LABEL,
  readAuditFilters,
  reasonCaption,
  storeAuditHref,
} from "./auditModel";

const plans = { PRO: "Pro", BASICO: "Básico" };
const details = (action: string, metadata: Record<string, string | number | boolean | null>) => auditDetails({ action, metadata }, plans);

describe("auditoria da plataforma: textos", () => {
  it("toda ação da lista tem frase na voz da equipe; ação desconhecida não aparece só como código", () => {
    for (const action of PLATFORM_AUDIT_ACTION_KEYS) expect(PLATFORM_ACTION_LABEL[action]).toMatch(/^[a-zà-ú]/);
    expect(actionLabel("store.suspend")).toBe("suspendeu a loja");
    expect(actionLabel("coisa.nova")).toBe("outra ação (coisa.nova)");
    expect(actionOptionLabel("subscription.manual_payment")).toBe("Registrou pagamento da assinatura");
  });

  it("ações por aba: 'Tudo' lista todas; as outras, só as do tipo", () => {
    expect(actionsForKind("all")).toHaveLength(PLATFORM_AUDIT_ACTION_KEYS.length);
    expect(actionsForKind("access")).toEqual(["platform.login", "platform.totp_enabled", "platform.password_set"]);
    expect(actionsForKind("change")).toContain("subscription.manual_payment");
    expect(actionsForKind("change")).not.toContain("store.view");
  });

  it("pagamento manual: plano pelo nome, meses, valor, forma, data paga e novo vencimento", () => {
    expect(details("subscription.manual_payment", {
      planCode: "PRO", periods: 3, amountCents: 29700, method: "PIX", paidAt: "2026-12-10T15:00:00.000Z", currentPeriodEnd: "2027-03-10T15:00:00.000Z",
    })).toBe(`Pro, 3 meses, ${formatCents(29700)} por Pix direto · pago em 10/12/2026 · vale até 10/03/2027`);
    expect(details("subscription.manual_payment", { planCode: "SUMIU", periods: 1 })).toBe("SUMIU, 1 mês");
    expect(reasonCaption("subscription.manual_payment")).toBe("Observação");
    expect(reasonCaption("store.suspend")).toBe("Motivo");
  });

  it("troca de plano, teste estendido, créditos e consultas", () => {
    expect(details("subscription.change_plan", { from: "BASICO", to: "PRO" })).toBe("Básico → Pro");
    expect(details("subscription.change_plan", { from: null, to: "PRO" })).toBe("sem plano → Pro");
    expect(details("subscription.courtesy", { planCode: "PRO", until: "2028-12-16T02:59:59.000Z" })).toMatch(/^Pro · sem cobrança até /);
    expect(details("subscription.extend_trial", { days: 7, trialEndsAt: "2026-12-21T12:00:00.000Z" })).toBe("+7 dias · teste até 21/12/2026");
    expect(details("credits.change", { delta: 500, reason: "PURCHASE", large: false })).toBe("+500 créditos (compra)");
    expect(details("credits.change", { delta: -1, reason: "ADJUST", large: true })).toBe("−1 crédito (ajuste) · valor alto");
    expect(details("business.view", { dueDays: 7 })).toBe("vencimento em até 7 dias");
    expect(details("business.accounts", { group: "overdue", hasQuery: true, page: 2 })).toBe("aba Devendo · com busca · página 2");
    expect(details("stores.list", { hasQuery: false, page: 1 })).toBe("");
    expect(details("platform_audit.view", { kind: "change", action: "store.suspend", byPerson: true, from: "2026-12-01", to: null, page: 1 }))
      .toBe("aba Alterações · ação: suspendeu a loja · por pessoa · período 01/12/2026 a …");
    expect(details("notice.publish", { noticeId: "n1" })).toBe("");
  });
});

describe("auditoria da plataforma: filtros na URL", () => {
  it("equipe: quem, papel antes e depois, convite ou senha nova", () => {
    expect(details("team.invite", { memberId: "m1", email: "bia@vitry.test", role: "SUPPORT" })).toBe("bia@vitry.test · Suporte");
    expect(details("team.change_role", { email: "bia@vitry.test", from: "SUPPORT", to: "ADMIN" })).toBe("bia@vitry.test · Suporte → Administrador");
    expect(details("team.disable", { email: "bia@vitry.test", role: "SUPPORT" })).toBe("bia@vitry.test");
    expect(details("team.password_link", { email: "bia@vitry.test", purpose: "reset" })).toBe("bia@vitry.test · senha nova");
    expect(details("platform.password_set", { purpose: "invite" })).toBe("primeira senha (convite)");
  });

  it("parceiros: quem, o que mudou, vínculo da loja, implementação e pagamento ao parceiro", () => {
    expect(details("partner.create", { partnerId: "p1", name: "Maria Souza", code: "MARIA-7K3P" })).toBe("Maria Souza · código MARIA-7K3P");
    expect(details("partner.update", { partnerId: "p1", name: "Maria Souza", changed: "pixKey,phone" })).toBe("Maria Souza · mudou: chave Pix, telefone");
    expect(details("partner.disable", { partnerId: "p1", name: "Maria Souza" })).toBe("Maria Souza");
    expect(details("store.partner_link", { from: null, fromName: null, to: "p1", toName: "Maria Souza" })).toBe("sem parceiro → Maria Souza");
    expect(details("store.implementation_payment", { amountCents: 150000, method: "PIX", paidAt: "2026-12-10T15:00:00.000Z", partnerId: "p1", partnerCommissionCents: 45000 }))
      .toBe(`${formatCents(150000)} por Pix direto · pago em 10/12/2026 · comissão do parceiro ${formatCents(45000)}`);
    expect(details("store.implementation_payment", { amountCents: 99900, method: "PIX", partnerCommissionCents: null })).toBe(`${formatCents(99900)} por Pix direto · sem parceiro`);
    expect(details("partner.payout", { name: "Maria Souza", amountCents: 31000, method: "TRANSFERENCIA", commissions: 2, until: "2026-12-11T02:59:59.999Z" }))
      .toBe(`Maria Souza · ${formatCents(31000)} por Transferência · 2 comissões · ganhas até 10/12/2026`);
    expect(details("subscription.manual_payment", { planCode: "PRO", periods: 1, amountCents: 25000, partnerCommissionCents: 1250 }))
      .toBe(`Pro, 1 mês, ${formatCents(25000)} · comissão do parceiro ${formatCents(1250)}`);
    expect(reasonCaption("partner.payout")).toBe("Observação");
    expect(reasonCaption("store.partner_link")).toBe("Motivo");
  });

  it("lê só valores válidos; o resto volta ao padrão (alterações, página 1)", () => {
    expect(readAuditFilters(new URLSearchParams(""))).toEqual({ kind: "change", page: 1 });
    expect(readAuditFilters(new URLSearchParams("tipo=all&acao=store.suspend&pessoa=adm1&loja=loja1&de=2026-12-01&ate=2026-12-10&pagina=3"))).toEqual({
      kind: "all", action: "store.suspend", adminId: "adm1", storeId: "loja1", from: "2026-12-01", to: "2026-12-10", page: 3,
    });
    expect(readAuditFilters(new URLSearchParams("tipo=tudo&acao=apagar.tudo&de=01/12/2026&pagina=-2&pessoa=%20"))).toEqual({ kind: "change", page: 1 });
  });

  it("escreve a URL curta e volta ao mesmo filtro", () => {
    const filters = { kind: "read" as const, adminId: "adm1", from: "2026-12-01", page: 2 };
    expect(auditFiltersSearch(filters)).toBe("tipo=read&pessoa=adm1&de=2026-12-01&pagina=2");
    expect(readAuditFilters(new URLSearchParams(auditFiltersSearch(filters)))).toEqual(filters);
    expect(auditFiltersSearch({ kind: "change", page: 1 })).toBe("");
    expect(storeAuditHref("loja 1")).toBe("/plataforma/auditoria?tipo=all&loja=loja+1");
  });
});
