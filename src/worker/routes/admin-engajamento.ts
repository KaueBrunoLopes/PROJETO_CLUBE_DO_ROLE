import { z } from 'zod';
import type { Env } from '../lib/env';
import { body, fail, json } from '../lib/http';
import type { Auth } from '../lib/auth';
import { auditStmt } from '../lib/audit';
import { now } from '../lib/util';
import { enqueueCityPushStmt, notifyNewOffers } from '../lib/push';

/** Painel de engajamento (DEC-044, 045, 047): parâmetros, aviso manual por notificação e sugestões de lugares. */
type Ctx = { env: Env; request: Request; auth: Auth; url: URL };

async function setting(env: Env, key: string, fallback: string) {
  return (await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(key).first<{ value: string }>())?.value ?? fallback;
}

export async function getEngagement({ env, url }: Ctx) {
  const cityId = url.searchParams.get('city');
  const t = now();
  const devices = await env.DB.prepare(
    `SELECT COUNT(*) devices,COUNT(DISTINCT s.user_id) users,
      COUNT(DISTINCT CASE WHEN e.id IS NOT NULL THEN s.user_id END) active_users
     FROM push_subscriptions s LEFT JOIN entitlements e ON e.user_id=s.user_id AND e.status='ACTIVE' AND e.valid_from<=? AND e.valid_until>? ${cityId ? 'AND e.city_id=?' : ''}`)
    .bind(t, t, ...(cityId ? [cityId] : [])).first<{ devices: number; users: number; active_users: number }>();
  const pending = await env.DB.prepare("SELECT COUNT(*) n FROM outbox WHERE kind='PUSH' AND status='PENDING'").first<{ n: number }>();
  const suggestions = await env.DB.prepare(
    `SELECT s.city_id,c.name city,s.normalized,COUNT(*) n,MAX(s.created_at) last_at,
      (SELECT s2.name FROM place_suggestions s2 WHERE s2.city_id=s.city_id AND s2.normalized=s.normalized ORDER BY s2.created_at DESC LIMIT 1) name,
      (SELECT group_concat(note,' | ') FROM (SELECT s3.note FROM place_suggestions s3 WHERE s3.city_id=s.city_id AND s3.normalized=s.normalized AND s3.note IS NOT NULL AND s3.archived_at IS NULL ORDER BY s3.created_at DESC LIMIT 3)) notes
     FROM place_suggestions s JOIN cities c ON c.id=s.city_id WHERE s.archived_at IS NULL ${cityId ? 'AND s.city_id=?' : ''}
     GROUP BY s.city_id,s.normalized ORDER BY n DESC,last_at DESC LIMIT 200`)
    .bind(...(cityId ? [cityId] : [])).all();
  return json({
    settings: {
      newOfferDays: Number(await setting(env, 'new_offer_days', '15')),
      pushNewOffer: (await setting(env, 'push_new_offer', '1')) === '1',
      pushExpiry: (await setting(env, 'push_expiry', '1')) === '1',
    },
    push: { devices: devices?.devices ?? 0, users: devices?.users ?? 0, activeUsers: devices?.active_users ?? 0, pending: pending?.n ?? 0 },
    suggestions: suggestions.results,
  });
}

export async function setEngagementSettings({ env, request, auth }: Ctx) {
  const i = await body(request, z.object({ newOfferDays: z.number().int().min(0).max(90), pushNewOffer: z.boolean(), pushExpiry: z.boolean() }));
  const up = (k: string, v: string) => env.DB.prepare('INSERT INTO settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at').bind(k, v, now());
  await env.DB.batch([
    up('new_offer_days', String(i.newOfferDays)), up('push_new_offer', i.pushNewOffer ? '1' : '0'), up('push_expiry', i.pushExpiry ? '1' : '0'),
    auditStmt(env.DB, auth.user.id, 'ENGAGEMENT_SETTINGS', 'settings', 'engagement', i),
  ]);
  return json({ ok: true, settings: i });
}

/** Aviso manual para os assinantes ativos da cidade que ligaram as notificações. */
export async function sendCityPush({ env, request, auth }: Ctx) {
  const i = await body(request, z.object({ cityId: z.string().max(64), title: z.string().trim().min(3).max(60), body: z.string().trim().min(3).max(180) }));
  const city = await env.DB.prepare('SELECT id FROM cities WHERE id=?').bind(i.cityId).first();
  if (!city) fail(404, 'CITY_NOT_FOUND');
  const t = now();
  const key = `manual:${t}`;
  await env.DB.batch([
    enqueueCityPushStmt(env.DB, i.cityId, key, { title: i.title, body: i.body, url: '/#/conta', tag: 'aviso' }, t),
    auditStmt(env.DB, auth.user.id, 'PUSH_SENT', 'city', i.cityId, { title: i.title, body: i.body }),
  ]);
  const n = await env.DB.prepare("SELECT COUNT(*) n FROM outbox WHERE kind='PUSH' AND dedupe_key LIKE ?").bind(`${key}:%`).first<{ n: number }>();
  return json({ ok: true, queued: n?.n ?? 0 });
}

export async function archiveSuggestion({ env, request, auth }: Ctx) {
  const i = await body(request, z.object({ cityId: z.string().max(64), normalized: z.string().max(80) }));
  await env.DB.batch([
    env.DB.prepare('UPDATE place_suggestions SET archived_at=? WHERE city_id=? AND normalized=? AND archived_at IS NULL').bind(now(), i.cityId, i.normalized),
    auditStmt(env.DB, auth.user.id, 'SUGGESTION_ARCHIVED', 'place_suggestion', null, i),
  ]);
  return json({ ok: true });
}

/** Depois de criar, importar ou mudar status: avisa o que foi publicado pela primeira vez desde `since` (DEC-045). */
export async function pushFirstPublished(env: Env, since: number) {
  try {
    const rows = await env.DB.prepare('SELECT id FROM offers WHERE published_at>=?').bind(since).all<{ id: string }>();
    // D1 aceita até 100 parâmetros por consulta; acima disso o aviso resume as primeiras.
    await notifyNewOffers(env, rows.results.map(r => r.id).slice(0, 90));
  } catch (e) { console.error('push_new_offer', (e as Error)?.message); }
}
