import { describe, expect, it } from "vitest";
import { clearPartnerReferral, readPartnerReferral } from "./partnerReferral";

function memoryStorage() {
  const data = new Map<string, string>();
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
}

describe("link do parceiro no cadastro", () => {
  const now = Date.parse("2026-12-14T12:00:00.000Z");

  it("lê ?parceiro= (normaliza para maiúsculas) e guarda por 30 dias", () => {
    const storage = memoryStorage();
    expect(readPartnerReferral("?parceiro=%20maria-7k3p%20", storage, now)).toBe("MARIA-7K3P");
    expect(readPartnerReferral("", storage, now + 29 * 86_400_000)).toBe("MARIA-7K3P");
    expect(readPartnerReferral("", storage, now + 31 * 86_400_000)).toBeNull();
    expect(storage.data.size).toBe(0); // vencido: apagado
  });

  it("código com formato inválido é ignorado e não sobrescreve o guardado", () => {
    const storage = memoryStorage();
    readPartnerReferral("?parceiro=ANA-CENTRO", storage, now);
    expect(readPartnerReferral("?parceiro=<script>", storage, now)).toBeNull();
    expect(readPartnerReferral("", storage, now)).toBe("ANA-CENTRO");
  });

  it("sem armazenamento (ou guardado corrompido) não quebra", () => {
    expect(readPartnerReferral("?parceiro=ANA-CENTRO", null, now)).toBe("ANA-CENTRO");
    const storage = memoryStorage();
    storage.data.set("vitry:parceiro", "{quebrado");
    expect(readPartnerReferral("", storage, now)).toBeNull();
  });
});

describe("A25: a indicação vale para um cadastro", () => {
  it("depois do cadastro concluído, o código sai do navegador", () => {
    const storage = memoryStorage();
    expect(readPartnerReferral("?parceiro=MARIA-7K3P", storage)).toBe("MARIA-7K3P");
    clearPartnerReferral(storage);
    expect(readPartnerReferral("", storage)).toBeNull();
  });
});
