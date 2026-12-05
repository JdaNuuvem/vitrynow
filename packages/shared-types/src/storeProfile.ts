import { z } from "zod";
import { textField } from "./text";

// PERFIL DA LOJA (onboarding da primeira entrada): documento (CPF ou CNPJ), endereço com CEP e a chave PIX que a loja
// usa para receber. Fonte ÚNICA das regras: a API valida com estes schemas e o painel usa as mesmas funções para
// máscara e aviso na hora. O "copia e cola" do PIX (BR Code) também nasce aqui.

const onlyDigits = (v: string) => v.replace(/\D/g, "");
/** CNPJ alfanumérico (Receita Federal, a partir de jul/2026): 12 caracteres 0-9/A-Z + 2 dígitos verificadores. */
const cleanCnpj = (v: string) => v.toUpperCase().replace(/[^0-9A-Z]/g, "");

export function isValidCpf(raw: string): boolean {
  const cpf = onlyDigits(raw);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  const digit = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(cpf[i]) * (len + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return digit(9) === Number(cpf[9]) && digit(10) === Number(cpf[10]);
}

export function isValidCnpj(raw: string): boolean {
  const cnpj = cleanCnpj(raw);
  if (!/^[0-9A-Z]{12}\d{2}$/.test(cnpj) || /^(\d)\1{13}$/.test(cnpj)) return false;
  const value = (c: string) => c.charCodeAt(0) - 48; // regra da Receita: valor ASCII − 48 (dígito = ele mesmo; A = 17…)
  const digit = (len: number) => {
    let sum = 0;
    let weight = len - 7; // 5,4,3,2,9,8,… (12 posições) e 6,5,4,3,2,9,… (13 posições)
    for (let i = 0; i < len; i++) {
      sum += value(cnpj[i]) * weight;
      weight = weight === 2 ? 9 : weight - 1;
    }
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return digit(12) === Number(cnpj[12]) && digit(13) === Number(cnpj[13]);
}

export type TaxIdKind = "CPF" | "CNPJ";
/** CPF (11 dígitos) ou CNPJ (14 caracteres); `null` = ainda incompleto ou inválido. */
export function taxIdKind(raw: string): TaxIdKind | null {
  if (isValidCpf(raw)) return "CPF";
  if (isValidCnpj(raw)) return "CNPJ";
  return null;
}
/** Forma guardada: só dígitos (CPF) ou dígitos/letras maiúsculas (CNPJ). */
export const normalizeTaxId = (raw: string) => cleanCnpj(raw);

/** Máscara enquanto digita: 000.000.000-00 até 11; depois 00.000.000/0000-00. */
export function formatTaxId(raw: string): string {
  const v = cleanCnpj(raw).slice(0, 14);
  if (v.length <= 11 && /^\d*$/.test(v)) {
    return v.replace(/^(\d{3})(\d)/, "$1.$2").replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3").replace(/\.(\d{3})(\d{1,2})$/, ".$1-$2");
  }
  return v.replace(/^(\w{2})(\w)/, "$1.$2").replace(/^(\w{2})\.(\w{3})(\w)/, "$1.$2.$3").replace(/\.(\w{3})(\w)/, ".$1/$2").replace(/\/(\w{4})(\w{1,2})$/, "/$1-$2");
}

export const TAX_ID_INVALID_MESSAGE = "Confira o CPF ou CNPJ: os números não batem.";
export const taxIdSchema = z.string().trim().max(20).refine((v) => taxIdKind(v) !== null, TAX_ID_INVALID_MESSAGE).transform(normalizeTaxId);

// ---------- Endereço ----------
export const BR_STATES = ["AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA", "MG", "MS", "MT", "PA", "PB", "PE", "PI", "PR", "RJ", "RN", "RO", "RR", "RS", "SC", "SE", "SP", "TO"] as const;
export const cepSchema = z.string().trim().transform(onlyDigits).refine((v) => v.length === 8, "O CEP tem 8 números.");
export const formatCep = (raw: string) => onlyDigits(raw).slice(0, 8).replace(/^(\d{5})(\d)/, "$1-$2");

export const storeAddressSchema = z.object({
  cep: cepSchema,
  street: textField({ max: 120, min: 1 }),
  number: textField({ max: 20, min: 1 }),
  complement: textField({ max: 60 }).optional(),
  district: textField({ max: 80, min: 1 }),
  city: textField({ max: 80, min: 1 }),
  state: z.enum(BR_STATES),
}).strict();
export type StoreAddress = z.infer<typeof storeAddressSchema>;

/** Texto que aparece no cardápio e no recibo (Store.address): "Rua X, 123 - Sala 2 - Centro, Niterói/RJ - CEP 24000-000". */
export function formatStoreAddress(a: StoreAddress): string {
  const first = [a.street, a.number].filter(Boolean).join(", ");
  return [first, a.complement?.trim() || null, `${a.district}, ${a.city}/${a.state}`, `CEP ${formatCep(a.cep)}`].filter(Boolean).join(" - ");
}

// ---------- Chave PIX ----------
export const PIX_KEY_TYPES = ["CPF", "CNPJ", "EMAIL", "PHONE", "RANDOM"] as const;
export type PixKeyType = (typeof PIX_KEY_TYPES)[number];
export const PIX_KEY_TYPE_LABEL: Record<PixKeyType, string> = { CPF: "CPF", CNPJ: "CNPJ", EMAIL: "E-mail", PHONE: "Celular", RANDOM: "Chave aleatória" };

/** Chave no formato do PIX (DICT): CPF/CNPJ sem pontuação, e-mail minúsculo, celular +55DDDNÚMERO, aleatória em minúsculas. `null` = inválida. */
export function normalizePixKey(type: PixKeyType, raw: string): string | null {
  const v = raw.trim();
  switch (type) {
    case "CPF": return isValidCpf(v) ? onlyDigits(v) : null;
    case "CNPJ": return isValidCnpj(v) ? cleanCnpj(v) : null;
    case "EMAIL": {
      const email = v.toLowerCase();
      return email.length <= 77 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
    }
    case "PHONE": {
      let d = onlyDigits(v);
      if (d.length === 13 && d.startsWith("55")) d = d.slice(2);
      return /^[1-9]{2}9\d{8}$/.test(d) || /^[1-9]{2}[2-5]\d{7}$/.test(d) ? `+55${d}` : null;
    }
    case "RANDOM": {
      const k = v.toLowerCase();
      return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(k) ? k : null;
    }
  }
}

export const PIX_KEY_INVALID_MESSAGE: Record<PixKeyType, string> = {
  CPF: "Confira o CPF da chave PIX.",
  CNPJ: "Confira o CNPJ da chave PIX.",
  EMAIL: "Confira o e-mail da chave PIX.",
  PHONE: "Confira o celular da chave PIX: DDD e número, ex. (21) 99999-9999.",
  RANDOM: "Cole a chave aleatória inteira, como aparece no app do banco (com os tracinhos).",
};

/** Nome e cidade de quem recebe, como o PIX exige: sem acento, só letras/números/espaço, até 25 e 15 caracteres. */
export const pixText = (raw: string, max: number) =>
  raw.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9 ]/g, " ").replace(/\s+/g, " ").trim().slice(0, max).trim();

export const storePixSchema = z.object({
  type: z.enum(PIX_KEY_TYPES),
  key: z.string().trim().min(1).max(120),
  receiverName: z.string().trim().max(60),
  city: z.string().trim().max(60),
}).strict().transform((v, ctx) => {
  const key = normalizePixKey(v.type, v.key);
  if (!key) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["key"], message: PIX_KEY_INVALID_MESSAGE[v.type] });
    return z.NEVER;
  }
  const receiverName = pixText(v.receiverName, 25);
  const city = pixText(v.city, 15);
  if (!receiverName) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["receiverName"], message: "Informe o nome de quem recebe (como está no banco)." });
  if (!city) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["city"], message: "Informe a cidade de quem recebe." });
  return { type: v.type, key, receiverName, city };
});
export type StorePix = z.output<typeof storePixSchema>;

// ---------- Perfil (rota PUT /api/store/profile) ----------
// Cada parte é opcional (o assistente salva um passo por vez); `pix: null` tira a chave PIX.
export const updateStoreProfileSchema = z.object({
  taxId: taxIdSchema.optional(),
  address: storeAddressSchema.optional(),
  pix: storePixSchema.nullable().optional(),
}).strict().refine((v) => Object.keys(v).length > 0, "nada para alterar");
export type UpdateStoreProfileInput = z.input<typeof updateStoreProfileSchema>;

// ---------- "Copia e cola" do PIX (BR Code estático, manual do Banco Central) ----------
const emv = (id: string, value: string) => `${id}${String(value.length).padStart(2, "0")}${value}`;

/** CRC16-CCITT (polinômio 0x1021, início 0xFFFF), como o BR Code pede no campo 63. */
export function crc16(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/**
 * BR Code do PIX para um valor: o cliente lê o QR ou cola no app do banco e o valor já vem preenchido.
 * `txid` = identificador que aparece no extrato da loja (até 25 letras/números; ex.: o código do pedido).
 */
export function pixBrCode(input: { key: string; receiverName: string; city: string; amountCents?: number; txid?: string; description?: string }): string {
  const account = emv("00", "br.gov.bcb.pix") + emv("01", input.key) + (input.description ? emv("02", pixText(input.description, 40)) : "");
  const txid = (input.txid ?? "").replace(/[^A-Za-z0-9]/g, "").slice(0, 25) || "***";
  const body =
    emv("00", "01") +
    (input.amountCents ? emv("01", "12") : "") +
    emv("26", account) +
    emv("52", "0000") +
    emv("53", "986") +
    (input.amountCents ? emv("54", (input.amountCents / 100).toFixed(2)) : "") +
    emv("58", "BR") +
    emv("59", pixText(input.receiverName, 25)) +
    emv("60", pixText(input.city, 15)) +
    emv("62", emv("05", txid)) +
    "6304";
  return body + crc16(body);
}

// ---------- Assistente da primeira entrada ----------
/** Passos do assistente, na ordem da tela. Os ESSENCIAIS deixam o lembrete aceso até serem feitos. */
/** AREA = bairros de entrega (logo depois do endereço: a busca de bairros ao redor parte dele). */
export const STORE_SETUP_STEPS = ["STORE", "ADDRESS", "AREA", "PAYMENT", "APPEARANCE", "HOURS"] as const;
export type StoreSetupStep = (typeof STORE_SETUP_STEPS)[number];
export const STORE_SETUP_ESSENTIAL: readonly StoreSetupStep[] = ["STORE", "ADDRESS", "PAYMENT"];

/** Resposta de GET/POST /api/store/profile. */
export type StoreProfileView = {
  profile: {
    taxId: string | null;
    address: StoreAddress | null;
    pix: StorePix | null;
    mercadoPagoConnected: boolean;
  };
  wizard: {
    /** null = o dono ainda não passou pelo assistente: o painel abre ele sozinho. */
    seenAt: string | null;
    steps: Record<StoreSetupStep, boolean>;
    essentialsDone: boolean;
  };
};

/** Resposta de GET /api/cep/:cep (o endereço que o CEP achou; o número o dono completa). */
export type CepLookupView = { address: { cep: string; street: string; district: string; city: string; state: (typeof BR_STATES)[number] } };
