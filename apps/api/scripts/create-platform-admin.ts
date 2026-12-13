// Cria (ou redefine a senha de) uma conta da EQUIPE da plataforma (API-25). Nada de credencial no código ou no argumento:
//   PLATFORM_ADMIN_EMAIL=... PLATFORM_ADMIN_PASSWORD=... [PLATFORM_ADMIN_ROLE=ADMIN|SUPPORT] pnpm --filter @meucardapio/api exec tsx scripts/create-platform-admin.ts
// Usa o DATABASE_URL do ambiente. Senha com no mínimo 12 caracteres. Não imprime a senha.
// App autenticador perdido (celular trocado): PLATFORM_ADMIN_EMAIL=... PLATFORM_ADMIN_RESET_2FA=true (sem senha) desliga o app da conta
// e derruba as sessões; a próxima entrada mostra um QR novo. Com senha junto, também redefine a senha.
import { prisma } from "@meucardapio/db";
import { bcryptPasswordHasher } from "../src/shared/passwordHasher";

const TOTP_OFF = { totpSecret: null, totpPendingSecret: null, totpLastStep: null, totpEnabledAt: null };

async function main() {
  const email = (process.env.PLATFORM_ADMIN_EMAIL ?? "").trim().toLowerCase();
  const password = process.env.PLATFORM_ADMIN_PASSWORD ?? "";
  const resetTwoFactor = process.env.PLATFORM_ADMIN_RESET_2FA === "true";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("PLATFORM_ADMIN_EMAIL inválido");

  if (resetTwoFactor && !password) {
    const admin = await prisma.platformAdmin.update({ where: { email }, data: { ...TOTP_OFF, tokenVersion: { increment: 1 } } });
    console.log(`app autenticador desligado: ${admin.email}. A próxima entrada mostra um QR novo.`);
    return;
  }

  const role = process.env.PLATFORM_ADMIN_ROLE === "ADMIN" ? "ADMIN" : "SUPPORT";
  if (password.length < 12) throw new Error("PLATFORM_ADMIN_PASSWORD precisa ter 12 caracteres ou mais");
  const passwordHash = await bcryptPasswordHasher.hash(password, "script");
  const admin = await prisma.platformAdmin.upsert({
    where: { email },
    create: { email, passwordHash, role },
    update: { passwordHash, role, disabledAt: null, tokenVersion: { increment: 1 }, ...(resetTwoFactor ? TOTP_OFF : {}) },
  });
  console.log(`conta da plataforma pronta: ${admin.email} (${admin.role})${resetTwoFactor ? "; app autenticador desligado (QR novo na próxima entrada)" : ""}`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
