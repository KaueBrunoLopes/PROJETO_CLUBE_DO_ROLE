// Indicadores fora do painel admin.
// DEC-040: contador anônimo de visitas da página de venda (só um número por dia; sem IP, cookie ou identificador).
// DEC-041: o parceiro vê contagens agregadas da própria empresa, sem nenhum dado de cliente.
import { z } from 'zod';
import type { Env } from '../lib/env';
import { body, json } from '../lib/http';
import { type Auth, operatorLocations, requireOperator } from '../lib/auth';
import { bucketsBetween, tzOffsetMinutes } from '../lib/metrics';
import { epochToLocalDate, localDateToEpoch } from '../../shared/schedule';
import { now } from '../lib/util';

const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|headless|lighthouse|monitor/i;

export async function countVisit(env: Env, request: Request) {
  const i = await body(request, z.object({ page: z.enum(['venda']) }), 256);
  if (!BOT.test(request.headers.get('user-agent') ?? '')) {
    const tz = (await env.DB.prepare('SELECT timezone FROM cities ORDER BY created_at LIMIT 1').first<{ timezone: string }>())?.timezone ?? 'America/Campo_Grande';
    await env.DB.prepare('INSERT INTO page_visits(day,page,n) VALUES(?,?,1) ON CONFLICT(day,page) DO UPDATE SET n=n+1')
      .bind(epochToLocalDate(now(), tz), i.page).run();
  }
  return new Response(null, { status: 204 });
}

const addDays = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

/** Números da empresa do atendente: usos por dia, por oferta, por unidade e por dia da semana. Nada identifica clientes. */
export async function operatorStats(env: Env, request: Request, auth: Auth | null) {
  const a = requireOperator(auth);
  const days = [7, 30, 90].includes(Number(new URL(request.url).searchParams.get('days'))) ? Number(new URL(request.url).searchParams.get('days')) : 30;
  const mine = operatorLocations(a);
  const own = await env.DB.prepare(
    `SELECT DISTINCT p.id,p.name,c.timezone FROM locations l JOIN partners p ON p.id=l.partner_id JOIN cities c ON c.id=l.city_id WHERE l.id IN (${mine.map(() => '?').join(',')})`)
    .bind(...mine).all<{ id: string; name: string; timezone: string }>();
  const partners = own.results;
  const tz = partners[0]?.timezone ?? 'America/Campo_Grande';
  const t = now();
  const to = epochToLocalDate(t, tz), from = addDays(to, -(days - 1)), prevFrom = addDays(from, -days);
  const A = localDateToEpoch(from, tz)!, B = localDateToEpoch(addDays(to, 1), tz)!, C = localDateToEpoch(prevFrom, tz)!;
  const off = tzOffsetMinutes(tz, t);
  const pIds = partners.map(p => p.id);
  const inP = pIds.map(() => '?').join(',');
  const base = `FROM redemptions r JOIN locations l ON l.id=r.location_id WHERE r.reversed_at IS NULL AND l.partner_id IN (${inP})`;
  const [tot, byDay, byOffer, byLoc, byDow] = await env.DB.batch([
    env.DB.prepare(`SELECT coalesce(sum(r.created_at>=?),0) cur,coalesce(sum(r.created_at<?),0) prev,COUNT(DISTINCT CASE WHEN r.created_at>=? THEN r.user_id END) customers ${base} AND r.created_at>=? AND r.created_at<?`)
      .bind(A, A, A, ...pIds, C, B),
    env.DB.prepare(`SELECT date(r.created_at/1000,'unixepoch','${off} minutes') k,COUNT(*) n ${base} AND r.created_at>=? AND r.created_at<? GROUP BY 1`).bind(...pIds, A, B),
    env.DB.prepare(`SELECT coalesce((SELECT v.title FROM offers o JOIN offer_versions v ON v.id=o.current_version_id WHERE o.id=r.offer_id),json_extract(max(r.snapshot_json),'$.title')) title,COUNT(*) n ${base} AND r.created_at>=? AND r.created_at<? GROUP BY r.offer_id ORDER BY n DESC LIMIT 50`).bind(...pIds, A, B),
    env.DB.prepare(`SELECT l.name,COUNT(*) n ${base} AND r.created_at>=? AND r.created_at<? GROUP BY l.id ORDER BY n DESC`).bind(...pIds, A, B),
    env.DB.prepare(`SELECT CAST(strftime('%w',r.created_at/1000,'unixepoch','${off} minutes') AS INTEGER) dow,COUNT(*) n ${base} AND r.created_at>=? AND r.created_at<? GROUP BY 1`).bind(...pIds, A, B),
  ]);
  const rows = (x: D1Result | undefined) => (x?.results ?? []) as Array<Record<string, unknown>>;
  const keys = bucketsBetween(from, to, 'day');
  const dayMap = new Map(rows(byDay).map(r => [String(r.k), Number(r.n)]));
  const week = Array<number>(7).fill(0);
  for (const r of rows(byDow)) week[(Number(r.dow) + 6) % 7] = Number(r.n); // 0 = segunda
  const t0 = rows(tot)[0] ?? {};
  return json({
    partners: partners.map(p => p.name), days, from, to,
    uses: Number(t0.cur ?? 0), prev: Number(t0.prev ?? 0), customers: Number(t0.customers ?? 0),
    byDay: keys.map(k => ({ day: k, n: dayMap.get(k) ?? 0 })),
    byOffer: rows(byOffer).map(r => ({ title: String(r.title ?? '—'), n: Number(r.n) })),
    byLocation: rows(byLoc).map(r => ({ name: String(r.name), n: Number(r.n) })),
    byWeekday: week,
  });
}
