import http from "node:http";
import https from "node:https";

// GET de JSON para serviço público de fora (ex.: CEP). Usa http/https do Node em vez do fetch para poder dar mais tempo
// a CADA endereço (IPv6/IPv4) na conexão: em rede lenta o padrão do Node (250 ms por endereço) desiste antes de conectar
// e o fetch devolve ETIMEDOUT em ~0,3 s, mesmo com o serviço no ar. Só esta chamada muda; o resto da API segue o padrão.
const MAX_BODY_BYTES = 64 * 1024;
const PER_ADDRESS_MS = 2000;

export function getJson(url: string, timeoutMs: number): Promise<{ status: number; body: unknown }> {
  const client = url.startsWith("https:") ? https : http;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => request.destroy(new Error("timeout")), timeoutMs);
    const options = { headers: { accept: "application/json" }, autoSelectFamilyAttemptTimeout: PER_ADDRESS_MS } as http.RequestOptions;
    const request = client.get(url, options, (response) => {
      const chunks: Buffer[] = [];
      let size = 0;
      response.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) request.destroy(new Error("resposta grande demais"));
        else chunks.push(chunk);
      });
      response.on("end", () => {
        clearTimeout(timer);
        let body: unknown = null;
        try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { body = null; }
        resolve({ status: response.statusCode ?? 0, body });
      });
      response.on("error", (error) => { clearTimeout(timer); reject(error); });
    });
    request.on("error", (error) => { clearTimeout(timer); reject(error); });
  });
}
