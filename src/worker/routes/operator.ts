import { z } from 'zod';
import type { Env } from '../lib/env';
import { body, fail, json } from '../lib/http';
import { type Auth, requireOperator, operatorLocations } from '../lib/auth';
import { rateLimit } from '../lib/ratelimit';
import { confirmRedemption, lookupChallenge } from '../lib/redeem';
import { now } from '../lib/util';

export async function operatorMe(env: Env, auth: Auth | null) {
  const a = requireOperator(auth);
  const ids = operatorLocations(a);
  const locs = await env.DB.prepare(`SELECT l.id,l.name,p.name partner FROM locations l JOIN partners p ON p.id=l.partner_id WHERE l.id IN (${ids.map(() => '?').join(',')})`)
    .bind(...ids).all();
  return json({ email: a.user.email, locations: locs.results });
}

export async function operatorLookup(env: Env, request: Request, auth: Auth | null) {
  const a = requireOperator(auth);
  const input = await body(request, z.object({ qr: z.string().max(200).optional(), shortCode: z.string().max(12).optional() }).refine(v => !!v.qr || !!v.shortCode));
  await rateLimit(env.DB, `lookup:${a.user.id}`, 40, 60000);
  return json(await lookupChallenge(env, operatorLocations(a), input));
}

export async function operatorConfirm(env: Env, request: Request, auth: Auth | null) {
  const a = requireOperator(auth);
  const input = await body(request, z.object({ challengeId: z.string().max(64), locationId: z.string().max(64), idempotencyKey: z.string().min(16).max(100) }));
  await rateLimit(env.DB, `confirm:${a.user.id}`, 60, 60000);
  return json(await confirmRedemption(env, a.user.id, operatorLocations(a), input));
}

export async function operatorHistory(env: Env, request: Request, auth: Auth | null) {
  const a = requireOperator(auth);
  const locationId = new URL(request.url).searchParams.get('location') ?? '';
  if (!operatorLocations(a).includes(locationId)) fail(403, 'OTHER_LOCATION');
  const rows = await env.DB.prepare(
    `SELECT r.receipt_code,r.created_at,r.reversed_at,r.snapshot_json FROM redemptions r WHERE r.location_id=? AND r.created_at>? ORDER BY r.created_at DESC LIMIT 200`)
    .bind(locationId, now() - 60 * 24 * 3600000).all<{ receipt_code: string; created_at: number; reversed_at: number | null; snapshot_json: string }>();
  return json({
    redemptions: rows.results.map(r => {
      const s = JSON.parse(r.snapshot_json) as { title: string; customerFirstName: string };
      return { receiptCode: r.receipt_code, at: r.created_at, reversed: !!r.reversed_at, title: s.title, customer: s.customerFirstName };
    }),
  });
}
