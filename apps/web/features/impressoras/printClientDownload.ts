// Instalador do programa da impressora (apps/print-client), servido pelo próprio app: o arquivo fica em
// apps/web/public/downloads/ e é trocado por apps/print-client/tools/publish-web.ps1 a cada versão (ver o README do print-client).
// O nome é sempre o mesmo: versão nova não mexe aqui. Teste: o arquivo existe e é um executável do Windows.
export const PRINT_CLIENT_DOWNLOAD_URL = "/downloads/Vitry-Impressao-Setup.exe";
