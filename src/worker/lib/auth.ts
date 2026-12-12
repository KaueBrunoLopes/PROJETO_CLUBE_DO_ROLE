import { randomToken, sha256 } from '../../core/security';
import type { Env } from './env';
import { fail } from './http';
import { newId, now, normalizeEmail } from './util';
import { auditStmt } from './audit';

export const SESSION_COOKIE = '__Host-club_session';
const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;
const ADMIN_MFA_TTL_MS = 12 * 3600 * 1000;

export type User = { id: string; email: string; name: string | null; blocked_at: number | null };
export type Session = { token_hash: string; user_id: string; expires_at: number; mfa_at: number | null };
export type Role = { role: 'ADMIN' | 'OPERATOR'; location_id: string | null };
export type Auth = { user: User; session: Session; roles: Role[] };

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('cookie') ?? '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}
export function sessionCookie(token: string, maxAgeSec: number): string {
  return `${SESSION_COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`;
}

export async function loadAuth(env: Env, request: Request): Promise<Auth | null> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const hash = await sha256(token);
  const row = await env.DB.prepare(
    `SELECT s.token_hash,s.user_id,s.expires_at,s.mfa_at,u.id,u.email,u.name,u.blocked_at
     FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>?`)
    .bind(hash, now()).first<Session & User>();
  if (!row || row.blocked_at) return null;
  const roles = await env.DB.prepare('SELECT role,location_id FROM user_roles WHERE user_id=? AND revoked_at IS NULL').bind(row.user_id).all<Role>();
  return {
    user: { id: row.id, email: row.email, name: row.name, blocked_at: row.blocked_at },
    session: { token_hash: row.token_hash, user_id: row.user_id, expires_at: row.expires_at, mfa_at: row.mfa_at },
    roles: roles.results,
  };
}
export function requireUser(auth: Auth | null): Auth {
  if (!auth) fail(401, 'UNAUTHENTICATED');
  return auth!;
}
export function isAdmin(auth: Auth | null): boolean { return !!auth?.roles.some(r => r.role === 'ADMIN'); }
export function requireAdmin(auth: Auth | null): Auth {
  const a = requireUser(auth);
  if (!isAdmin(a)) fail(403, 'FORBIDDEN');
  if (!a.session.mfa_at || now() - a.session.mfa_at > ADMIN_MFA_TTL_MS) fail(403, 'MFA_REQUIRED');
  return a;
}
export function operatorLocations(auth: Auth | null): string[] {
  return (auth?.roles ?? []).filter(r => r.role === 'OPERATOR' && r.location_id).map(r => r.location_id!);
}
export function requireOperator(auth: Auth | null): Auth {
  const a = requireUser(auth);
  if (!operatorLocations(a).length) fail(403, 'FORBIDDEN');
  return a;
}

/** Cria (ou encontra) a conta pelo e-mail verificado e aplica o bootstrap de admin. */
export async function upsertUserByEmail(env: Env, emailRaw: string, name?: string | null): Promise<User> {
  const email = normalizeEmail(emailRaw);
  let user = await env.DB.prepare('SELECT id,email,name,blocked_at FROM users WHERE email=?').bind(email).first<User>();
  if (!user) {
    const id = newId('usr');
    await env.DB.batch([
      env.DB.prepare('INSERT INTO users(id,email,name,created_at) VALUES(?,?,?,?) ON CONFLICT(email) DO NOTHING').bind(id, email, name ?? null, now()),
      auditStmt(env.DB, null, 'USER_CREATED', 'user', id),
    ]);
    user = await env.DB.prepare('SELECT id,email,name,blocked_at FROM users WHERE email=?').bind(email).first<User>();
  } else if (!user.name && name) {
    await env.DB.prepare('UPDATE users SET name=? WHERE id=?').bind(name, user.id).run();
    user.name = name;
  }
  if (!user) fail(500, 'USER_UPSERT_FAILED');
  const bootstrap = (env.ADMIN_BOOTSTRAP_EMAILS ?? '').split(',').map(normalizeEmail).filter(Boolean);
  if (bootstrap.includes(email)) {
    await env.DB.prepare("INSERT INTO user_roles(id,user_id,role,granted_by,granted_at) SELECT ?,?,'ADMIN','bootstrap',? WHERE NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id=? AND role='ADMIN' AND revoked_at IS NULL)")
      .bind(newId('rol'), user!.id, now(), user!.id).run();
  }
  if (user!.blocked_at) fail(403, 'ACCOUNT_BLOCKED');
  return user!;
}

export async function createSession(env: Env, userId: string): Promise<string> {
  const token = randomToken();
  await env.DB.prepare('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES(?,?,?,?)')
    .bind(await sha256(token), userId, now(), now() + SESSION_TTL_MS).run();
  return sessionCookie(token, Math.floor(SESSION_TTL_MS / 1000));
}
export async function revokeSession(env: Env, auth: Auth) {
  await env.DB.prepare('UPDATE sessions SET revoked_at=? WHERE token_hash=?').bind(now(), auth.session.token_hash).run();
}

/** Mutação só com Origin do próprio site (CSRF), além do cookie SameSite=Lax. */
export function checkOrigin(env: Env, request: Request) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return;
  const origin = request.headers.get('origin');
  const allowed = new Set([new URL(request.url).origin, env.APP_ORIGIN].filter(Boolean));
  if (!origin || !allowed.has(origin)) fail(403, 'BAD_ORIGIN');
}
