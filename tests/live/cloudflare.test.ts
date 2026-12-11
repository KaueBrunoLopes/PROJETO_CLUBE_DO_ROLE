// Conferência real das métricas da Cloudflare (DEC-062). Só roda com CF_LIVE=1 (passo do workflow de homologação),
// usando o token SÓ de leitura. Mostra o que o painel vai exibir e falha se a consulta não for aceita.
import { describe, expect, it } from 'vitest';
import { migratedDb } from '../helpers/d1';
import { collectSnapshot, infraSettings } from '../../src/worker/lib/infra';
import type { Env } from '../../src/worker/lib/env';

describe.skipIf(process.env.CF_LIVE !== '1')('métricas reais da Cloudflare', () => {
  it('consulta aceita pela GraphQL Analytics API', async () => {
    const env = { DB: migratedDb() as unknown as D1Database, APP_ENV: 'local', CF_ANALYTICS_TOKEN: process.env.CF_ANALYTICS_TOKEN, CF_ACCOUNT_ID: process.env.CF_ACCOUNT_ID } as Env;
    const s = await collectSnapshot(env, await infraSettings(env));
    console.log(JSON.stringify({ cloudflare: s.cloudflare, errors: s.errors, usage: s.usage.map(u => [u.key, u.used, u.limit]), scripts: s.workers.byScript, dbs: s.databases.length, r2: s.r2 }, null, 1));
    expect(s.errors).toEqual([]);
    expect(s.cloudflare).toBe('ok');
  }, 30000);
});
