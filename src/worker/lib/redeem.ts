import { randomToken } from '../../core/security';
import type { Env } from './env';
import { fail } from './http';
import { newId, now, randomCode, sha256, firstName } from './util';
import { auditStmt } from './audit';
import { enqueueEmailStmt, layout } from './email';
import { isWithinSchedule } from '../../shared/schedule';
import { describeBenefit, type OfferType } from '../../shared/offers';

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
export const QR_PREFIX = 'CDR1:';

export type OfferRow = {
  offer_id: string; partner_id: string; city_id: string; status: string; version_id: string; version: number; title: string; type: OfferType;
  value: number | null; cap_cents: number | null; eligible_items: string | null; excluded_items: string | null; days_mask: number;
  start_min: number | null; end_min: number | null; min_people: number | null; usage_limit: number; ref_value_cents: number | null;
  rules_text: string | null; partner_name: string; timezone: string;
};
export async function loadOffer(db: D1Database, offerId: string): Promise<OfferRow | null> {
  return db.prepare(
    `SELECT o.id offer_id,o.partner_id,o.city_id,o.status,v.id version_id,v.version,v.title,v.type,v.value,v.cap_cents,v.eligible_items,v.excluded_items,
      v.days_mask,v.start_min,v.end_min,v.min_people,v.usage_limit,v.ref_value_cents,v.rules_text,p.name partner_name,c.timezone
     FROM offers o JOIN offer_versions v ON v.id=o.current_version_id JOIN partners p ON p.id=o.partner_id JOIN cities c ON c.id=o.city_id WHERE o.id=?`)
    .bind(offerId).first<OfferRow>();
}

/**
 * Direito ativo agora na cidade da oferta (expiração conferida a cada ação, sem depender de cron).
 * Com offerId, só vale o direito que cobre esse cupom: acesso completo ou cortesia que o inclui.
 */
export async function activeEntitlement(db: D1Database, userId: string, cityId: string, t = now(), offerId?: string) {
  const cover = offerId ? " AND (scope='ALL' OR EXISTS (SELECT 1 FROM entitlement_offers eo WHERE eo.entitlement_id=entitlements.id AND eo.offer_id=?))" : '';
  return db.prepare(
    `SELECT id,edition_id,valid_until,scope FROM entitlements WHERE user_id=? AND city_id=? AND status='ACTIVE' AND valid_from<=? AND ?<valid_until${cover}
     ORDER BY scope='ALL' DESC,valid_until DESC LIMIT 1`)
    .bind(userId, cityId, t, t, ...(offerId ? [offerId] : [])).first<{ id: string; edition_id: string; valid_until: number; scope: 'ALL' | 'OFFERS' }>();
}
export async function usesSoFar(db: D1Database, userId: string, offerId: string, editionId: string): Promise<number> {
  const r = await db.prepare('SELECT COUNT(*) n FROM redemptions WHERE user_id=? AND offer_id=? AND edition_id=? AND reversed_at IS NULL')
    .bind(userId, offerId, editionId).first<{ n: number }>();
  return r?.n ?? 0;
}

export async function issueChallenge(env: Env, userId: string, offerId: string) {
  const offer = await loadOffer(env.DB, offerId);
  if (!offer || offer.status !== 'PUBLISHED') fail(404, 'OFFER_NOT_AVAILABLE');
  const t = now();
  const ent = await activeEntitlement(env.DB, userId, offer!.city_id, t, offerId);
  if (!ent) fail(403, (await activeEntitlement(env.DB, userId, offer!.city_id, t)) ? 'NOT_IN_COURTESY' : 'NO_ACTIVE_ACCESS');
  if ((await usesSoFar(env.DB, userId, offerId, ent!.edition_id)) >= offer!.usage_limit) fail(409, 'ALREADY_USED');
  if (!isWithinSchedule(offer!, t, offer!.timezone)) fail(409, 'OUTSIDE_SCHEDULE');
  const token = randomToken();
  const id = newId('chl');
  const expires = Math.min(t + CHALLENGE_TTL_MS, ent!.valid_until);
  for (let attempt = 0; attempt < 5; attempt++) {
    const short = randomCode(6);
    try {
      await env.DB.batch([
        env.DB.prepare("UPDATE redemption_challenges SET status='INVALIDATED' WHERE user_id=? AND offer_id=? AND status='ISSUED'").bind(userId, offerId),
        env.DB.prepare("UPDATE redemption_challenges SET status='EXPIRED' WHERE status='ISSUED' AND expires_at<=?").bind(t),
        env.DB.prepare(`INSERT INTO redemption_challenges(id,token_hash,short_code,user_id,entitlement_id,offer_id,offer_version_id,status,expires_at,created_at)
          VALUES(?,?,?,?,?,?,?,'ISSUED',?,?)`).bind(id, await sha256(token), short, userId, ent!.id, offerId, offer!.version_id, expires, t),
      ]);
      return { challengeId: id, qr: QR_PREFIX + token, shortCode: short, expiresAt: expires };
    } catch (e) {
      if (!String((e as Error).message).includes('UNIQUE')) throw e;
    }
  }
  return fail(503, 'TRY_AGAIN');
}

type ChallengeRow = { id: string; user_id: string; entitlement_id: string; offer_id: string; offer_version_id: string; status: string; expires_at: number; edition_id: string; name: string | null; email: string };
async function findChallenge(db: D1Database, input: { qr?: string; shortCode?: string }): Promise<ChallengeRow | null> {
  const base = `SELECT c.id,c.user_id,c.entitlement_id,c.offer_id,c.offer_version_id,c.status,c.expires_at,e.edition_id,u.name,u.email
    FROM redemption_challenges c JOIN entitlements e ON e.id=c.entitlement_id JOIN users u ON u.id=c.user_id`;
  if (input.qr) {
    const token = input.qr.startsWith(QR_PREFIX) ? input.qr.slice(QR_PREFIX.length) : input.qr;
    if (!/^[a-f0-9]{64}$/.test(token)) return null;
    return db.prepare(`${base} WHERE c.token_hash=?`).bind(await sha256(token)).first<ChallengeRow>();
  }
  const code = (input.shortCode ?? '').trim().toUpperCase();
  if (!/^[23456789A-HJ-NP-Z]{6}$/.test(code)) return null;
  return db.prepare(`${base} WHERE c.short_code=? AND c.status='ISSUED'`).bind(code).first<ChallengeRow>();
}

/** Operador lê o QR ou digita o código: mostra só o necessário para conferir no balcão. */
export async function lookupChallenge(env: Env, operatorLocations: string[], input: { qr?: string; shortCode?: string }) {
  const c = await findChallenge(env.DB, input);
  const t = now();
  if (!c) fail(404, 'CODE_NOT_FOUND');
  if (c!.status === 'USED') fail(409, 'CODE_ALREADY_USED');
  if (c!.status !== 'ISSUED' || c!.expires_at <= t) fail(410, 'CODE_EXPIRED');
  const offer = await loadOffer(env.DB, c!.offer_id);
  if (!offer || offer.status !== 'PUBLISHED') fail(409, 'OFFER_NOT_AVAILABLE');
  const allowed = await env.DB.prepare(`SELECT ol.location_id,l.name FROM offer_locations ol JOIN locations l ON l.id=ol.location_id WHERE ol.offer_id=? AND l.active=1`)
    .bind(c!.offer_id).all<{ location_id: string; name: string }>();
  const mine = allowed.results.filter(l => operatorLocations.includes(l.location_id));
  if (!mine.length) fail(403, 'OTHER_LOCATION');
  const used = await usesSoFar(env.DB, c!.user_id, c!.offer_id, c!.edition_id);
  return {
    challengeId: c!.id,
    customerFirstName: firstName(c!.name, c!.email),
    offer: { title: offer!.title, partner: offer!.partner_name, benefit: describeBenefit(offer!.type, offer!.value, offer!.cap_cents), minPeople: offer!.min_people, eligibleItems: offer!.eligible_items, excludedItems: offer!.excluded_items, rules: offer!.rules_text },
    usesLeft: Math.max(0, offer!.usage_limit - used),
    withinSchedule: isWithinSchedule(offer!, t, offer!.timezone),
    expiresAt: c!.expires_at,
    locations: mine.map(l => ({ id: l.location_id, name: l.name })),
  };
}

const TRIGGER_CODES = ['CHALLENGE_NOT_CONSUMED', 'ENTITLEMENT_INACTIVE', 'USAGE_LIMIT', 'LOCATION_NOT_ALLOWED', 'OPERATOR_NOT_ALLOWED'] as const;
function mapDbError(e: unknown): never {
  const msg = String((e as Error)?.message ?? e);
  for (const code of TRIGGER_CODES) if (msg.includes(code)) fail(409, code === 'CHALLENGE_NOT_CONSUMED' ? 'CODE_EXPIRED_OR_USED' : code);
  if (msg.includes('UNIQUE') && msg.includes('use_number')) fail(409, 'USAGE_LIMIT');
  if (msg.includes('UNIQUE') && msg.includes('challenge_id')) fail(409, 'CODE_EXPIRED_OR_USED');
  throw e;
}

export type Receipt = { redemptionId: string; receiptCode: string; at: number; offerTitle: string; partner: string; location: string; customerFirstName: string; useNumber: number; usageLimit: number };
async function receiptFor(db: D1Database, where: string, arg: string): Promise<Receipt | null> {
  const r = await db.prepare(`SELECT r.id,r.receipt_code,r.created_at,r.use_number,r.usage_limit,r.snapshot_json,l.name loc FROM redemptions r JOIN locations l ON l.id=r.location_id WHERE ${where}`)
    .bind(arg).first<{ id: string; receipt_code: string; created_at: number; use_number: number; usage_limit: number; snapshot_json: string; loc: string }>();
  if (!r) return null;
  const s = JSON.parse(r.snapshot_json) as { title: string; partner: string; customerFirstName: string };
  return { redemptionId: r.id, receiptCode: r.receipt_code, at: r.created_at, offerTitle: s.title, partner: s.partner, location: r.loc, customerFirstName: s.customerFirstName, useNumber: r.use_number, usageLimit: r.usage_limit };
}
export const receiptByChallenge = (db: D1Database, challengeId: string) => receiptFor(db, 'r.challenge_id=?', challengeId);

/** Confirmação final: um único batch consome o desafio e grava o resgate; travas no banco garantem uso único. */
export async function confirmRedemption(env: Env, operatorId: string, operatorLocations: string[], input: { challengeId: string; locationId: string; idempotencyKey: string }): Promise<Receipt> {
  const requestHash = await sha256(`${input.challengeId}|${input.locationId}|${operatorId}`);
  const prior = await env.DB.prepare('SELECT request_hash FROM redemptions WHERE idempotency_key=?').bind(input.idempotencyKey).first<{ request_hash: string }>();
  if (prior) {
    if (prior.request_hash !== requestHash) fail(409, 'IDEMPOTENCY_MISMATCH');
    return (await receiptFor(env.DB, 'r.idempotency_key=?', input.idempotencyKey))!;
  }
  if (!operatorLocations.includes(input.locationId)) fail(403, 'OTHER_LOCATION');
  const c = await env.DB.prepare(
    `SELECT c.id,c.user_id,c.entitlement_id,c.offer_id,c.offer_version_id,c.status,c.expires_at,e.edition_id,u.name,u.email
     FROM redemption_challenges c JOIN entitlements e ON e.id=c.entitlement_id JOIN users u ON u.id=c.user_id WHERE c.id=?`)
    .bind(input.challengeId).first<ChallengeRow>();
  if (!c) fail(404, 'CODE_NOT_FOUND');
  if (c!.status === 'USED') {
    const existing = await receiptByChallenge(env.DB, c!.id);
    fail(409, 'CODE_ALREADY_USED', existing ? { receiptCode: existing.receiptCode } : undefined);
  }
  const t = now();
  if (c!.status !== 'ISSUED' || c!.expires_at <= t) fail(410, 'CODE_EXPIRED');
  const offer = await loadOffer(env.DB, c!.offer_id);
  if (!offer || offer.status !== 'PUBLISHED') fail(409, 'OFFER_NOT_AVAILABLE');
  if (!isWithinSchedule(offer!, t, offer!.timezone)) fail(409, 'OUTSIDE_SCHEDULE');
  const nonce = randomToken();
  const id = newId('red');
  const receiptCode = randomCode(8);
  const snapshot = {
    title: offer!.title, partner: offer!.partner_name, type: offer!.type, value: offer!.value, cap: offer!.cap_cents, version: offer!.version,
    rules: offer!.rules_text, refValueCents: offer!.ref_value_cents, customerFirstName: firstName(c!.name, c!.email),
  };
  try {
    await env.DB.batch([
      env.DB.prepare("UPDATE redemption_challenges SET status='USED',nonce=?,used_at=? WHERE id=? AND status='ISSUED' AND expires_at>?").bind(nonce, t, c!.id, t),
      env.DB.prepare(`INSERT INTO redemptions(id,user_id,entitlement_id,edition_id,offer_id,offer_version_id,location_id,operator_user_id,challenge_id,challenge_nonce,
          usage_limit,use_number,idempotency_key,request_hash,receipt_code,snapshot_json,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,(SELECT coalesce(max(use_number),0)+1 FROM redemptions WHERE user_id=? AND offer_id=? AND edition_id=?),?,?,?,?,?)`)
        .bind(id, c!.user_id, c!.entitlement_id, c!.edition_id, c!.offer_id, offer!.version_id, input.locationId, operatorId, c!.id, nonce,
          offer!.usage_limit, c!.user_id, c!.offer_id, c!.edition_id, input.idempotencyKey, requestHash, receiptCode, JSON.stringify(snapshot), t),
      auditStmt(env.DB, operatorId, 'REDEEMED', 'redemption', id, { offer: c!.offer_id, location: input.locationId }, t),
      enqueueEmailStmt(env.DB, 'REDEMPTION_RECEIPT', `redemption:${id}`, {
        to: c!.email, subject: 'Clube do Rolê: cupom utilizado',
        ...layout('Cupom utilizado', [`${offer!.title} em ${offer!.partner_name}.`, `Comprovante ${receiptCode}.`, 'Se não foi você, responda este e-mail.']),
      }),
    ]);
  } catch (e) {
    // Corrida de idempotência: outra requisição com a mesma chave venceu.
    if (String((e as Error).message).includes('idempotency_key')) {
      const again = await env.DB.prepare('SELECT request_hash FROM redemptions WHERE idempotency_key=?').bind(input.idempotencyKey).first<{ request_hash: string }>();
      if (again && again.request_hash === requestHash) return (await receiptFor(env.DB, 'r.idempotency_key=?', input.idempotencyKey))!;
      fail(409, 'IDEMPOTENCY_MISMATCH');
    }
    mapDbError(e);
  }
  return (await receiptFor(env.DB, 'r.id=?', id))!;
}

export async function reverseRedemption(env: Env, adminId: string, redemptionId: string, reason: string) {
  const t = now();
  // Estorno e auditoria no mesmo batch: a auditoria só é gravada se a linha mudou.
  const [upd] = await env.DB.batch([
    env.DB.prepare('UPDATE redemptions SET reversed_at=?,reversed_by=?,reversal_reason=? WHERE id=? AND reversed_at IS NULL').bind(t, adminId, reason.slice(0, 500), redemptionId),
    env.DB.prepare('INSERT INTO audit_events(id,at,actor_user_id,action,entity,entity_id,data_json) SELECT ?,?,?,?,?,?,? WHERE changes()=1')
      .bind(newId('aud'), t, adminId, 'REDEMPTION_REVERSED', 'redemption', redemptionId, JSON.stringify({ reason })),
  ]);
  if (!upd?.meta.changes) fail(409, 'NOT_REVERSIBLE');
}
