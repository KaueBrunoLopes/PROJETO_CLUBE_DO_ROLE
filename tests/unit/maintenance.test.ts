import { describe, expect, it, vi } from 'vitest';
import worker from '../../src/worker/index';
import type { Env } from '../../src/worker/lib/env';

describe('manutenção operacional', () => {
  it('rejeita operações e webhooks sem tocar no banco', async () => {
    const env = { APP_ENV: 'homolog', MAINTENANCE_MODE: '1' } as Env;
    const waitUntil = vi.fn();
    const ctx = { waitUntil } as unknown as ExecutionContext;
    for (const path of ['/api/purchases', '/api/operator/confirm', '/api/webhooks/asaas', '/api/health']) {
      const res = await worker.fetch(new Request('https://app.test' + path, { method: 'POST' }), env, ctx);
      expect(res.status).toBe(503);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(await res.json()).toEqual({ error: 'MAINTENANCE' });
    }
    await worker.scheduled({} as ScheduledController, env, ctx);
    expect(waitUntil).not.toHaveBeenCalled();
    const page = await worker.fetch(new Request('https://app.test/'), env, ctx);
    expect(page.status).toBe(503);
  });
});
