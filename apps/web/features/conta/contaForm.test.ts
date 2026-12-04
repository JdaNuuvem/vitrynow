import { describe, expect, it } from "vitest";
import { socialUrl } from "./contaForm";

describe("redes sociais escritas do jeito do dono (FACIL)", () => {
  it("@perfil vira o endereço completo de cada rede", () => {
    expect(socialUrl("@lanchonete.da.ana", "instagram")).toBe("https://instagram.com/lanchonete.da.ana");
    expect(socialUrl("lanchonetedaana", "facebook")).toBe("https://facebook.com/lanchonetedaana");
    expect(socialUrl("@ana_lanches", "tiktok")).toBe("https://www.tiktok.com/@ana_lanches");
  });

  it("endereço sem https ganha https; http vira https; https fica como está", () => {
    expect(socialUrl("instagram.com/ana", "instagram")).toBe("https://instagram.com/ana");
    expect(socialUrl("www.ana.com.br", "site")).toBe("https://www.ana.com.br");
    expect(socialUrl("http://ana.com.br", "site")).toBe("https://ana.com.br");
    expect(socialUrl("https://instagram.com/ana", "instagram")).toBe("https://instagram.com/ana");
  });

  it("vazio continua vazio; o que não dá para entender vai como está (a API explica)", () => {
    expect(socialUrl("   ", "instagram")).toBe("");
    expect(socialUrl("minha loja", "instagram")).toBe("minha loja");
    expect(socialUrl("ana", "site")).toBe("ana");
  });
});
