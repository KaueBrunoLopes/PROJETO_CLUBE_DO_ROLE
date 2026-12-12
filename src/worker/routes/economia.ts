import { z } from 'zod';
import type { Env } from '../lib/env';
import { body, fail, json } from '../lib/http';
import { type Auth, requireUser } from '../lib/auth';
import { auditStmt } from '../lib/audit';
import { rateLimit } from '../lib/ratelimit';
import { now } from '../lib/util';
import { ticketCor } from '../../shared/categorias';
import { SURVEY_TAGS_BAD, SURVEY_TAGS_GOOD, SURVEY_WINDOW_MS, badgesFor, formatLevels, parseLevels, parseLevelsStrict, surveyTagsFor } from '../../shared/economia';
import { scopeOf } from './admin';

async function setting(env: Env, key: string, fallback: string) {
  return (await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(key).first<{ value: string }>())?.value ?? fallback;
}
export const surveyEnabled = async (env: Env) => (await setting(env, 'survey_enabled', '1')) === '1';

/**
 * Tela de economia do assinante: total economizado (valor de referência das ofertas no momento do uso, DEC-T06),
 * nível, conquistas, economia por categoria, se o clube já se pagou na edição atual e a soma da cidade.
 */
export async function myEconomy(env: Env, auth: Auth | null) {
  const a = requireUser(auth);
  const t = now();
  const rows = await env.DB.prepare(
    `SELECT r.created_at,r.edition_id,o.partner_id,json_extract(r.snapshot_json,'$.refValueCents') ref,c.name category,c.color color,ci.timezone tz
     FROM redemptions r JOIN offers o ON o.id=r.offer_id JOIN partners p ON p.id=o.partner_id JOIN categories c ON c.id=p.category_id JOIN cities ci ON ci.id=o.city_id
     WHERE r.user_id=? AND r.reversed_at IS NULL ORDER BY r.created_at`)
    .bind(a.user.id).all<{ created_at: number; edition_id: string; partner_id: string; ref: number | null; category: string; color: string | null; tz: string }>();
  const rs = rows.results;
  const totalCents = rs.reduce((n, r) => n + (Number(r.ref) || 0), 0);
  const byCat = new Map<string, { category: string; color: string; cents: number; count: number }>();
  for (const r of rs) {
    const k = byCat.get(r.category) ?? { category: r.category, color: ticketCor(r.color, r.category), cents: 0, count: 0 };
    k.cents += Number(r.ref) || 0; k.count++;
    byCat.set(r.category, k);
  }
  const months = new Set(rs.map(r => new Intl.DateTimeFormat('en-CA', { timeZone: r.tz, year: 'numeric', month: '2-digit' }).format(r.created_at))).size;

  // Edição atual (ou a mais recente): o "valor do clube" é o que a pessoa pagou; presente e cortesia usam o preço da edição.
  const ent = await env.DB.prepare(
    `SELECT e.edition_id,e.city_id,ed.name edition,ed.price_cents,ci.name city,p.amount_cents paid
     FROM entitlements e JOIN editions ed ON ed.id=e.edition_id JOIN cities ci ON ci.id=e.city_id LEFT JOIN purchases p ON p.id=e.purchase_id AND e.source='PURCHASE'
     WHERE e.user_id=? AND e.status='ACTIVE' ORDER BY (e.valid_from<=? AND e.valid_until>?) DESC,e.valid_until DESC LIMIT 1`)
    .bind(a.user.id, t, t).first<{ edition_id: string; city_id: string; edition: string; price_cents: number; city: string; paid: number | null }>();
  const editionSaved = ent ? rs.filter(r => r.edition_id === ent.edition_id).reduce((n, r) => n + (Number(r.ref) || 0), 0) : 0;
  const clubCents = ent ? (ent.paid ?? ent.price_cents) : 0;
  const edition = ent ? { name: ent.edition, savedCents: editionSaved, clubCents, paidBack: clubCents > 0 && editionSaved >= clubCents } : null;

  let community: { cents: number; city: string; members: number } | null = null;
  if (ent && (await setting(env, 'savings_show_community', '1')) === '1') {
    const c = await env.DB.prepare(
      `SELECT COALESCE(SUM(json_extract(r.snapshot_json,'$.refValueCents')),0) cents,COUNT(DISTINCT r.user_id) members
       FROM redemptions r JOIN offers o ON o.id=r.offer_id WHERE o.city_id=? AND r.reversed_at IS NULL`).bind(ent.city_id).first<{ cents: number; members: number }>();
    if (c && c.cents > 0) community = { cents: Number(c.cents), city: ent.city, members: Number(c.members) };
  }
  const levels = parseLevels(await setting(env, 'savings_levels', ''));
  return json({
    totalCents, count: rs.length, bestCents: rs.reduce((m, r) => Math.max(m, Number(r.ref) || 0), 0),
    levels, edition, community,
    byCategory: [...byCat.values()].sort((x, y) => y.cents - x.cents || y.count - x.count),
    badges: badgesFor({ count: rs.length, partners: new Set(rs.map(r => r.partner_id)).size, categories: byCat.size, months, paidBack: !!edition?.paidBack }),
  });
}

const FeedbackInput = z.object({
  rating: z.number().int().min(1).max(5),
  tags: z.array(z.string().max(40)).max(5).optional(),
  comment: z.string().trim().max(280).optional(),
});

/** Pesquisa pós-resgate: só o dono do resgate, até 7 dias depois, uma resposta (pode ajustar). */
export async function saveFeedback(env: Env, request: Request, auth: Auth | null, redemptionId: string) {
  const a = requireUser(auth);
  const i = await body(request, FeedbackInput);
  if (!(await surveyEnabled(env))) fail(409, 'SURVEY_DISABLED');
  await rateLimit(env.DB, `feedback:${a.user.id}`, 60, 3600000);
  const r = await env.DB.prepare(
    `SELECT r.id,r.user_id,r.offer_id,r.edition_id,r.created_at,r.reversed_at,o.partner_id,o.city_id FROM redemptions r JOIN offers o ON o.id=r.offer_id WHERE r.id=?`)
    .bind(redemptionId).first<{ id: string; user_id: string; offer_id: string; edition_id: string; created_at: number; reversed_at: number | null; partner_id: string; city_id: string }>();
  // Resgate de outra pessoa responde igual a inexistente: não revela que o id existe.
  if (!r || r.user_id !== a.user.id) fail(404, 'NOT_FOUND');
  if (r!.reversed_at) fail(409, 'REDEMPTION_REVERSED');
  const t = now();
  if (t - r!.created_at > SURVEY_WINDOW_MS) fail(409, 'SURVEY_CLOSED');
  // Só as marcas da lista certa para a nota; o resto é descartado em silêncio.
  const allowed = surveyTagsFor(i.rating);
  const tags = [...new Set((i.tags ?? []).filter(x => allowed.includes(x)))];
  await env.DB.prepare(
    `INSERT INTO redemption_feedback(redemption_id,user_id,partner_id,offer_id,city_id,edition_id,rating,tags,comment,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(redemption_id) DO UPDATE SET rating=excluded.rating,tags=excluded.tags,comment=excluded.comment,updated_at=excluded.updated_at`)
    .bind(r!.id, a.user.id, r!.partner_id, r!.offer_id, r!.city_id, r!.edition_id, i.rating, tags.length ? tags.join('|') : null, i.comment || null, t, t).run();
  return json({ ok: true, rating: i.rating, tags });
}

/** A tela de "Cupom utilizado" pergunta só se a pesquisa estiver ligada e ainda não houver resposta. */
export async function surveyPending(env: Env, redemptionId: string) {
  if (!(await surveyEnabled(env))) return false;
  return !(await env.DB.prepare('SELECT 1 FROM redemption_feedback WHERE redemption_id=?').bind(redemptionId).first());
}

// ---------- Painel Tooru: Satisfação ----------
type Ctx = { env: Env; request: Request; auth: Auth; url: URL };

export async function adminSatisfaction({ env, url }: Ctx) {
  const { cityId, editionId } = await scopeOf(env, url);
  const days = Math.min(3650, Math.max(0, Number(url.searchParams.get('days') ?? '0') || 0));
  const since = days ? now() - days * 86400000 : 0;
  const where: string[] = ['f.created_at>=?'], args: unknown[] = [since];
  if (cityId) { where.push('f.city_id=?'); args.push(cityId); }
  if (editionId) { where.push('f.edition_id=?'); args.push(editionId); }
  const w = where.join(' AND ');
  const rw = ['r.created_at>=?', 'r.reversed_at IS NULL'], ra: unknown[] = [since];
  if (cityId) { rw.push('o.city_id=?'); ra.push(cityId); }
  if (editionId) { rw.push('r.edition_id=?'); ra.push(editionId); }
  const totals = await env.DB.prepare(`SELECT COUNT(*) n,AVG(rating) avg,SUM(rating>=4) good,SUM(rating<=2) bad FROM redemption_feedback f WHERE ${w}`).bind(...args)
    .first<{ n: number; avg: number | null; good: number | null; bad: number | null }>();
  const redemptions = await env.DB.prepare(`SELECT COUNT(*) n FROM redemptions r JOIN offers o ON o.id=r.offer_id WHERE ${rw.join(' AND ')}`).bind(...ra).first<{ n: number }>();
  const dist = await env.DB.prepare(`SELECT rating,COUNT(*) n FROM redemption_feedback f WHERE ${w} GROUP BY rating`).bind(...args).all<{ rating: number; n: number }>();
  const partners = await env.DB.prepare(
    `SELECT p.id,p.name,COUNT(*) n,AVG(f.rating) avg,SUM(f.rating<=2) bad,
      (SELECT COUNT(*) FROM redemptions r JOIN offers o ON o.id=r.offer_id WHERE o.partner_id=p.id AND ${rw.join(' AND ')}) redemptions
     FROM redemption_feedback f JOIN partners p ON p.id=f.partner_id WHERE ${w} GROUP BY p.id ORDER BY avg ASC,n DESC LIMIT 200`)
    .bind(...ra, ...args).all<{ id: string; name: string; n: number; avg: number; bad: number; redemptions: number }>();
  const tagRows = await env.DB.prepare(`SELECT f.partner_id,f.rating,f.tags FROM redemption_feedback f WHERE ${w} AND f.tags IS NOT NULL`).bind(...args)
    .all<{ partner_id: string; rating: number; tags: string }>();
  const count = (rows: typeof tagRows.results) => {
    const good = new Map<string, number>(), bad = new Map<string, number>();
    for (const r of rows) for (const t of r.tags.split('|')) { const m = r.rating >= 4 ? good : bad; m.set(t, (m.get(t) ?? 0) + 1); }
    const top = (m: Map<string, number>) => [...m].sort((x, y) => y[1] - x[1]).map(([tag, n]) => ({ tag, n }));
    return { good: top(good), bad: top(bad) };
  };
  const comments = await env.DB.prepare(
    `SELECT f.rating,f.comment,f.tags,f.created_at,p.name partner FROM redemption_feedback f JOIN partners p ON p.id=f.partner_id
     WHERE ${w} AND f.comment IS NOT NULL ORDER BY f.created_at DESC LIMIT 50`).bind(...args).all<{ rating: number; comment: string; tags: string | null; created_at: number; partner: string }>();
  const n = Number(totals?.n ?? 0);
  return json({
    settings: {
      surveyEnabled: await surveyEnabled(env),
      levels: formatLevels(parseLevels(await setting(env, 'savings_levels', ''))),
      showCommunity: (await setting(env, 'savings_show_community', '1')) === '1',
    },
    totals: { responses: n, redemptions: Number(redemptions?.n ?? 0), avg: totals?.avg ?? null, good: Number(totals?.good ?? 0), bad: Number(totals?.bad ?? 0) },
    distribution: [1, 2, 3, 4, 5].map(r => ({ rating: r, n: Number(dist.results.find(d => d.rating === r)?.n ?? 0) })),
    tags: count(tagRows.results),
    partners: partners.results.map(p => ({ ...p, tags: count(tagRows.results.filter(t => t.partner_id === p.id)) })),
    // Comentário vai sem nome nem e-mail: o painel mostra a opinião, não quem escreveu.
    comments: comments.results.map(c => ({ ...c, tags: c.tags ? c.tags.split('|') : [] })),
    tagOptions: { good: SURVEY_TAGS_GOOD, bad: SURVEY_TAGS_BAD },
  });
}

export async function setSatisfactionSettings({ env, request, auth }: Ctx) {
  const i = await body(request, z.object({ surveyEnabled: z.boolean(), levels: z.string().trim().min(3).max(400), showCommunity: z.boolean() }));
  const parsed = parseLevelsStrict(i.levels);
  if (!parsed) fail(422, 'LEVELS_INVALID');
  const levels = formatLevels(parsed!);
  const up = (k: string, v: string) => env.DB.prepare('INSERT INTO settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at').bind(k, v, now());
  await env.DB.batch([
    up('survey_enabled', i.surveyEnabled ? '1' : '0'), up('savings_levels', levels), up('savings_show_community', i.showCommunity ? '1' : '0'),
    auditStmt(env.DB, auth.user.id, 'SATISFACTION_SETTINGS', 'settings', 'satisfaction', { ...i, levels }),
  ]);
  return json({ ok: true, settings: { surveyEnabled: i.surveyEnabled, levels, showCommunity: i.showCommunity } });
}
