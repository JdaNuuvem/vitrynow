import { afterEach, describe, expect, it } from "vitest";
import { IFOOD_ENABLED } from "@meucardapio/shared-types";
import { registeredJobs } from "../../src/jobs/registry";
import { ORDER_FLOW_EDGES, ORDER_FLOW_NODES } from "../../src/lib/health/orderFlow";
import { ifoodClient, ifoodConfig, setIfoodClientForTests } from "../../src/modules/ifood/ifood.client";

// Chave única do iFood (decisão do dono, 16/12/2026): `IFOOD_ENABLED` em shared-types. Desligada, a API não agenda os jobs,
// não liga loja nenhuma (cliente nulo mesmo com credenciais) e a Saúde da plataforma não desenha o passo do iFood.
// Os testes seguem a chave: religar = trocar a constante, sem mexer aqui.

const CREDENTIALS = { IFOOD_CLIENT_ID: "cid", IFOOD_CLIENT_SECRET: "secret" } as NodeJS.ProcessEnv;

describe("chave IFOOD_ENABLED", () => {
  afterEach(() => setIfoodClientForTests(undefined));

  it("credenciais sozinhas não ligam o iFood: a chave manda", () => {
    expect(ifoodConfig(CREDENTIALS, false)).toBeNull();
    expect(ifoodConfig(CREDENTIALS, true)).toMatchObject({ clientId: "cid", clientSecret: "secret", baseUrl: "https://merchant-api.ifood.com.br" });
    expect(ifoodConfig({}, true)).toBeNull();
    expect(ifoodConfig(CREDENTIALS) !== null).toBe(IFOOD_ENABLED);
  });

  it("o cliente do processo segue a chave mesmo com as credenciais no ambiente", () => {
    const before = { id: process.env.IFOOD_CLIENT_ID, secret: process.env.IFOOD_CLIENT_SECRET };
    process.env.IFOOD_CLIENT_ID = "cid";
    process.env.IFOOD_CLIENT_SECRET = "secret";
    try {
      setIfoodClientForTests(undefined);
      expect(ifoodClient() !== null).toBe(IFOOD_ENABLED);
    } finally {
      if (before.id === undefined) delete process.env.IFOOD_CLIENT_ID; else process.env.IFOOD_CLIENT_ID = before.id;
      if (before.secret === undefined) delete process.env.IFOOD_CLIENT_SECRET; else process.env.IFOOD_CLIENT_SECRET = before.secret;
    }
  });

  it("os jobs ifood.poll e ifood.sync só são registrados com a chave ligada", () => {
    const names = registeredJobs.map((job) => job.name);
    expect(names.includes("ifood.poll")).toBe(IFOOD_ENABLED);
    expect(names.includes("ifood.sync")).toBe(IFOOD_ENABLED);
  });

  it("o caminho do pedido (Saúde da plataforma) só mostra o passo do iFood com a chave ligada", () => {
    expect(ORDER_FLOW_NODES.some((node) => node.id === "ifood")).toBe(IFOOD_ENABLED);
    expect(ORDER_FLOW_EDGES.some((edge) => edge.from === "ifood" || edge.to === "ifood")).toBe(IFOOD_ENABLED);
  });
});
