import type { PlatformTeamMember } from "@meucardapio/shared-types";
import { describe, expect, it } from "vitest";
import { platformDate } from "../PlatformUi";
import { actionsFor, actionTitle, linkSentMessage, statusNote } from "./teamModel";

const member = (overrides: Partial<PlatformTeamMember> = {}): PlatformTeamMember => ({
  id: "m1", email: "bia@vitry.test", role: "SUPPORT", status: "active", createdAt: "2026-12-01T12:00:00.000Z",
  lastLoginAt: null, pendingLink: null, you: false, ...overrides,
});

describe("equipe da plataforma: regras de tela", () => {
  it("oferece só o que a API aceita: nada na própria conta, só devolver para quem está sem acesso", () => {
    expect(actionsFor(member({ you: true }))).toEqual([]);
    expect(actionsFor(member({ status: "disabled" }))).toEqual(["enable"]);
    expect(actionsFor(member())).toEqual(["role", "password_link", "reset_2fa", "disable"]);
    expect(actionsFor(member({ status: "needs_app" }))).not.toContain("reset_2fa");
    expect(actionsFor(member({ status: "invite_expired" }))[0]).toBe("password_link");
  });

  it("o link de senha vira 'Reenviar convite' para quem ainda não criou a senha", () => {
    expect(actionTitle("password_link", member({ status: "invited" }))).toBe("Reenviar convite");
    expect(actionTitle("password_link", member({ status: "invite_expired" }))).toBe("Reenviar convite");
    expect(actionTitle("password_link", member())).toBe("Mandar link de senha nova");
  });

  it("explica o que falta e até quando vale o link", () => {
    const expiresAt = "2026-12-15T15:00:00.000Z";
    expect(statusNote(member({ status: "invited", pendingLink: { purpose: "invite", expiresAt } }))).toBe(`O link vale até ${platformDate(expiresAt)}.`);
    expect(statusNote(member({ status: "invite_expired" }))).toMatch(/Mande outro convite/);
    expect(statusNote(member({ status: "needs_app" }))).toMatch(/app autenticador/);
    expect(statusNote(member({ pendingLink: { purpose: "reset", expiresAt } }))).toBe(`Link de senha nova vale até ${platformDate(expiresAt)}.`);
    expect(statusNote(member())).toBeNull();
  });

  it("avisa quando o e-mail não saiu", () => {
    expect(linkSentMessage("bia@vitry.test", true, true)).toBe("Convite enviado para bia@vitry.test. Vale por 24 horas.");
    expect(linkSentMessage("bia@vitry.test", false, false)).toMatch(/^O link para bia@vitry.test foi criado, mas o e-mail não saiu/);
  });
});
