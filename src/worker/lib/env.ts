export type AppEnv = 'local' | 'homolog' | 'production';
export type Env = {
  DB: D1Database;
  ASSETS?: Fetcher;
  APP_ENV: AppEnv;
  APP_ORIGIN?: string;
  /** Pausa operacional para recuperação: rejeita tráfego dinâmico e suspende novas rotinas. */
  MAINTENANCE_MODE?: string;
  ASAAS_API_KEY?: string;
  ASAAS_WEBHOOK_TOKEN?: string;
  ASAAS_BASE_URL?: string;
  GOOGLE_CLIENT_ID?: string;
  /** Estilo do mapa (MapLibre). Padrão: OpenFreeMap; em produção, PMTiles no R2 do clube (docs/07, 2.5). */
  MAP_STYLE_URL?: string;
  GOOGLE_CLIENT_SECRET?: string;
  TURNSTILE_SECRET?: string;
  TURNSTILE_SITE_KEY?: string;
  EMAIL_PROVIDER?: 'dev' | 'resend';
  EMAIL_API_KEY?: string;
  EMAIL_FROM?: string;
  DATA_ENC_KEY?: string;
  ADMIN_BOOTSTRAP_EMAILS?: string;
  /** Métricas da Cloudflare no painel (DEC-062): token SÓ de leitura (Account Analytics: Read) e o ID da conta. */
  CF_ANALYTICS_TOKEN?: string;
  CF_ACCOUNT_ID?: string;
  /** Workers AI (DEC-068): só em homologação/produção ([env.*.ai] no wrangler). Sem ele, as sugestões usam a regra automática. */
  AI?: AiBinding;
};
/** Parte do binding do Workers AI que o sistema usa (evita depender do tipo genérico do runtime). */
export type AiBinding = { run(model: string, input: Record<string, unknown>): Promise<unknown> };
export function asaasBaseUrl(env: Env): string {
  if (env.ASAAS_BASE_URL) return env.ASAAS_BASE_URL.replace(/\/$/, '');
  // Produção só com URL real; qualquer outro ambiente usa sempre o sandbox.
  return env.APP_ENV === 'production' ? 'https://api.asaas.com/v3' : 'https://api-sandbox.asaas.com/v3';
}
export function appOrigin(env: Env, request: Request): string {
  return env.APP_ORIGIN ?? new URL(request.url).origin;
}
