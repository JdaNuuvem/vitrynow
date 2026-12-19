using System;

namespace MeuCardapio.PrintClient.Services
{
    // Endereço da Vitry: o lojista NUNCA digita nem vê. API e painel ficam na mesma origem em produção (Caddy).
    // Só para desenvolvimento: as variáveis de ambiente VITRY_API_URL e VITRY_WEB_URL (mesma política de URL: https, ou http só em localhost).
    public static class VitryServer
    {
        public const string Production = "https://app.vitryfood.com.br";

        public static string Api { get { return Resolve(Environment.GetEnvironmentVariable("VITRY_API_URL")); } }
        public static string Web { get { return Resolve(Environment.GetEnvironmentVariable("VITRY_WEB_URL")); } }

        // Valor ausente ou recusado pela política cai em produção: a chave nunca vai para um endereço inseguro.
        public static string Resolve(string custom)
        {
            return ApiUrlPolicy.IsAllowed(custom) ? custom.Trim().TrimEnd('/') : Production;
        }
    }
}
