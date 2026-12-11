import { z } from 'zod';
import type { Env } from '../lib/env';
import { appOrigin } from '../lib/env';
import { body, fail, json } from '../lib/http';
import { type Auth, requireUser } from '../lib/auth';
import { rateLimit } from '../lib/ratelimit';
import { newId, now } from '../lib/util';
import { vapidKeys } from '../lib/push';
import { isAllowedEndpoint } from '../lib/webpush';

/** B4 Favoritos (DEC-046): liga/desliga numa oferta publicada. Idempotente. */
export async function setFavorite(env: Env, request: Request, auth: Auth | null, offerId: string) {
  const a = requireUser(auth);
  const i = await body(request, z.object({ on: z.boolean() }));
  await rateLimit(env.DB, `fav:${a.user.id}`, 120, 3600000);
  if (i.on) {
    const o = await env.DB.prepare("SELECT 1 FROM offers WHERE id=? AND status='PUBLISHED'").bind(offerId).first();
    if (!o) fail(404, 'OFFER_NOT_FOUND');
    await env.DB.prepare('INSERT OR IGNORE INTO favorites(user_id,offer_id,created_at) VALUES(?,?,?)').bind(a.user.id, offerId, now()).run();
  } else {
    await env.DB.prepare('DELETE FROM favorites WHERE user_id=? AND offer_id=?').bind(a.user.id, offerId).run();
  }
  return json({ ok: true, favorite: i.on });
}

/** Nome comparável: sem acento, minúsculo, espaços simples (agrupa "Bar do Zé" e "bar do ze"). */
export function normalizePlace(name: string): string {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 80);
}

/** B5 "Sugira um lugar" (DEC-047): qualquer pessoa logada, com limite diário. */
export async function suggestPlace(env: Env, request: Request, auth: Auth | null) {
  const a = requireUser(auth);
  const i = await body(request, z.object({ city: z.string().max(64), name: z.string().trim().min(2).max(80), note: z.string().trim().max(300).optional() }));
  const city = await env.DB.prepare('SELECT id FROM cities WHERE slug=? AND active=1').bind(i.city).first<{ id: string }>();
  if (!city) fail(404, 'CITY_NOT_FOUND');
  const normalized = normalizePlace(i.name);
  if (!normalized) fail(422, 'VALIDATION', [{ path: 'name', message: 'Nome inválido' }]);
  await rateLimit(env.DB, `suggest:${a.user.id}`, 10, 86400000);
  // A mesma pessoa sugerindo o mesmo lugar de novo não conta duas vezes.
  const dup = await env.DB.prepare('SELECT 1 FROM place_suggestions WHERE user_id=? AND city_id=? AND normalized=? AND archived_at IS NULL').bind(a.user.id, city!.id, normalized).first();
  if (!dup) {
    await env.DB.prepare('INSERT INTO place_suggestions(id,user_id,city_id,name,normalized,note,created_at) VALUES(?,?,?,?,?,?,?)')
      .bind(newId('sug'), a.user.id, city!.id, i.name, normalized, i.note || null, now()).run();
  }
  return json({ ok: true });
}

/** B1 Notificações (DEC-045): chave pública para o navegador assinar. */
export async function pushKey(env: Env, auth: Auth | null) {
  requireUser(auth);
  const k = await vapidKeys(env, true);
  return json({ publicKey: k!.publicKey });
}

const subSchema = z.object({ endpoint: z.string().url().max(1000), keys: z.object({ p256dh: z.string().min(80).max(100), auth: z.string().min(16).max(30) }) });
export async function pushSubscribe(env: Env, request: Request, auth: Auth | null) {
  const a = requireUser(auth);
  const i = await body(request, subSchema);
  if (!isAllowedEndpoint(i.endpoint)) fail(422, 'PUSH_ENDPOINT_NOT_ALLOWED');
  await rateLimit(env.DB, `push:${a.user.id}`, 20, 3600000);
  // Um aparelho só pertence a uma conta: quem entrar nele por último passa a receber.
  await env.DB.prepare(
    `INSERT INTO push_subscriptions(id,user_id,endpoint,p256dh,auth,origin,created_at) VALUES(?,?,?,?,?,?,?)
     ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth,origin=excluded.origin,failures=0`)
    .bind(newId('psh'), a.user.id, i.endpoint, i.keys.p256dh, i.keys.auth, appOrigin(env, request), now()).run();
  return json({ ok: true });
}
export async function pushUnsubscribe(env: Env, request: Request, auth: Auth | null) {
  const a = requireUser(auth);
  const i = await body(request, z.object({ endpoint: z.string().max(1000) }));
  await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint=? AND user_id=?').bind(i.endpoint, a.user.id).run();
  return json({ ok: true });
}
