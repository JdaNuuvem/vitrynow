import { z } from "zod";

// VERIFICAÇÃO EM DUAS ETAPAS na entrada do painel (dono e equipe). Opcional: cada pessoa liga em "Minha loja".
// Jeitos: APP (Google Authenticator, Authy... código que muda a cada 30 s) ou EMAIL (código de 6 números no e-mail).
// Quem usa o app pode pedir o código por e-mail na hora de entrar (reserva), e sempre há 10 códigos de recuperação.

export const TWO_FACTOR_METHODS = ["APP", "EMAIL"] as const;
export type TwoFactorMethod = (typeof TWO_FACTOR_METHODS)[number];

/** Nome que aparece no app autenticador. */
export const TWO_FACTOR_ISSUER = "Vitry";
export const RECOVERY_CODE_COUNT = 10;

const sixDigits = z.string().trim().regex(/^\d{6}$/, "Digite os 6 números do código.");

/** "abcd-2345", "ABCD 2345" e "abcd2345" são o mesmo código de recuperação. */
export const normalizeRecoveryCode = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Segunda etapa da entrada: o ticket veio da resposta do login; `recovery` = código de recuperação em vez do de 6 números. */
export const loginTwoFactorSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("code"), ticket: z.string().min(20).max(200), code: sixDigits }),
  z.object({ kind: z.literal("recovery"), ticket: z.string().min(20).max(200), code: z.string().trim().min(8).max(20) }),
]);
export type LoginTwoFactorInput = z.infer<typeof loginTwoFactorSchema>;
export const loginTwoFactorEmailSchema = z.object({ ticket: z.string().min(20).max(200) });

/** Resposta do POST /auth/login: entrou direto, ou falta a segunda etapa. */
export type LoginResult =
  | { ok: true }
  | {
      twoFactorRequired: true;
      ticket: string;
      method: TwoFactorMethod;
      /** e-mail mascarado ("ma***@gmail.com"), para "mandamos o código para ..." */
      maskedEmail: string;
      /** EMAIL: o código já foi enviado. APP: só se a pessoa pedir. */
      emailSent: boolean;
    };

export const twoFactorPasswordSchema = z.object({ password: z.string().min(1).max(200) });
export const twoFactorAppConfirmSchema = z.object({ code: sixDigits });
export const twoFactorEmailConfirmSchema = z.object({ challengeId: z.string().min(10).max(64), code: sixDigits });

export type TwoFactorStatusView = { method: TwoFactorMethod | null; enabledAt: string | null; recoveryCodesLeft: number };
/** Para ligar pelo app: o QR leva `otpauthUrl`; `secret` é a chave para digitar à mão. */
export type TwoFactorAppSetupView = { otpauthUrl: string; secret: string };
export type TwoFactorEmailSetupView = { challengeId: string; maskedEmail: string };
/** Os códigos de recuperação só aparecem UMA vez (no servidor ficam só os resumos). */
export type TwoFactorRecoveryCodesView = { status: TwoFactorStatusView; recoveryCodes: string[] };
