import { defineConfig } from "vitest/config";
import { assertTestDatabaseUrl, describeDb } from "./tests/dbGuard";

// INF-14/INF-16: a suíte APAGA tabelas (resetDb). Ela nunca escolhe um banco por conta própria: exige TEST_DATABASE_URL
// e só aceita um Postgres de teste local (host e porta em lista explícita, nome terminado em _test). A regra fica em
// tests/dbGuard.ts, testada em tests/unit/db-guard.test.ts, e o resetDb() a confere de novo antes de apagar.

const testDatabaseUrl = assertTestDatabaseUrl(process.env.TEST_DATABASE_URL);
// A suíte SOBRESCREVE DATABASE_URL pela de teste. Isso nunca é silencioso: se havia outra DATABASE_URL no ambiente
// (ex.: a do dev), avisa qual foi ignorada e qual banco a suíte vai usar (sem credenciais).
if (process.env.DATABASE_URL && process.env.DATABASE_URL !== testDatabaseUrl) {
  console.warn(
    `[vitest.config] AVISO: DATABASE_URL (${describeDb(process.env.DATABASE_URL)}) foi IGNORADA; a suíte usa TEST_DATABASE_URL (${describeDb(testDatabaseUrl)}).`,
  );
}

export default defineConfig({
  test: {
    env: {
      NODE_ENV: "test",
      DATABASE_URL: testDatabaseUrl,
      JWT_SECRET: "test-secret-nao-use-em-producao",
      MP_WEBHOOK_SECRET: "test-webhook-secret",
      // AbacatePay (cobranças da plataforma) "configurada": sem a chave a mensalidade e a compra de créditos ficam 503/escondidas.
      // O Pix e a consulta são sempre mockados nos testes (nada sai para a rede).
      ABACATEPAY_API_KEY: "abacate_test_chave_de_teste",
      ABACATEPAY_WEBHOOK_SECRET: "test-abacate-webhook-secret",
      // SEC-34: a faixa de hash de senha mede "metade do threadpool"; fixo aqui (e no compose) para o tamanho não variar de máquina para máquina.
      UV_THREADPOOL_SIZE: "4",
    },
    fileParallelism: false,
    // Folga para máquina carregada (CI, várias suítes em paralelo): testes simples chegaram a levar 19-37 s e um estouro de 15 s derrubava os seguintes em
    // cascata (orders-state, payments-webhook, storefront-order, qa-probes D11, cashier-rules CA-CX-28). Só o PRAZO muda; nenhuma asserção.
    hookTimeout: 60000,
    testTimeout: 45000,
  },
});
