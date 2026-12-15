// @vitest-environment node
import { openSync, readSync, closeSync, existsSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isReservedSlug } from "@meucardapio/shared-types";
import { describe, expect, it } from "vitest";
import { PRINT_CLIENT_DOWNLOAD_URL } from "./printClientDownload";

// O botão "Baixar para Windows" aponta para um arquivo do próprio app (public/): sem ele, o lojista baixa um 404.
const publicDir = fileURLToPath(new URL("../../public", import.meta.url));

describe("instalador do programa da impressora servido pelo app", () => {
  it("o link é um caminho de public/downloads com o nome fixo do instalador", () => {
    expect(PRINT_CLIENT_DOWNLOAD_URL).toBe("/downloads/Vitry-Impressao-Setup.exe");
    expect(isReservedSlug("downloads")).toBe(true);
  });

  it("o arquivo existe e é um executável do Windows (cabeçalho MZ), não um arquivo vazio ou de texto", () => {
    const file = publicDir + PRINT_CLIENT_DOWNLOAD_URL;
    expect(existsSync(file)).toBe(true);
    expect(statSync(file).size).toBeGreaterThan(500_000);
    const header = Buffer.alloc(2);
    const fd = openSync(file, "r");
    try { readSync(fd, header, 0, 2, 0); } finally { closeSync(fd); }
    expect(header.toString("latin1")).toBe("MZ");
  });
});
