import { describe, expect, it } from 'vitest';
import { world, type World } from '../helpers/fixtures';
import { handleApi } from '../../src/worker/index';
import { totpAt } from '../../src/worker/lib/totp';

const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
const ORIGIN = 'https://app.test';
function client(w: World) {
  let cookie = '';
  const req = async (method: string, path: string, data?: unknown) => {
    const headers: Record<string, string> = { origin: ORIGIN, 'cf-connecting-ip': '10.0.0.1' };
    if (cookie) headers.cookie = cookie;
    if (data !== undefined) headers['content-type'] = 'application/json';
    const r = await handleApi(w.env, new Request(ORIGIN + path, { method, headers, body: data === undefined ? undefined : JSON.stringify(data) }), ctx);
    const set = r.headers.get('set-cookie');
    if (set?.startsWith('__Host-club_session=')) cookie = set.split(';')[0]!;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- respostas JSON variadas nos testes
    return { status: r.status, body: (await r.json()) as Record<string, any> };
  };
  const lastCode = async () => {
    const m = await req('GET', '/api/dev/mail');
    return /(\d{6})/.exec(m.body.mails[0].subject)![1]!;
  };
  const login = async (email: string) => {
    expect((await req('POST', '/api/auth/email/start', { email })).status).toBe(200);
    return req('POST', '/api/auth/email/verify', { email, code: await lastCode() });
  };
  return { req, login, lastCode };
}

describe('jornada pela API', () => {
  it('login por código, termos 18+, ofertas do assinante e cupom', async () => {
    const w = await world();
    const c = client(w);
    expect((await c.req('GET', '/api/me')).status).toBe(401);
    expect((await c.login('ana@example.com')).status).toBe(200);
    const me = await c.req('GET', '/api/me');
    expect(me.body).toMatchObject({ user: { email: 'ana@example.com' } });
    const cfg = await c.req('GET', '/api/public/config');
    expect((await c.req('POST', '/api/auth/terms', { version: cfg.body.termsVersion, adult: false })).status).toBe(422);
    expect((await c.req('POST', '/api/auth/terms', { version: cfg.body.termsVersion, adult: true })).status).toBe(200);
    const offers = await c.req('GET', '/api/offers?city=tres-lagoas');
    expect(offers.status).toBe(200);
    const ch = await c.req('POST', '/api/offers/off_1/challenge');
    expect(ch.body.qr).toMatch(/^CDR1:/);
    // Operador valida no balcão.
    const op = client(w);
    await op.login('op@example.com');
    const look = await op.req('POST', '/api/operator/lookup', { shortCode: ch.body.shortCode });
    expect(look.body.customerFirstName).toBe('Ana');
    const conf = await op.req('POST', '/api/operator/confirm', { challengeId: look.body.challengeId, locationId: 'loc_a', idempotencyKey: crypto.randomUUID() });
    expect(conf.status).toBe(200);
    const st = await c.req('GET', `/api/challenges/${ch.body.challengeId}`);
    expect(st.body).toMatchObject({ status: 'USED' });
    expect((await c.req('GET', '/api/redemptions')).body.redemptions).toHaveLength(1);
  });

  it('código errado conta tentativas e bloqueia após 5', async () => {
    const w = await world();
    const c = client(w);
    await c.req('POST', '/api/auth/email/start', { email: 'bob@example.com' });
    const good = await c.lastCode();
    const bad = good === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) expect((await c.req('POST', '/api/auth/email/verify', { email: 'bob@example.com', code: bad })).status).toBe(401);
    expect((await c.req('POST', '/api/auth/email/verify', { email: 'bob@example.com', code: good })).status).toBe(401);
  });

  it('visitante não vê regras completas nem gera cupom; operador sem papel não valida', async () => {
    const w = await world();
    const c = client(w);
    const cat = await c.req('GET', '/api/public/catalog?city=tres-lagoas');
    expect(cat.status).toBe(200);
    expect(JSON.stringify(cat.body)).not.toContain('rules');
    await c.login('bob@example.com');
    expect((await c.req('POST', '/api/offers/off_1/challenge')).status).toBe(403);
    expect((await c.req('POST', '/api/operator/lookup', { shortCode: 'ABCDEF' })).status).toBe(403);
  });

  it('admin: MFA obrigatório antes do painel', async () => {
    const w = await world();
    const c = client(w);
    await c.login('adm@example.com');
    expect((await c.req('GET', '/api/admin/cities')).body.error).toBe('MFA_REQUIRED');
    const setup = await c.req('POST', '/api/auth/mfa/setup');
    expect((await c.req('POST', '/api/auth/mfa/verify', { code: '000000' })).status).toBe(401);
    const step = Math.floor(Date.now() / 30000);
    expect((await c.req('POST', '/api/auth/mfa/verify', { code: await totpAt(setup.body.secret, step) })).status).toBe(200);
    expect((await c.req('GET', '/api/admin/cities')).status).toBe(200);
    // Mesmo código não pode ser reutilizado.
    expect((await c.req('POST', '/api/auth/mfa/verify', { code: await totpAt(setup.body.secret, step) })).status).toBe(401);
  });
});
