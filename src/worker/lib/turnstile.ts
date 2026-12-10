import type { Env } from './env';
import { fail } from './http';
export async function requireTurnstile(env: Env, token: string | undefined, ip: string) {
  if (!env.TURNSTILE_SECRET) {
    if (env.APP_ENV === 'local') return;
    fail(503, 'TURNSTILE_NOT_CONFIGURED');
  }
  if (!token) fail(400, 'TURNSTILE_REQUIRED');
  const form = new FormData();
  form.append('secret', env.TURNSTILE_SECRET!); form.append('response', token!); form.append('remoteip', ip);
  const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form, signal: AbortSignal.timeout(8000) });
  const data = (await r.json().catch(() => ({}))) as { success?: boolean };
  if (!data.success) fail(403, 'TURNSTILE_FAILED');
}
