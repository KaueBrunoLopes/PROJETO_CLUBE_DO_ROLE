import { z } from 'zod';
import type { Env } from '../lib/env';
import { appOrigin } from '../lib/env';
import { body, fail, json } from '../lib/http';
import type { Auth } from '../lib/auth';
import { auditStmt } from '../lib/audit';
import { newId, now } from '../lib/util';
import { emailDailyLimit, emailsSentToday } from '../lib/email';
import { scopeOf } from './admin';
import {
  AUTO_KEYS, DAY, SEGMENTS, autoTargets, filterSubscribers, loadAutoConfig, loadCheckouts, loadNoPurchase, loadSegment, loadSubscribers,
  rememberOriginStmt, renderText, sendCampaign, type Person, type Segment,
} from '../lib/clientes';

/** Painel "Clientes e engajamento" (pedido do Kaue, 11/12/2026). */
type Ctx = { env: Env; request: Request; auth: Auth; url: URL };
const intParam = (url: URL, k: string, d: number, max = 3650) => { const n = Number(url.searchParams.get(k)); return Number.isFinite(n) && url.searchParams.has(k) ? Math.max(0, Math.min(max, Math.floor(n))) : d; };

/** Linha da lista para o painel (sem nada além do que a tela usa). */
const row = (p: Person) => ({
  userId: p.userId, email: p.email, name: p.name, city: p.city, optOut: p.optOut, devices: p.devices,
  since: p.since ?? null, validUntil: p.validUntil ?? null, uses: p.uses, lastUse: p.lastUse, saved: p.saved, available: p.available, favs: p.favs, favToday: p.favToday,
  purchaseStatus: p.purchaseStatus ?? null, amount: p.amount ?? null, startedAt: p.startedAt ?? null, attempts: p.attempts ?? null, kind: p.kind ?? null, createdAt: p.createdAt ?? null,
});

export async function clientesResumo({ env, url }: Ctx) {
  const { cityId, editionId } = await scopeOf(env, url);
  const inactiveDays = intParam(url, 'inativos', 30), endDays = intParam(url, 'vencendo', 30);
  const t = now();
  const subs = await loadSubscribers(env, cityId, t, editionId);
  const started = subs.filter(p => (p.validFrom ?? 0) <= t);
  const checkouts = await loadCheckouts(env, cityId, 30, t, editionId);
  const noPurchase = await loadNoPurchase(env, 30, t);
  const since = new Date(t - 30 * DAY).toISOString().slice(0, 10);
  const visits = await env.DB.prepare("SELECT COALESCE(SUM(n),0) n FROM page_visits WHERE page='venda' AND day>=?").bind(since).first<{ n: number }>();
  const signups = await env.DB.prepare('SELECT COUNT(*) n FROM users u WHERE u.created_at>=? AND NOT EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=u.id AND r.revoked_at IS NULL)').bind(t - 30 * DAY).first<{ n: number }>();
  const startedPay = await env.DB.prepare(`SELECT COUNT(DISTINCT p.user_id) n FROM purchases p JOIN editions ed ON ed.id=p.edition_id WHERE p.created_at>=? ${cityId ? 'AND ed.city_id=?' : ''} ${editionId ? 'AND p.edition_id=?' : ''}`).bind(t - 30 * DAY, ...(cityId ? [cityId] : []), ...(editionId ? [editionId] : [])).first<{ n: number }>();
  const paid = await env.DB.prepare(`SELECT COUNT(DISTINCT p.user_id) n FROM purchases p JOIN editions ed ON ed.id=p.edition_id WHERE p.status IN ('CONFIRMED','REVIEW') AND p.created_at>=? ${cityId ? 'AND ed.city_id=?' : ''} ${editionId ? 'AND p.edition_id=?' : ''}`).bind(t - 30 * DAY, ...(cityId ? [cityId] : []), ...(editionId ? [editionId] : [])).first<{ n: number }>();
  const usersWith = (l: Person[], f: (p: Person) => boolean) => new Set(l.filter(f).map(p => p.userId)).size;
  return json({
    generatedAt: t, params: { inactiveDays, endDays },
    subscribers: {
      total: new Set(subs.map(p => p.userId)).size,
      started: new Set(started.map(p => p.userId)).size,
      neverUsed: usersWith(filterSubscribers(subs, 'nunca_usaram', 0, t), () => true),
      inactive: usersWith(filterSubscribers(subs, 'inativos', inactiveDays, t), () => true),
      ending: usersWith(filterSubscribers(subs, 'vencendo', endDays, t), () => true),
      favToday: usersWith(subs, p => p.favToday > 0),
      withPush: usersWith(subs, p => p.devices > 0),
      emailOk: usersWith(subs, p => !p.optOut),
      saved: subs.reduce((a, p) => a + p.saved, 0),
      uses: subs.reduce((a, p) => a + p.uses, 0),
      available: subs.reduce((a, p) => a + p.available, 0),
    },
    checkouts: { n: checkouts.length, value: checkouts.reduce((a, p) => a + (p.amount ?? 0), 0) },
    noPurchase: noPurchase.length,
    funnel30: { visits: visits?.n ?? 0, signups: signups?.n ?? 0, startedPay: startedPay?.n ?? 0, paid: paid?.n ?? 0 },
  });
}

export async function clientesLista({ env, url }: Ctx) {
  const segment = (url.searchParams.get('segment') ?? 'ativos') as Segment;
  if (!SEGMENTS.includes(segment) || segment === 'ids') fail(422, 'SEGMENT_INVALID');
  const days = intParam(url, 'days', segment === 'inativos' || segment === 'vencendo' || segment === 'checkout' ? 30 : 0);
  const people = await loadSegment(env, { segment, days, ...(await scopeOf(env, url)) });
  return json({ segment, days, total: people.length, people: people.slice(0, 2000).map(row) });
}

const Audience = z.object({
  segment: z.enum(SEGMENTS), days: z.number().int().min(0).max(3650).default(0), cityId: z.string().max(64).nullable().default(null), editionId: z.string().max(64).nullable().default(null),
  ids: z.array(z.string().max(64)).max(1000).optional(),
});
const Message = Audience.extend({
  channel: z.enum(['PUSH', 'EMAIL', 'BOTH']), title: z.string().trim().min(3).max(80), body: z.string().trim().min(3).max(600),
});

/** Quantas pessoas recebem por canal e como fica a mensagem para a primeira delas, antes de enviar. */
export async function clientesPrevia({ env, request }: Ctx) {
  const i = await body(request, Message);
  const people = await loadSegment(env, i);
  const origin = appOrigin(env, request);
  const wantPush = i.channel !== 'EMAIL', wantMail = i.channel !== 'PUSH';
  const push = wantPush ? people.filter(p => p.devices > 0).length : 0;
  const email = wantMail ? people.filter(p => !p.optOut).length : 0;
  const reach = people.filter(p => (wantPush && p.devices > 0) || (wantMail && !p.optOut)).length;
  const first = people[0];
  return json({
    people: people.length, reach, push, email, optOut: wantMail ? people.filter(p => p.optOut).length : 0,
    emailToday: await emailsSentToday(env), emailLimit: await emailDailyLimit(env),
    sample: first ? { name: first.name ?? first.email, title: renderText(i.title, first, origin), body: renderText(i.body, first, origin) } : null,
  });
}

export async function clientesEnviar({ env, request, auth }: Ctx) {
  const i = await body(request, Message.extend({ confirm: z.literal(true) }));
  if (i.segment === 'ids' && !i.ids?.length) fail(422, 'NO_RECIPIENTS');
  const people = await loadSegment(env, i);
  if (!people.length) fail(422, 'NO_RECIPIENTS');
  if (people.length > 3000) fail(422, 'TOO_MANY_RECIPIENTS');
  const origin = appOrigin(env, request);
  const r = await sendCampaign(env, { source: 'MANUAL', segment: i.segment, cityId: i.cityId, channel: i.channel, title: i.title, body: i.body, people, createdBy: auth.user.id, origin, extraStmts: [rememberOriginStmt(env, origin)] });
  return json({ ok: true, ...r, emailToday: await emailsSentToday(env), emailLimit: await emailDailyLimit(env) });
}

/** Histórico de envios com resultado: quem usou um cupom (ou comprou) em até 7 dias depois da mensagem. */
export async function clientesHistorico({ env }: Ctx) {
  const rows = await env.DB.prepare(
    `SELECT c.id,c.source,c.automation,c.segment,c.channel,c.title,c.recipients,c.push_queued,c.email_queued,c.created_at,u.email created_by,
      (SELECT COUNT(DISTINCT l.user_id) FROM contact_log l WHERE l.campaign_id=c.id AND EXISTS(SELECT 1 FROM redemptions r WHERE r.user_id=l.user_id AND r.reversed_at IS NULL AND r.created_at>l.at AND r.created_at<=l.at+?)) used7,
      (SELECT COUNT(DISTINCT l.user_id) FROM contact_log l WHERE l.campaign_id=c.id AND EXISTS(SELECT 1 FROM entitlements e WHERE e.user_id=l.user_id AND e.created_at>l.at AND e.created_at<=l.at+?)) bought7
     FROM campaigns c LEFT JOIN users u ON u.id=c.created_by ORDER BY c.created_at DESC LIMIT 100`).bind(7 * DAY, 7 * DAY).all();
  const pending = await env.DB.prepare("SELECT COUNT(*) n FROM outbox WHERE kind='CAMPAIGN_EMAIL' AND status='PENDING'").first<{ n: number }>();
  return json({ campaigns: rows.results, emailPending: pending?.n ?? 0, emailToday: await emailsSentToday(env), emailLimit: await emailDailyLimit(env) });
}

// ---------- Modelos ----------
const Template = z.object({ name: z.string().trim().min(2).max(60), title: z.string().trim().min(3).max(80), body: z.string().trim().min(3).max(600) });
export async function modelosLista({ env }: Ctx) {
  return json({ templates: (await env.DB.prepare('SELECT * FROM message_templates ORDER BY created_at,name').all()).results });
}
export async function modeloSalvar({ env, request, auth }: Ctx, id?: string) {
  const i = await body(request, Template);
  const t = now();
  const tid = id ?? newId('tpl');
  if (id) {
    const r = await env.DB.prepare('UPDATE message_templates SET name=?,title=?,body=?,updated_at=? WHERE id=?').bind(i.name, i.title, i.body, t, id).run();
    if (!r.meta.changes) fail(404, 'TEMPLATE_NOT_FOUND');
  } else await env.DB.prepare('INSERT INTO message_templates(id,name,title,body,created_at,updated_at) VALUES(?,?,?,?,?,?)').bind(tid, i.name, i.title, i.body, t, t).run();
  await env.DB.batch([auditStmt(env.DB, auth.user.id, id ? 'TEMPLATE_UPDATED' : 'TEMPLATE_CREATED', 'message_template', tid, i)]);
  return json({ id: tid });
}
export async function modeloExcluir({ env, auth }: Ctx, id: string) {
  const cfg = await loadAutoConfig(env);
  if (AUTO_KEYS.some(k => cfg.items[k].templateId === id)) fail(409, 'TEMPLATE_IN_USE');
  await env.DB.batch([env.DB.prepare('DELETE FROM message_templates WHERE id=?').bind(id), auditStmt(env.DB, auth.user.id, 'TEMPLATE_DELETED', 'message_template', id, {})]);
  return json({ ok: true });
}

// ---------- Automáticos ----------
const Item = z.object({ on: z.boolean(), param: z.number().int().min(0).max(365), channel: z.enum(['PUSH', 'EMAIL', 'BOTH']), templateId: z.string().max(64) });
const AutoInput = z.object({
  hour: z.number().int().min(0).max(23), minDays: z.number().int().min(0).max(60), emailDailyLimit: z.number().int().min(0).max(100000),
  items: z.object(Object.fromEntries(AUTO_KEYS.map(k => [k, Item])) as Record<(typeof AUTO_KEYS)[number], typeof Item>),
});
const PARAM_LIMITS: Record<string, [number, number]> = { primeiro: [1, 120], saudade: [7, 365], favoritos: [0, 6], fim: [1, 120], economia: [1, 28], checkout: [1, 168] };

/** Configuração + quantas pessoas cada regra alcançaria hoje (prévia, sem enviar). */
export async function automacoesGet({ env }: Ctx) {
  const cfg = await loadAutoConfig(env);
  const t = now();
  const cities = await env.DB.prepare('SELECT id,timezone FROM cities WHERE active=1').all<{ id: string; timezone: string }>();
  const preview: Record<string, number> = Object.fromEntries(AUTO_KEYS.map(k => [k, 0]));
  for (const c of cities.results) {
    const subs = await loadSubscribers(env, c.id, t);
    const checkouts = await loadCheckouts(env, c.id, 8, t);
    for (const k of AUTO_KEYS) {
      // Para a prévia, "favoritos" e "economia" contam como se hoje fosse o dia escolhido.
      const param = cfg.items[k].param;
      const list = k === 'favoritos' ? subs.filter(p => p.favToday > 0) : k === 'economia' ? subs.filter(p => p.saved > 0 && (p.validFrom ?? 0) <= t) : autoTargets(k, param, subs, checkouts, t, c.timezone).map(x => x.p);
      if (!list.length) continue;
      const keys = k === 'favoritos' || k === 'economia' ? [] : autoTargets(k, param, subs, checkouts, t, c.timezone).map(x => x.key);
      let done = 0;
      for (let j = 0; j < keys.length; j += 90) {
        const part = keys.slice(j, j + 90);
        done += (await env.DB.prepare(`SELECT COUNT(*) n FROM automation_sent WHERE key IN (${part.map(() => '?').join(',')})`).bind(...part).first<{ n: number }>())?.n ?? 0;
      }
      preview[k] = (preview[k] ?? 0) + list.length - done;
    }
  }
  const sent30 = await env.DB.prepare("SELECT automation,SUM(recipients) n FROM campaigns WHERE source='AUTO' AND created_at>=? GROUP BY automation").bind(t - 30 * DAY).all<{ automation: string; n: number }>();
  return json({ config: cfg, emailDailyLimit: await emailDailyLimit(env), preview, sent30: Object.fromEntries(sent30.results.map(r => [r.automation, r.n])) });
}

export async function automacoesSalvar({ env, request, auth }: Ctx) {
  const i = await body(request, AutoInput);
  for (const k of AUTO_KEYS) {
    const [lo, hi] = PARAM_LIMITS[k]!;
    if (i.items[k].param < lo || i.items[k].param > hi) fail(422, 'PARAM_INVALID', { automation: k });
  }
  const ids = new Set((await env.DB.prepare('SELECT id FROM message_templates').all<{ id: string }>()).results.map(r => r.id));
  if (AUTO_KEYS.some(k => !ids.has(i.items[k].templateId))) fail(422, 'TEMPLATE_NOT_FOUND');
  const t = now();
  const up = (k: string, v: string) => env.DB.prepare('INSERT INTO settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at').bind(k, v, t);
  await env.DB.batch([
    up('automations', JSON.stringify({ hour: i.hour, minDays: i.minDays, items: i.items })),
    up('email_daily_limit', String(i.emailDailyLimit)),
    rememberOriginStmt(env, appOrigin(env, request)),
    auditStmt(env.DB, auth.user.id, 'AUTOMATIONS_SAVED', 'settings', 'automations', i),
  ]);
  return json({ ok: true });
}
