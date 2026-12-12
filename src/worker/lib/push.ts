import type { Env } from './env';
import { decryptText, encryptText } from './crypto';
import { now } from './util';
import { generateVapidKeys, sendPush, type PushMessage, type VapidKeys } from './webpush';

/**
 * Notificações push (DEC-045). As chaves VAPID são geradas uma vez e guardadas no banco, com a parte privada cifrada
 * pela DATA_ENC_KEY: não exigem segredo novo e não mudam entre publicações (trocar invalidaria as inscrições).
 */
let cache: { at: number; keys: VapidKeys } | null = null;
export async function vapidKeys(env: Env, create: boolean): Promise<VapidKeys | null> {
  if (cache && now() - cache.at < 600000) return cache.keys;
  let row = await env.DB.prepare("SELECT value FROM settings WHERE key='vapid_keys'").first<{ value: string }>();
  if (!row && create) {
    const k = await generateVapidKeys();
    const value = JSON.stringify({ publicKey: k.publicKey, priv: await encryptText(env, JSON.stringify(k.privateJwk)) });
    await env.DB.prepare("INSERT OR IGNORE INTO settings(key,value,updated_at) VALUES('vapid_keys',?,?)").bind(value, now()).run();
    row = await env.DB.prepare("SELECT value FROM settings WHERE key='vapid_keys'").first<{ value: string }>();
  }
  if (!row) return null;
  const v = JSON.parse(row.value) as { publicKey: string; priv: string };
  const keys = { publicKey: v.publicKey, privateJwk: JSON.parse(await decryptText(env, v.priv)) as JsonWebKey };
  cache = { at: now(), keys };
  return keys;
}
export function resetVapidCache() { cache = null; }

export async function pushSetting(env: Env, key: 'push_new_offer' | 'push_expiry'): Promise<boolean> {
  const r = await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(key).first<{ value: string }>();
  return (r?.value ?? '1') === '1';
}

const ACTIVE_SUBSCRIBERS = `SELECT DISTINCT e.user_id FROM entitlements e WHERE e.city_id=? AND e.status='ACTIVE' AND e.valid_from<=? AND e.valid_until>?`;
/**
 * Enfileira uma notificação para todos os aparelhos inscritos de assinantes ativos da cidade, num só comando.
 * dedupe evita repetir a mesma mensagem para o mesmo aparelho (ex.: duas publicações da mesma oferta).
 */
export function enqueueCityPushStmt(db: D1Database, cityId: string, dedupe: string, msg: PushMessage, t = now()) {
  return db.prepare(
    `INSERT OR IGNORE INTO outbox(id,kind,dedupe_key,payload_json,next_attempt_at,created_at)
     SELECT 'out_'||lower(hex(randomblob(12))),'PUSH',?||':'||s.id,json_object('subId',s.id,'title',?,'body',?,'url',?,'tag',?),?,?
     FROM push_subscriptions s WHERE s.user_id IN (${ACTIVE_SUBSCRIBERS})`,
  ).bind(dedupe, msg.title, msg.body, msg.url ?? '/#/conta', msg.tag ?? null, t, t, cityId, t, t);
}
export function enqueueUserPushStmt(db: D1Database, userId: string, dedupe: string, msg: PushMessage, t = now()) {
  return db.prepare(
    `INSERT OR IGNORE INTO outbox(id,kind,dedupe_key,payload_json,next_attempt_at,created_at)
     SELECT 'out_'||lower(hex(randomblob(12))),'PUSH',?||':'||s.id,json_object('subId',s.id,'title',?,'body',?,'url',?,'tag',?),?,?
     FROM push_subscriptions s WHERE s.user_id=?`,
  ).bind(dedupe, msg.title, msg.body, msg.url ?? '/#/conta', msg.tag ?? null, t, t, userId);
}

/** Avisa a cidade sobre ofertas publicadas pela primeira vez agora (uma oferta: nome dela; várias: um resumo só). */
export async function notifyNewOffers(env: Env, offerIds: string[]): Promise<number> {
  if (!offerIds.length || !(await pushSetting(env, 'push_new_offer'))) return 0;
  const rows = await env.DB.prepare(
    `SELECT o.id,o.city_id,p.name partner,v.title FROM offers o JOIN partners p ON p.id=o.partner_id JOIN offer_versions v ON v.id=o.current_version_id
     WHERE o.id IN (${offerIds.map(() => '?').join(',')}) AND o.status='PUBLISHED'`).bind(...offerIds).all<{ id: string; city_id: string; partner: string; title: string }>();
  const byCity = new Map<string, typeof rows.results>();
  for (const r of rows.results) byCity.set(r.city_id, [...(byCity.get(r.city_id) ?? []), r]);
  const stmts = [...byCity.entries()].map(([cityId, list]) => list.length === 1
    ? enqueueCityPushStmt(env.DB, cityId, `newoffer:${list[0]!.id}`, { title: `Novidade no clube: ${list[0]!.partner}`, body: list[0]!.title, url: '/#/conta', tag: 'nova-oferta' })
    : enqueueCityPushStmt(env.DB, cityId, `newoffers:${list.map(o => o.id).sort().join(',').slice(0, 120)}`, { title: `${list.length} novidades no Clube do Rolê`, body: list.slice(0, 3).map(o => o.partner).join(', ') + (list.length > 3 ? ' e mais' : ''), url: '/#/conta', tag: 'nova-oferta' }));
  if (stmts.length) await env.DB.batch(stmts);
  return rows.results.length;
}

/** Envia as notificações pendentes. Poucas por rodada para caber no limite de chamadas externas do plano. */
export async function drainPush(env: Env, max = 40): Promise<number> {
  const rows = await env.DB.prepare(
    `SELECT o.id,o.payload_json,o.attempts,s.id sid,s.endpoint,s.p256dh,s.auth,s.origin FROM outbox o
     LEFT JOIN push_subscriptions s ON s.id=json_extract(o.payload_json,'$.subId')
     WHERE o.kind='PUSH' AND o.status='PENDING' AND o.next_attempt_at<=? ORDER BY o.next_attempt_at LIMIT ?`)
    .bind(now(), max).all<{ id: string; payload_json: string; attempts: number; sid: string | null; endpoint: string; p256dh: string; auth: string; origin: string }>();
  if (!rows.results.length) return 0;
  const keys = await vapidKeys(env, false);
  const t = now();
  const stmts: D1PreparedStatement[] = [];
  let sent = 0;
  await Promise.all(rows.results.map(async row => {
    if (!row.sid || !keys) { stmts.push(env.DB.prepare("UPDATE outbox SET status='FAILED',attempts=attempts+1,last_error=? WHERE id=?").bind(row.sid ? 'NO_KEYS' : 'GONE', row.id)); return; }
    const p = JSON.parse(row.payload_json) as PushMessage;
    try {
      const r = await sendPush(row, { title: p.title, body: p.body, url: p.url, tag: p.tag ?? undefined }, keys, row.origin.startsWith('https://') ? row.origin : 'mailto:contato@clubedorole.invalid');
      if (r.ok) {
        sent++;
        stmts.push(env.DB.prepare("UPDATE outbox SET status='SENT',sent_at=?,attempts=attempts+1 WHERE id=?").bind(t, row.id));
        stmts.push(env.DB.prepare('UPDATE push_subscriptions SET last_ok_at=?,failures=0 WHERE id=?').bind(t, row.sid));
      } else if (r.gone) {
        stmts.push(env.DB.prepare("UPDATE outbox SET status='FAILED',attempts=attempts+1,last_error='GONE' WHERE id=?").bind(row.id));
        stmts.push(env.DB.prepare('DELETE FROM push_subscriptions WHERE id=?').bind(row.sid));
      } else throw new Error(`PUSH_HTTP_${r.status}`);
    } catch (e) {
      const attempts = row.attempts + 1;
      stmts.push(env.DB.prepare('UPDATE outbox SET status=?,attempts=?,next_attempt_at=?,last_error=? WHERE id=?')
        .bind(attempts >= 5 ? 'FAILED' : 'PENDING', attempts, t + Math.min(2 ** attempts * 60000, 3600000), String((e as Error).message).slice(0, 200), row.id));
      stmts.push(env.DB.prepare('UPDATE push_subscriptions SET failures=failures+1 WHERE id=?').bind(row.sid));
    }
  }));
  await env.DB.batch(stmts);
  return sent;
}
