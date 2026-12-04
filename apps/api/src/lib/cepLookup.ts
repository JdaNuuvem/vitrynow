import { BR_STATES, type CepLookupView } from "@meucardapio/shared-types";
import { getJson } from "./httpJson";

// Busca de endereço pelo CEP (ViaCEP: público, sem chave). A chamada sai do SERVIDOR: o CSP do painel só deixa o
// navegador falar com a própria API. Falhou ou demorou? O dono preenche à mão; nada trava o cadastro.
const TIMEOUT_MS = 4000;
const baseUrl = () => process.env.CEP_LOOKUP_URL ?? "https://viacep.com.br/ws";

export type CepLookup = { ok: true; address: CepLookupView["address"] } | { ok: false; reason: "NOT_FOUND" | "UNAVAILABLE" };

const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const isState = (value: string): value is (typeof BR_STATES)[number] => (BR_STATES as readonly string[]).includes(value);

/** `cep` já com 8 dígitos (validado por quem chama). */
export async function lookupCep(cep: string): Promise<CepLookup> {
  try {
    const response = await getJson(`${baseUrl()}/${cep}/json/`, TIMEOUT_MS);
    if (response.status === 400 || response.status === 404) return { ok: false, reason: "NOT_FOUND" };
    if (response.status < 200 || response.status >= 300) return { ok: false, reason: "UNAVAILABLE" };
    const body = response.body as Record<string, unknown> | null;
    if (!body || body.erro) return { ok: false, reason: "NOT_FOUND" };
    const state = text(body.uf, 2).toUpperCase();
    if (!isState(state)) return { ok: false, reason: "NOT_FOUND" };
    return { ok: true, address: { cep, street: text(body.logradouro, 120), district: text(body.bairro, 80), city: text(body.localidade, 80), state } };
  } catch {
    return { ok: false, reason: "UNAVAILABLE" };
  }
}
