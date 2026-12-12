import { z } from 'zod';
import { randomToken } from '../../core/security';
import type { Env } from '../lib/env';
import { appOrigin } from '../lib/env';
import { body, clientIp, fail, json } from '../lib/http';
import { createSession, readCookie, revokeSession, upsertUserByEmail, type Auth, requireUser, isAdmin } from '../lib/auth';
import { rateLimit } from '../lib/ratelimit';
import { requireTurnstile } from '../lib/turnstile';
import { sendEmail, layout } from '../lib/email';
import { newId, now, normalizeEmail, randomDigits, sha256 } from '../lib/util';
import { decryptText, encryptText } from '../lib/crypto';
import { randomBase32, verifyTotp } from '../lib/totp';
import { audit } from '../lib/audit';

const CODE_TTL_MS = 10 * 60 * 1000;
const Email = z.string().trim().toLowerCase().email().max(254);

export async function startEmailLogin(env: Env, request: Request) {
  const input = await body(request, z.object({ email: Email, turnstileToken: z.string().max(4096).optional() }));
  await requireTurnstile(env, input.turnstileToken, clientIp(request));
  await rateLimit(env.DB, `login-ip:${clientIp(request)}`, 20, 3600000);
  await rateLimit(env.DB, `login-email:${input.email}`, 5, 3600000);
  const code = randomDigits(6);
  const id = newId('lgc');
  await env.DB.batch([
    env.DB.prepare('UPDATE login_codes SET consumed_at=? WHERE email=? AND consumed_at IS NULL').bind(now(), input.email),
    env.DB.prepare('INSERT INTO login_codes(id,email,code_hash,expires_at,created_at) VALUES(?,?,?,?,?)').bind(id, input.email, await sha256(`${id}:${code}`), now() + CODE_TTL_MS, now()),
  ]);
  const mail = layout('Seu código de acesso', [`Use o código ${code} para entrar no Clube do Rolê.`, 'Ele vale por 10 minutos. Se não foi você, ignore este e-mail.']);
  try { await sendEmail(env, { to: input.email, subject: `${code} é seu código do Clube do Rolê`, ...mail }); }
  catch { fail(503, 'EMAIL_UNAVAILABLE'); }
  return json({ sent: true });
}

export async function verifyEmailLogin(env: Env, request: Request) {
  const input = await body(request, z.object({ email: Email, code: z.string().trim().regex(/^\d{6}$/) }));
  await rateLimit(env.DB, `verify-ip:${clientIp(request)}`, 30, 3600000);
  // Teto diário por e-mail, valendo para qualquer IP: limita tentativas distribuídas de adivinhar o código.
  await rateLimit(env.DB, `verify-email:${input.email}`, 20, 86400000);
  const row = await env.DB.prepare('SELECT id,code_hash,expires_at,attempts FROM login_codes WHERE email=? AND consumed_at IS NULL ORDER BY created_at DESC LIMIT 1')
    .bind(input.email).first<{ id: string; code_hash: string; expires_at: number; attempts: number }>();
  if (!row || row.expires_at <= now() || row.attempts >= 5) fail(401, 'CODE_INVALID');
  if ((await sha256(`${row!.id}:${input.code}`)) !== row!.code_hash) {
    await env.DB.prepare('UPDATE login_codes SET attempts=attempts+1 WHERE id=?').bind(row!.id).run();
    fail(401, 'CODE_INVALID');
  }
  const consumed = await env.DB.prepare('UPDATE login_codes SET consumed_at=? WHERE id=? AND consumed_at IS NULL').bind(now(), row!.id).run();
  if (!consumed.meta.changes) fail(401, 'CODE_INVALID');
  const user = await upsertUserByEmail(env, input.email);
  return json({ ok: true }, 200, { 'set-cookie': await createSession(env, user.id) });
}

const STATE_COOKIE = '__Host-oauth_state';
export async function googleStart(env: Env, request: Request) {
  if (!env.GOOGLE_CLIENT_ID) fail(503, 'GOOGLE_NOT_CONFIGURED');
  const state = randomToken();
  const next = new URL(request.url).searchParams.get('next');
  const safeNext = next && /^\/[A-Za-z0-9/#._-]*$/.test(next) && !next.startsWith('//') ? next : '/#/conta';
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!, redirect_uri: `${appOrigin(env, request)}/api/auth/google/callback`, response_type: 'code',
    scope: 'openid email profile', state, prompt: 'select_account',
  }).toString();
  return new Response(null, { status: 302, headers: { location: url.toString(), 'set-cookie': `${STATE_COOKIE}=${state}.${encodeURIComponent(safeNext)}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600` } });
}

export async function googleCallback(env: Env, request: Request) {
  const url = new URL(request.url);
  const [state, nextEnc] = (readCookie(request, STATE_COOKIE) ?? '').split('.');
  const clear = `${STATE_COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0`;
  const back = (path: string, extra: string[] = []) => {
    const h = new Headers({ location: path });
    for (const c of [clear, ...extra]) h.append('set-cookie', c);
    return new Response(null, { status: 302, headers: h });
  };
  if (!state || state !== url.searchParams.get('state') || !url.searchParams.get('code')) return back('/#/entrar?erro=google');
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return back('/#/entrar?erro=google');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code: url.searchParams.get('code')!, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: `${appOrigin(env, request)}/api/auth/google/callback`, grant_type: 'authorization_code' }),
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) return back('/#/entrar?erro=google');
  const tok = (await r.json()) as { id_token?: string };
  // id_token recebido diretamente do Google por TLS com client_secret (fluxo de servidor): conferimos as claims essenciais.
  let claims: { iss?: string; aud?: string; sub?: string; email?: string; email_verified?: boolean; exp?: number; name?: string };
  try { claims = JSON.parse(atob((tok.id_token ?? '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { return back('/#/entrar?erro=google'); }
  if (!['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss ?? '') || claims.aud !== env.GOOGLE_CLIENT_ID || !claims.sub || !claims.email || claims.email_verified !== true || (claims.exp ?? 0) * 1000 < now())
    return back('/#/entrar?erro=google');
  const linked = await env.DB.prepare("SELECT user_id FROM identities WHERE provider='google' AND subject=?").bind(claims.sub).first<{ user_id: string }>();
  let userId = linked?.user_id;
  if (!userId) {
    const user = await upsertUserByEmail(env, claims.email, claims.name ?? null);
    userId = user.id;
    await env.DB.prepare("INSERT INTO identities(provider,subject,user_id,created_at) VALUES('google',?,?,?) ON CONFLICT DO NOTHING").bind(claims.sub, userId, now()).run();
  } else {
    const u = await env.DB.prepare('SELECT email,blocked_at FROM users WHERE id=?').bind(userId).first<{ email: string; blocked_at: number | null }>();
    if (!u || u.blocked_at) return back('/#/entrar?erro=bloqueado');
    await upsertUserByEmail(env, u.email); // aplica bootstrap de admin, se houver
  }
  return back(decodeURIComponent(nextEnc ?? '') || '/#/conta', [await createSession(env, userId!)]);
}

export async function logout(env: Env, auth: Auth | null) {
  if (auth) await revokeSession(env, auth);
  return json({ ok: true }, 200, { 'set-cookie': '__Host-club_session=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0' });
}

export async function acceptTerms(env: Env, request: Request, auth: Auth | null) {
  const a = requireUser(auth);
  const input = await body(request, z.object({ version: z.string().max(64), adult: z.literal(true), name: z.string().trim().min(2).max(120).optional() }));
  const current = await env.DB.prepare("SELECT value FROM settings WHERE key='terms_version'").first<{ value: string }>();
  if (input.version !== current?.value) fail(409, 'TERMS_OUTDATED');
  await env.DB.batch([
    env.DB.prepare('INSERT INTO terms_acceptances(id,user_id,version,adult_declared,accepted_at) VALUES(?,?,?,1,?) ON CONFLICT(user_id,version) DO NOTHING').bind(newId('trm'), a.user.id, input.version, now()),
    ...(input.name ? [env.DB.prepare('UPDATE users SET name=? WHERE id=?').bind(input.name, a.user.id)] : []),
  ]);
  return json({ ok: true });
}

// MFA (TOTP) do admin
export async function mfaSetup(env: Env, auth: Auth | null) {
  const a = requireUser(auth);
  if (!isAdmin(a)) fail(403, 'FORBIDDEN');
  const row = await env.DB.prepare('SELECT enabled_at FROM admin_mfa WHERE user_id=?').bind(a.user.id).first<{ enabled_at: number | null }>();
  if (row?.enabled_at) return json({ enabled: true });
  const secret = randomBase32();
  await env.DB.prepare('INSERT INTO admin_mfa(user_id,secret_enc) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET secret_enc=excluded.secret_enc WHERE admin_mfa.enabled_at IS NULL')
    .bind(a.user.id, await encryptText(env, secret)).run();
  const uri = `otpauth://totp/${encodeURIComponent('Clube do Rolê:' + a.user.email)}?secret=${secret}&issuer=${encodeURIComponent('Clube do Rolê')}`;
  return json({ enabled: false, secret, uri });
}
export async function mfaVerify(env: Env, request: Request, auth: Auth | null) {
  const a = requireUser(auth);
  if (!isAdmin(a)) fail(403, 'FORBIDDEN');
  const input = await body(request, z.object({ code: z.string().trim() }));
  await rateLimit(env.DB, `mfa:${a.user.id}`, 10, 15 * 60000);
  const row = await env.DB.prepare('SELECT secret_enc,enabled_at,last_step FROM admin_mfa WHERE user_id=?').bind(a.user.id).first<{ secret_enc: string; enabled_at: number | null; last_step: number | null }>();
  if (!row) fail(409, 'MFA_NOT_SETUP');
  const step = await verifyTotp(await decryptText(env, row!.secret_enc), input.code, now(), row!.last_step);
  if (step === null) fail(401, 'MFA_INVALID');
  await env.DB.batch([
    env.DB.prepare('UPDATE admin_mfa SET last_step=?,enabled_at=coalesce(enabled_at,?) WHERE user_id=?').bind(step, now(), a.user.id),
    env.DB.prepare('UPDATE sessions SET mfa_at=? WHERE token_hash=?').bind(now(), a.session.token_hash),
  ]);
  await audit(env.DB, a.user.id, 'ADMIN_MFA_OK', 'user', a.user.id);
  return json({ ok: true });
}
export { normalizeEmail };
