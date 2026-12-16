// Cortesias do painel Tooru (só admin, DEC: cupons/cortesias só admin).
// Acesso completo (como antes) ou só cupons escolhidos, com prazo de uso próprio dentro da campanha.
// Dar cortesia de novo para quem já tem cortesia na mesma campanha atualiza a existente (prazo, cupons).
import { z } from 'zod';
import type { Env } from '../lib/env';
import { body, fail, json } from '../lib/http';
import { type Auth, upsertUserByEmail } from '../lib/auth';
import { auditStmt } from '../lib/audit';
import { newId, now } from '../lib/util';
import { localDateToEpoch, formatDate } from '../../shared/schedule';

type Ctx = { env: Env; request: Request; auth: Auth; url: URL };
const DateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const addDay = (d: string) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); };

export const CourtesyInput = z.object({
  email: z.string().trim().toLowerCase().email(),
  editionId: z.string().max(64),
  reason: z.string().trim().min(3).max(300),
  scope: z.enum(['ALL', 'OFFERS']).default('ALL'),
  offerIds: z.array(z.string().max(64)).max(100).default([]),
  /** Datas locais da cidade; vazias = acompanha a campanha. "until" é o último dia que vale. */
  from: DateStr.nullable().optional(),
  until: DateStr.nullable().optional(),
});

export async function grantCourtesy({ env, request, auth }: Ctx) {
  const i = await body(request, CourtesyInput);
  const ed = await env.DB.prepare('SELECT e.name,e.city_id,e.valid_from,e.valid_until,c.name city,c.timezone FROM editions e JOIN cities c ON c.id=e.city_id WHERE e.id=?')
    .bind(i.editionId).first<{ name: string; city_id: string; valid_from: number; valid_until: number; city: string; timezone: string }>();
  if (!ed) fail(404, 'EDITION_NOT_FOUND');
  const t = now();
  const cFrom = i.from ? localDateToEpoch(i.from, ed!.timezone) : null;
  const cUntil = i.until ? localDateToEpoch(addDay(i.until), ed!.timezone) : null;
  const validFrom = Math.max(ed!.valid_from, cFrom ?? ed!.valid_from);
  const validUntil = Math.min(ed!.valid_until, cUntil ?? ed!.valid_until);
  if (validUntil <= t) fail(422, 'DEADLINE_PAST');
  if (validFrom >= validUntil) fail(422, 'DATES_INVALID');

  const offerIds = [...new Set(i.offerIds)];
  let offers: Array<{ id: string; title: string; partner: string }> = [];
  if (i.scope === 'OFFERS') {
    if (!offerIds.length) fail(422, 'OFFERS_REQUIRED');
    const marks = offerIds.map(() => '?').join(',');
    const r = await env.DB.prepare(`SELECT o.id,v.title,p.name partner FROM offers o JOIN offer_versions v ON v.id=o.current_version_id JOIN partners p ON p.id=o.partner_id
      WHERE o.id IN (${marks}) AND o.city_id=? AND o.status<>'ENDED' ORDER BY p.name,v.title`).bind(...offerIds, ed!.city_id).all<{ id: string; title: string; partner: string }>();
    if (r.results.length !== offerIds.length) fail(422, 'OFFER_NOT_IN_CITY');
    offers = r.results;
  }

  const user = await upsertUserByEmail(env, i.email);
  const existing = await env.DB.prepare('SELECT id,source FROM entitlements WHERE user_id=? AND edition_id=?').bind(user.id, i.editionId).first<{ id: string; source: string }>();
  if (existing && existing.source !== 'COURTESY') fail(409, 'ALREADY_HAS_ACCESS');
  const id = existing?.id ?? newId('ent');
  const meta = { email: i.email, reason: i.reason, scope: i.scope, offers: offerIds.length && i.scope === 'OFFERS' ? offerIds : undefined, from: i.from ?? null, until: i.until ?? null };
  const stmts: D1PreparedStatement[] = existing
    ? [
      env.DB.prepare(`UPDATE entitlements SET scope=?,courtesy_from=?,courtesy_until=?,valid_from=?,valid_until=?,status='ACTIVE',granted_by=?,reason=?,updated_at=? WHERE id=? AND source='COURTESY'`)
        .bind(i.scope, cFrom, cUntil, validFrom, validUntil, auth.user.id, i.reason, t, id),
      env.DB.prepare('DELETE FROM entitlement_offers WHERE entitlement_id=?').bind(id),
      auditStmt(env.DB, auth.user.id, 'COURTESY_UPDATED', 'entitlement', id, meta),
    ]
    : [
      env.DB.prepare(`INSERT INTO entitlements(id,user_id,edition_id,city_id,source,granted_by,reason,status,scope,courtesy_from,courtesy_until,valid_from,valid_until,created_at,updated_at)
        VALUES(?,?,?,?,'COURTESY',?,?,'ACTIVE',?,?,?,?,?,?,?)`).bind(id, user.id, i.editionId, ed!.city_id, auth.user.id, i.reason, i.scope, cFrom, cUntil, validFrom, validUntil, t, t),
      auditStmt(env.DB, auth.user.id, 'COURTESY_GRANTED', 'entitlement', id, meta),
    ];
  if (i.scope === 'OFFERS') for (const o of offers) stmts.push(env.DB.prepare('INSERT INTO entitlement_offers(entitlement_id,offer_id) VALUES(?,?)').bind(id, o.id));
  try { await env.DB.batch(stmts); } catch { fail(409, 'ALREADY_HAS_ACCESS'); }
  return json({
    id, updated: !!existing,
    // Dados para a mensagem do WhatsApp (montada no painel).
    share: {
      name: user.name ?? null, email: i.email, city: ed!.city, edition: ed!.name, scope: i.scope,
      offers: offers.map(o => ({ partner: o.partner, title: o.title })),
      from: formatDate(validFrom, ed!.timezone), until: formatDate(validUntil - 1, ed!.timezone),
    },
  });
}

/** Cupons de cada cortesia limitada, para a lista de assinantes e o reenvio pelo WhatsApp. */
export async function courtesyOffersOf(env: Env, entIds: string[]) {
  if (!entIds.length) return new Map<string, Array<{ id: string; partner: string; title: string }>>();
  const marks = entIds.map(() => '?').join(',');
  const r = await env.DB.prepare(`SELECT eo.entitlement_id ent,o.id,v.title,p.name partner FROM entitlement_offers eo JOIN offers o ON o.id=eo.offer_id
    JOIN offer_versions v ON v.id=o.current_version_id JOIN partners p ON p.id=o.partner_id WHERE eo.entitlement_id IN (${marks}) ORDER BY p.name,v.title`)
    .bind(...entIds).all<{ ent: string; id: string; title: string; partner: string }>();
  const m = new Map<string, Array<{ id: string; partner: string; title: string }>>();
  for (const x of r.results) m.set(x.ent, [...(m.get(x.ent) ?? []), { id: x.id, partner: x.partner, title: x.title }]);
  return m;
}
