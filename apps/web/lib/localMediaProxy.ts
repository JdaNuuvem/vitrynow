// Proxy de mídia do ambiente LOCAL (S3Mock): em produção o Caddy serve /media direto do disco e estas rotas respondem 404.
// Liga no `next dev` e no modo rápido local (build de produção, infra/docker-compose.local-rapido.yml), que define
// VITRY_LOCAL_MEDIA_PROXY=1 em tempo de execução. Sem MEDIA_INTERNAL_URL as rotas continuam fechadas.
export function localMediaProxyEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.NODE_ENV === "development" || env.VITRY_LOCAL_MEDIA_PROXY === "1";
}
