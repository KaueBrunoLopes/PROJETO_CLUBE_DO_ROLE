import { z } from 'zod';
import type { Env } from '../lib/env';
import { body, fail, json } from '../lib/http';
import { requireUser, type Auth } from '../lib/auth';
import { auditStmt } from '../lib/audit';
import { rateLimit } from '../lib/ratelimit';
import { newId, now } from '../lib/util';
import { activeEntitlement } from '../lib/redeem';
import { AI_BUDGET_MAX, aiStatus, estimateTokens, neuronsFor, AI_MODEL } from '../lib/ia';
import { AI_MAX_OUTPUT, SuggestInput, aiMessages, cityCoupons, suggest, type Draft } from '../lib/roteiros';
import { OCASIOES, economiaRoteiro } from '../../shared/roteiros';

/** Roteiros prontos de economia (DEC-068): painel Tooru (criar, sugerir, revisar, publicar) e Início do assinante. */
type Ctx = { env: Env; request: Request; auth: Auth; url: URL };

type Item = { roteiro_id: string; offer_id: string; position: number; note: string | null; title: string; partner: string; ref_value_cents: number | null; status: string; partner_active: number };
async function itemsOf(env: Env, ids: string[]): Promise<Item[]> {
  if (!ids.length) return [];
  const r = await env.DB.prepare(
    `SELECT ro.roteiro_id,ro.offer_id,ro.position,ro.note,v.title,p.name partner,v.ref_value_cents,o.status,p.active partner_active
     FROM roteiro_offers ro JOIN offers o ON o.id=ro.offer_id JOIN offer_versions v ON v.id=o.current_version_id JOIN partners p ON p.id=o.partner_id
     WHERE ro.roteiro_id IN (${ids.map(() => '?').join(',')}) ORDER BY ro.position`).bind(...ids).all<Item>();
  return r.results;
}

/** Pior caso de uma sugestão para a cota (entrada com todos os cupons da cidade + saída máxima). */
async function perCallMax(env: Env, cityId: string) {
  const cs = await cityCoupons(env, cityId);
  const msgs = aiMessages(cs, 5, 'x'.repeat(120), Array(15).fill('x'.repeat(40)));
  return neuronsFor(AI_MODEL, estimateTokens(msgs.reduce((a, m) => a + m.content.length, 0) + 200), AI_MAX_OUTPUT);
}

async function resolveCity(env: Env, city: string | null): Promise<string> {
  const c = city
    ? await env.DB.prepare('SELECT id FROM cities WHERE id=? OR slug=?').bind(city, city).first<{ id: string }>()
    : await env.DB.prepare('SELECT id FROM cities WHERE active=1 ORDER BY created_at LIMIT 1').first<{ id: string }>();
  if (!c) fail(404, 'CITY_NOT_FOUND');
  return c!.id;
}

export async function adminList({ env, url }: Ctx) {
  const cityId = await resolveCity(env, url.searchParams.get('city'));
  const rows = await env.DB.prepare('SELECT id,title,subtitle,occasion,status,source,sort,created_at,updated_at,published_at FROM roteiros WHERE city_id=? ORDER BY status=\'ARCHIVED\', sort, created_at DESC LIMIT 200')
    .bind(cityId).all<{ id: string; status: string }>();
  const items = await itemsOf(env, rows.results.map(r => r.id));
  const coupons = await cityCoupons(env, cityId);
  return json({
    city: cityId,
    roteiros: rows.results.map(r => {
      const its = items.filter(i => i.roteiro_id === r.id);
      const ok = its.filter(i => i.status === 'PUBLISHED' && i.partner_active);
      return { ...r, savingsCents: economiaRoteiro(ok), items: its.map(i => ({ offerId: i.offer_id, note: i.note, title: i.title, partner: i.partner, refValueCents: i.ref_value_cents, available: i.status === 'PUBLISHED' && !!i.partner_active })) };
    }),
    coupons: coupons.map(c => ({ id: c.id, partner: c.partner, title: c.title, category: c.category, refValueCents: c.ref_value_cents })),
    ai: await aiStatus(env, await perCallMax(env, cityId)),
    budgetMax: AI_BUDGET_MAX,
  });
}

const ItemsInput = z.array(z.object({ offerId: z.string().min(1).max(40), note: z.string().trim().max(40).optional().nullable() })).min(2).max(6);
const RoteiroInput = z.object({
  city: z.string().min(1).max(40),
  title: z.string().trim().min(3).max(80),
  subtitle: z.string().trim().max(140).optional().nullable(),
  occasion: z.enum(OCASIOES).default('outro'),
  sort: z.number().int().min(0).max(9999).default(100),
  items: ItemsInput,
});

/** Os cupons precisam ser da mesma cidade e estar publicados; parceiro repetido é aceito (o admin decide). */
async function checkItems(env: Env, cityId: string, items: z.infer<typeof ItemsInput>) {
  const ids = [...new Set(items.map(i => i.offerId))];
  if (ids.length !== items.length) fail(422, 'DUPLICATE_OFFER');
  const r = await env.DB.prepare(`SELECT id FROM offers WHERE city_id=? AND status='PUBLISHED' AND id IN (${ids.map(() => '?').join(',')})`).bind(cityId, ...ids).all<{ id: string }>();
  if (r.results.length !== ids.length) fail(422, 'OFFER_NOT_AVAILABLE');
}
const itemStmts = (env: Env, id: string, items: Array<{ offerId: string; note?: string | null }>) => [
  env.DB.prepare('DELETE FROM roteiro_offers WHERE roteiro_id=?').bind(id),
  ...items.map((i, n) => env.DB.prepare('INSERT INTO roteiro_offers(roteiro_id,offer_id,position,note) VALUES(?,?,?,?)').bind(id, i.offerId, n, i.note || null)),
];

export async function adminSave({ env, request, auth }: Ctx, id?: string) {
  const i = await body(request, RoteiroInput);
  const cityId = await resolveCity(env, i.city);
  await checkItems(env, cityId, i.items);
  const t = now();
  if (id) {
    const cur = await env.DB.prepare('SELECT id,city_id FROM roteiros WHERE id=?').bind(id).first<{ id: string; city_id: string }>();
    if (!cur) fail(404, 'NOT_FOUND');
    if (cur!.city_id !== cityId) fail(422, 'CITY_MISMATCH');
    await env.DB.batch([
      env.DB.prepare('UPDATE roteiros SET title=?,subtitle=?,occasion=?,sort=?,updated_at=? WHERE id=?').bind(i.title, i.subtitle || null, i.occasion, i.sort, t, id),
      ...itemStmts(env, id, i.items),
      auditStmt(env.DB, auth.user.id, 'ROTEIRO_UPDATE', 'roteiro', id, { title: i.title, items: i.items.length }),
    ]);
    return json({ id });
  }
  const nid = newId('rot');
  await env.DB.batch([
    env.DB.prepare('INSERT INTO roteiros(id,city_id,title,subtitle,occasion,status,source,sort,created_by,created_at,updated_at) VALUES(?,?,?,?,?,\'DRAFT\',\'MANUAL\',?,?,?,?)')
      .bind(nid, cityId, i.title, i.subtitle || null, i.occasion, i.sort, auth.user.id, t, t),
    ...itemStmts(env, nid, i.items),
    auditStmt(env.DB, auth.user.id, 'ROTEIRO_CREATE', 'roteiro', nid, { title: i.title, items: i.items.length }),
  ]);
  return json({ id: nid });
}

export async function adminStatus({ env, request, auth }: Ctx, id: string) {
  const i = await body(request, z.object({ status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']) }));
  const cur = await env.DB.prepare('SELECT id FROM roteiros WHERE id=?').bind(id).first();
  if (!cur) fail(404, 'NOT_FOUND');
  if (i.status === 'PUBLISHED') {
    // Publicar exige pelo menos 2 cupons ainda disponíveis (o cliente só vê roteiro que dá para fazer).
    const n = await env.DB.prepare("SELECT COUNT(*) n FROM roteiro_offers ro JOIN offers o ON o.id=ro.offer_id JOIN partners p ON p.id=o.partner_id WHERE ro.roteiro_id=? AND o.status='PUBLISHED' AND p.active=1").bind(id).first<{ n: number }>();
    if ((n?.n ?? 0) < 2) fail(422, 'ROTEIRO_INCOMPLETE');
  }
  const t = now();
  await env.DB.batch([
    env.DB.prepare('UPDATE roteiros SET status=?,updated_at=?,published_at=CASE WHEN ?=\'PUBLISHED\' THEN COALESCE(published_at,?) ELSE published_at END WHERE id=?').bind(i.status, t, i.status, t, id),
    auditStmt(env.DB, auth.user.id, 'ROTEIRO_STATUS', 'roteiro', id, i),
  ]);
  return json({ ok: true });
}

export async function adminDelete({ env, auth }: Ctx, id: string) {
  const cur = await env.DB.prepare('SELECT status FROM roteiros WHERE id=?').bind(id).first<{ status: string }>();
  if (!cur) fail(404, 'NOT_FOUND');
  if (cur!.status === 'PUBLISHED') fail(409, 'ARCHIVE_FIRST');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM roteiro_offers WHERE roteiro_id=?').bind(id),
    env.DB.prepare('DELETE FROM roteiros WHERE id=?').bind(id),
    auditStmt(env.DB, auth.user.id, 'ROTEIRO_DELETE', 'roteiro', id),
  ]);
  return json({ ok: true });
}

/** Sugestões entram como RASCUNHO: nada aparece ao cliente sem o admin revisar e publicar. */
export async function adminSuggest({ env, request, auth }: Ctx) {
  const i = await body(request, SuggestInput);
  const cityId = await resolveCity(env, i.city);
  await rateLimit(env.DB, `roteiro-ia:${auth.user.id}`, 10, 3600000);
  const cs = await cityCoupons(env, cityId);
  if (cs.length < 2 || new Set(cs.map(c => c.partner_id)).size < 2) fail(422, 'NOT_ENOUGH_OFFERS');
  const existing = (await env.DB.prepare("SELECT title FROM roteiros WHERE city_id=? AND status!='ARCHIVED' ORDER BY created_at DESC LIMIT 15").bind(cityId).all<{ title: string }>()).results.map(r => r.title);
  const { drafts, source, fallback } = await suggest(env, cs, i, existing);
  if (!drafts.length) fail(422, i.modo === 'ia' ? 'AI_EMPTY' : 'AUTO_EMPTY');
  const t = now();
  const ids: string[] = [];
  const stmts: D1PreparedStatement[] = [];
  drafts.forEach((d: Draft) => {
    const id = newId('rot'); ids.push(id);
    stmts.push(env.DB.prepare('INSERT INTO roteiros(id,city_id,title,subtitle,occasion,status,source,ai_model,sort,created_by,created_at,updated_at) VALUES(?,?,?,?,?,\'DRAFT\',?,?,100,?,?,?)')
      .bind(id, cityId, d.title, d.subtitle, d.occasion, source, source === 'IA' ? AI_MODEL : null, auth.user.id, t, t), ...itemStmts(env, id, d.items));
  });
  stmts.push(auditStmt(env.DB, auth.user.id, 'ROTEIRO_SUGGEST', 'roteiro', null, { city: cityId, source, count: drafts.length, tema: i.tema ?? null }));
  await env.DB.batch(stmts);
  return json({ ids, source, fallback: !!fallback, ai: await aiStatus(env, await perCallMax(env, cityId)) });
}

export async function adminAiSettings({ env, request, auth }: Ctx) {
  const i = await body(request, z.object({ enabled: z.boolean(), budget: z.number().int().min(100).max(AI_BUDGET_MAX) }));
  const t = now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO settings(key,value,updated_at) VALUES('ai_enabled',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").bind(i.enabled ? '1' : '0', t),
    env.DB.prepare("INSERT INTO settings(key,value,updated_at) VALUES('ai_neurons_day_budget',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").bind(String(i.budget), t),
    auditStmt(env.DB, auth.user.id, 'AI_SETTINGS', 'settings', 'ai', i),
  ]);
  return json({ ok: true });
}

export function adminRoteirosRoute(ctx: Ctx, m: string, r0?: string, r1?: string, r2?: string): Promise<Response> | null {
  if (r0 !== 'roteiros') return null;
  if (m === 'GET' && !r1) return adminList(ctx);
  if (m === 'POST' && !r1) return adminSave(ctx);
  if (m === 'POST' && r1 === 'sugerir') return adminSuggest(ctx);
  if (m === 'POST' && r1 === 'ia') return adminAiSettings(ctx);
  if (m === 'PUT' && r1 && !r2) return adminSave(ctx, r1);
  if (m === 'POST' && r1 && r2 === 'status') return adminStatus(ctx, r1);
  if (m === 'DELETE' && r1 && !r2) return adminDelete(ctx, r1);
  return null;
}

/** Início do assinante: roteiros publicados da cidade dele, só com cupons ainda disponíveis (mínimo 2). */
export async function memberRoteiros(env: Env, request: Request, auth: Auth | null) {
  const a = requireUser(auth);
  const slug = new URL(request.url).searchParams.get('city') ?? '';
  const city = await env.DB.prepare('SELECT id FROM cities WHERE slug=?').bind(slug).first<{ id: string }>();
  if (!city) fail(404, 'CITY_NOT_FOUND');
  if (!(await activeEntitlement(env.DB, a.user.id, city!.id))) fail(403, 'NO_ACTIVE_ACCESS');
  const rows = await env.DB.prepare("SELECT id,title,subtitle,occasion FROM roteiros WHERE city_id=? AND status='PUBLISHED' ORDER BY sort, published_at DESC LIMIT 12")
    .bind(city!.id).all<{ id: string; title: string; subtitle: string | null; occasion: string }>();
  const items = await itemsOf(env, rows.results.map(r => r.id));
  const out = rows.results.map(r => {
    const its = items.filter(i => i.roteiro_id === r.id && i.status === 'PUBLISHED' && i.partner_active);
    return { ...r, savingsCents: economiaRoteiro(its), items: its.map(i => ({ offerId: i.offer_id, note: i.note })) };
  }).filter(r => r.items.length >= 2);
  return json({ roteiros: out });
}
