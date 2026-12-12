// Painel de indicadores do admin (DEC-008b e Documentação Conceitual §16).
// Só leitura e agregado: nenhum dado pessoal sai daqui (sem e-mail, nome ou CPF).
// Todas as consultas vão num único db.batch(): um acesso ao D1 por carregamento do painel.
import { localDateToEpoch } from '../../shared/schedule';

export type Group = 'day' | 'week' | 'month';
export type MetricsQuery = { city?: string | null; edition?: string | null; from: string; to: string; group: Group };

const DAY_MS = 86400000;
const addDays = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);

/** Deslocamento do fuso em minutos (ex.: -240 para America/Campo_Grande). O Brasil não tem horário de verão desde 2019. */
export function tzOffsetMinutes(timeZone: string, at = Date.now()): number {
  const p = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(at));
  const g = (t: string) => Number(p.find(x => x.type === t)?.value);
  return Math.round((Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute')) - Math.floor(at / 60000) * 60000) / 60000);
}

/** Primeiro dia do balde (dia, segunda-feira da semana ou dia 1 do mês) de uma data local AAAA-MM-DD. */
export function bucketOf(d: string, group: Group): string {
  if (group === 'month') return `${d.slice(0, 7)}-01`;
  if (group === 'week') { const wd = (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7; return addDays(d, -wd); }
  return d;
}
/** Todos os baldes do período, em ordem, para o gráfico não pular dias sem movimento. */
export function bucketsBetween(from: string, to: string, group: Group): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) { const b = bucketOf(d, group); if (out[out.length - 1] !== b) out.push(b); }
  return out;
}
export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m]! : Math.round((s[m - 1]! + s[m]!) / 2);
}

type R = Record<string, unknown>;
const n = (v: unknown) => Number(v ?? 0) || 0;

export async function computeMetrics(db: D1Database, q: MetricsQuery, nowMs = Date.now()) {
  // Escopo: edição > cidade > tudo. Com edição, a cidade é a dela.
  let cityId = q.city || null;
  if (q.edition) {
    const e = await db.prepare('SELECT city_id FROM editions WHERE id=?').bind(q.edition).first<{ city_id: string }>();
    cityId = e?.city_id ?? '__none__';
  }
  const tz = (cityId && (await db.prepare('SELECT timezone FROM cities WHERE id=?').bind(cityId).first<{ timezone: string }>())?.timezone)
    || (await db.prepare('SELECT timezone FROM cities ORDER BY created_at LIMIT 1').first<{ timezone: string }>())?.timezone
    || 'America/Campo_Grande';
  const off = tzOffsetMinutes(tz, nowMs); // inteiro calculado aqui: seguro para entrar no SQL
  const loc = (col: string) => `${col}/1000,'unixepoch','${off} minutes'`;
  const bucketSql = (col: string) => q.group === 'month' ? `strftime('%Y-%m-01',${loc(col)})`
    : q.group === 'week' ? `date(${loc(col)},'-6 days','weekday 1')` : `date(${loc(col)})`;

  const len = daysBetween(q.from, q.to) + 1;
  const prevTo = addDays(q.from, -1), prevFrom = addDays(q.from, -len);
  const a = localDateToEpoch(q.from, tz)!, b = localDateToEpoch(addDays(q.to, 1), tz)!, c = localDateToEpoch(prevFrom, tz)!;

  const sc = (col: string): [string, unknown[]] => q.edition ? [`${col}=?`, [q.edition]] : cityId ? [`${col} IN (SELECT id FROM editions WHERE city_id=?)`, [cityId]] : ['1=1', []];
  const [sP, aP] = sc('p.edition_id'), [sE, aE] = sc('e.edition_id'), [sR, aR] = sc('r.edition_id'), [sG, aG] = sc('g.edition_id');
  const cityOnly = (col: string): [string, unknown[]] => cityId ? [`${col}=?`, [cityId]] : ['1=1', []];
  const [sPt, aPt] = cityId ? ['EXISTS(SELECT 1 FROM locations lx WHERE lx.partner_id=pt.id AND lx.city_id=?)', [cityId]] : ['1=1', []];
  const [sO, aO] = cityOnly('o.city_id');
  const [sEd, aEd] = q.edition ? ['ed.id=?', [q.edition]] : cityOnly('ed.city_id');

  const names: string[] = [];
  const stmts: D1PreparedStatement[] = [];
  const add = (name: string, sql: string, ...args: unknown[]) => { names.push(name); stmts.push(db.prepare(sql).bind(...args)); };
  const sold = (from: number, to: number) => [`SELECT COUNT(*) n,coalesce(sum(amount_cents),0) revenue,coalesce(sum(original_cents),0) gross,coalesce(sum(discount_cents),0) discount,
      coalesce(sum(kind='GIFT'),0) gifts,coalesce(sum(promo_code_id IS NOT NULL),0) promo FROM purchases p WHERE confirmed_at>=? AND confirmed_at<? AND ${sP}`, from, to, ...aP] as const;
  add('sales', ...sold(a, b));
  add('salesPrev', ...sold(c, a));
  const refunds = (from: number, to: number) => [`SELECT COUNT(*) n,coalesce(sum(amount_cents),0) total FROM purchases p WHERE status='REFUNDED' AND updated_at>=? AND updated_at<? AND ${sP}`, from, to, ...aP] as const;
  add('refunds', ...refunds(a, b));
  add('refundsPrev', ...refunds(c, a));
  add('funnel', `SELECT status,COUNT(*) n FROM purchases p WHERE created_at>=? AND created_at<? AND ${sP} GROUP BY status`, a, b, ...aP);
  add('funnelPrev', `SELECT status,COUNT(*) n FROM purchases p WHERE created_at>=? AND created_at<? AND ${sP} GROUP BY status`, c, a, ...aP);
  add('payMix', `SELECT coalesce(bt,'?') bt,parts>1 parc,COUNT(*) n,coalesce(sum(amount_cents),0) total FROM (
      SELECT p.amount_cents,(SELECT pp.billing_type FROM purchase_payments pp WHERE pp.purchase_id=p.id ORDER BY pp.updated_at DESC LIMIT 1) bt,
        (SELECT COUNT(*) FROM purchase_payments pp WHERE pp.purchase_id=p.id) parts
      FROM purchases p WHERE confirmed_at>=? AND confirmed_at<? AND ${sP}) GROUP BY 1,2`, a, b, ...aP);
  const ents = (from: number, to: number) => [`SELECT source,COUNT(*) n FROM entitlements e WHERE created_at>=? AND created_at<? AND ${sE} GROUP BY source`, from, to, ...aE] as const;
  add('newSubs', ...ents(a, b));
  add('newSubsPrev', ...ents(c, a));
  const [sE2] = sc('e2.edition_id');
  add('active', `SELECT COUNT(*) n,coalesce(sum(EXISTS(SELECT 1 FROM redemptions r WHERE r.entitlement_id=e.id AND r.reversed_at IS NULL)),0) activated,
      (SELECT COUNT(*) FROM redemptions r JOIN entitlements e2 ON e2.id=r.entitlement_id WHERE r.reversed_at IS NULL AND e2.status='ACTIVE' AND e2.valid_from<=? AND ?<e2.valid_until AND ${sE2}) uses
      FROM entitlements e WHERE status='ACTIVE' AND valid_from<=? AND ?<valid_until AND ${sE}`, nowMs, nowMs, ...aE, nowMs, nowMs, ...aE);
  const uses = (from: number, to: number) => [`SELECT COUNT(*) n,COUNT(DISTINCT user_id) users,coalesce(sum(json_extract(snapshot_json,'$.refValueCents')),0) savings,
      coalesce(sum(json_extract(snapshot_json,'$.refValueCents') IS NOT NULL),0) withRef FROM redemptions r WHERE reversed_at IS NULL AND created_at>=? AND created_at<? AND ${sR}`, from, to, ...aR] as const;
  add('uses', ...uses(a, b));
  add('usesPrev', ...uses(c, a));
  add('reversed', `SELECT COUNT(*) n FROM redemptions r WHERE reversed_at>=? AND reversed_at<? AND ${sR}`, a, b, ...aR);
  add('validation', `SELECT r.created_at-ch.created_at ms FROM redemptions r JOIN redemption_challenges ch ON ch.id=r.challenge_id
      WHERE r.created_at>=? AND r.created_at<? AND ${sR} ORDER BY r.created_at DESC LIMIT 2000`, a, b, ...aR);
  add('heat', `SELECT CAST(strftime('%w',${loc('created_at')}) AS INTEGER) dow,CAST(strftime('%H',${loc('created_at')}) AS INTEGER) h,COUNT(*) n
      FROM redemptions r WHERE reversed_at IS NULL AND created_at>=? AND created_at<? AND ${sR} GROUP BY 1,2`, a, b, ...aR);
  // Séries de tendência: período atual e anterior (o anterior é alinhado pela posição no cliente).
  for (const [k, from, to] of [['', a, b], ['Prev', c, a]] as const) {
    add(`seriesSales${k}`, `SELECT ${bucketSql('confirmed_at')} k,COUNT(*) n,coalesce(sum(amount_cents),0) revenue FROM purchases p WHERE confirmed_at>=? AND confirmed_at<? AND ${sP} GROUP BY 1`, from, to, ...aP);
    add(`seriesUses${k}`, `SELECT ${bucketSql('created_at')} k,COUNT(*) n FROM redemptions r WHERE reversed_at IS NULL AND created_at>=? AND created_at<? AND ${sR} GROUP BY 1`, from, to, ...aR);
    add(`seriesSubs${k}`, `SELECT ${bucketSql('created_at')} k,COUNT(*) n FROM entitlements e WHERE created_at>=? AND created_at<? AND ${sE} GROUP BY 1`, from, to, ...aE);
  }
  add('partners', `WITH u AS (
      SELECT l.partner_id pid,sum(r.created_at>=?) cur,sum(r.created_at<?) prev,COUNT(DISTINCT CASE WHEN r.created_at>=? THEN r.user_id END) users,max(r.created_at) last_at
      FROM redemptions r JOIN locations l ON l.id=r.location_id WHERE r.reversed_at IS NULL AND r.created_at>=? AND r.created_at<? AND ${sR} GROUP BY l.partner_id)
    SELECT pt.id,pt.name,cg.name category,coalesce(u.cur,0) uses,coalesce(u.prev,0) prev,coalesce(u.users,0) users,u.last_at,
      (SELECT COUNT(*) FROM offers o WHERE o.partner_id=pt.id AND o.status='PUBLISHED' AND ${sO}) offers,
      (SELECT COUNT(DISTINCT ur.user_id) FROM user_roles ur JOIN locations l2 ON l2.id=ur.location_id WHERE l2.partner_id=pt.id AND ur.role='OPERATOR' AND ur.revoked_at IS NULL) operators
    FROM partners pt JOIN categories cg ON cg.id=pt.category_id LEFT JOIN u ON u.pid=pt.id
    WHERE pt.active=1 AND ${sPt} ORDER BY uses DESC,pt.name LIMIT 500`, a, a, a, c, b, ...aR, ...aO, ...aPt);
  add('offers', `WITH u AS (SELECT offer_id,sum(created_at>=?) cur,sum(created_at<?) prev FROM redemptions r WHERE reversed_at IS NULL AND created_at>=? AND created_at<? AND ${sR} GROUP BY offer_id)
    SELECT o.id,v.title,v.type,pt.name partner,o.status,coalesce(u.cur,0) uses,coalesce(u.prev,0) prev
    FROM offers o JOIN partners pt ON pt.id=o.partner_id LEFT JOIN offer_versions v ON v.id=o.current_version_id LEFT JOIN u ON u.offer_id=o.id
    WHERE (o.status='PUBLISHED' OR u.cur>0) AND ${sO} ORDER BY uses DESC,v.title LIMIT 1000`, a, a, c, b, ...aR, ...aO);
  add('categories', `SELECT cg.name category,COUNT(*) n FROM redemptions r JOIN locations l ON l.id=r.location_id JOIN partners pt ON pt.id=l.partner_id JOIN categories cg ON cg.id=pt.category_id
      WHERE r.reversed_at IS NULL AND r.created_at>=? AND r.created_at<? AND ${sR} GROUP BY cg.id ORDER BY n DESC`, a, b, ...aR);
  add('editions', `SELECT ed.id,ed.name,ed.status,ed.price_cents,c.name city,ed.valid_from,ed.valid_until,
      (SELECT COUNT(*) FROM purchases p WHERE p.edition_id=ed.id AND p.confirmed_at IS NOT NULL) sold,
      (SELECT COUNT(*) FROM purchases p WHERE p.edition_id=ed.id AND p.status='REFUNDED') refunded,
      (SELECT coalesce(sum(amount_cents),0) FROM purchases p WHERE p.edition_id=ed.id AND p.confirmed_at IS NOT NULL) revenue,
      (SELECT COUNT(*) FROM entitlements e WHERE e.edition_id=ed.id AND e.status='ACTIVE') subs,
      (SELECT COUNT(*) FROM redemptions r WHERE r.edition_id=ed.id AND r.reversed_at IS NULL) uses
    FROM editions ed JOIN cities c ON c.id=ed.city_id WHERE ${sEd} ORDER BY ed.valid_from DESC LIMIT 100`, ...aEd);
  add('promos', `SELECT pc.code,COUNT(*) n,coalesce(sum(p.discount_cents),0) discount FROM purchases p JOIN promo_codes pc ON pc.id=p.promo_code_id
      WHERE p.confirmed_at>=? AND p.confirmed_at<? AND ${sP} GROUP BY pc.id ORDER BY n DESC LIMIT 50`, a, b, ...aP);
  add('gifts', `SELECT coalesce(sum(g.created_at>=? AND g.created_at<? AND g.status<>'PENDING'),0) issued,coalesce(sum(g.redeemed_at>=? AND g.redeemed_at<?),0) redeemed,
      coalesce(sum(g.status='ISSUED'),0) waiting FROM gift_codes g WHERE ${sG}`, a, b, a, b, ...aG);
  add('visits', "SELECT coalesce(sum(CASE WHEN day>=?2 THEN n END),0) cur,coalesce(sum(CASE WHEN day<?2 THEN n END),0) prev FROM page_visits WHERE page='venda' AND day>=?1 AND day<=?3", prevFrom, q.from, q.to);
  for (const [k, from, to] of [['', q.from, q.to], ['Prev', prevFrom, prevTo]] as const)
    add(`seriesVisits${k}`, `SELECT ${q.group === 'month' ? "substr(day,1,7)||'-01'" : q.group === 'week' ? "date(day,'-6 days','weekday 1')" : 'day'} k,sum(n) n FROM page_visits WHERE page='venda' AND day>=? AND day<=? GROUP BY 1`, from, to);
  add('signups', 'SELECT coalesce(sum(created_at>=?2),0) cur,coalesce(sum(created_at<?2),0) prev FROM users WHERE created_at>=?1 AND created_at<?3', c, a, b);
  add('health', `SELECT
      (SELECT COUNT(*) FROM asaas_events WHERE state IN ('PENDING','RETRY')) events_pending,
      (SELECT COUNT(*) FROM asaas_events WHERE state='REVIEW') events_review,
      (SELECT min(received_at) FROM asaas_events WHERE state IN ('PENDING','RETRY','REVIEW')) events_oldest,
      (SELECT COUNT(*) FROM purchases WHERE status='REVIEW') purchases_review,
      (SELECT COUNT(*) FROM purchases WHERE status IN ('CREATED','PENDING') AND created_at<?1) purchases_stuck,
      (SELECT COUNT(*) FROM outbox WHERE kind<>'PUSH' AND status='FAILED') emails_failed,
      (SELECT COUNT(*) FROM outbox WHERE kind<>'PUSH' AND status='PENDING' AND next_attempt_at<?2) emails_late,
      (SELECT COUNT(*) FROM locations WHERE active=1 AND (lat IS NULL OR geo_checked_at IS NULL)) geo_pending`, nowMs - DAY_MS, nowMs - 3600000);

  const res = await db.batch(stmts);
  const r: Record<string, R[]> = {};
  names.forEach((k, i) => { r[k] = (res[i]?.results ?? []) as R[]; });
  const one = (k: string) => r[k]![0] ?? {};

  const keys = bucketsBetween(q.from, q.to, q.group), prevKeys = bucketsBetween(prevFrom, prevTo, q.group);
  const fill = (rows: R[], ks: string[], field: string) => { const m = new Map(rows.map(x => [String(x.k), n(x[field])])); return ks.map(k => m.get(k) ?? 0); };
  const statusCount = (rows: R[]) => Object.fromEntries(rows.map(x => [String(x.status), n(x.n)])) as Record<string, number>;
  const funnelOf = (rows: R[]) => {
    const s = statusCount(rows), total = Object.values(s).reduce((x, y) => x + y, 0);
    const paid = (s.CONFIRMED ?? 0) + (s.REFUNDED ?? 0);
    return { started: total, paid, waiting: (s.CREATED ?? 0) + (s.PENDING ?? 0), abandoned: (s.EXPIRED ?? 0) + (s.CANCELLED ?? 0), failed: s.FAILED ?? 0, review: s.REVIEW ?? 0, byStatus: s };
  };
  const subsOf = (rows: R[]) => { const s = Object.fromEntries(rows.map(x => [String(x.source), n(x.n)])) as Record<string, number>; return { total: Object.values(s).reduce((x, y) => x + y, 0), purchase: s.PURCHASE ?? 0, gift: s.GIFT ?? 0, courtesy: s.COURTESY ?? 0 }; };
  const salesOf = (x: R) => ({ n: n(x.n), revenue: n(x.revenue), gross: n(x.gross), discount: n(x.discount), gifts: n(x.gifts), promo: n(x.promo) });
  const usesOf = (x: R) => ({ n: n(x.n), users: n(x.users), savings: n(x.savings), withRef: n(x.withRef) });
  const partners = r.partners!.map(x => ({ id: String(x.id), name: String(x.name), category: String(x.category), uses: n(x.uses), prev: n(x.prev), users: n(x.users), lastAt: x.last_at == null ? null : n(x.last_at), offers: n(x.offers), operators: n(x.operators) }));
  const totalUses = partners.reduce((s, p) => s + p.uses, 0);
  const top3 = partners.slice(0, 3).reduce((s, p) => s + p.uses, 0);
  const act = one('active');
  const heat = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  for (const x of r.heat!) heat[(n(x.dow) + 6) % 7]![n(x.h)] = n(x.n); // 0 = segunda

  return {
    scope: { city: cityId === '__none__' ? null : cityId, edition: q.edition ?? null, timezone: tz, from: q.from, to: q.to, prevFrom, prevTo, group: q.group, generatedAt: nowMs },
    sales: salesOf(one('sales')), salesPrev: salesOf(one('salesPrev')),
    refunds: { n: n(one('refunds').n), total: n(one('refunds').total) }, refundsPrev: { n: n(one('refundsPrev').n), total: n(one('refundsPrev').total) },
    funnel: funnelOf(r.funnel!), funnelPrev: funnelOf(r.funnelPrev!),
    visits: { cur: n(one('visits').cur), prev: n(one('visits').prev) },
    signups: { cur: n(one('signups').cur), prev: n(one('signups').prev) },
    payMix: r.payMix!.map(x => ({ method: String(x.bt), installments: n(x.parc) === 1, n: n(x.n), total: n(x.total) })),
    subscribers: { active: n(act.n), activated: n(act.activated), usesByActive: n(act.uses), newSubs: subsOf(r.newSubs!), newSubsPrev: subsOf(r.newSubsPrev!) },
    uses: usesOf(one('uses')), usesPrev: usesOf(one('usesPrev')), reversed: n(one('reversed').n),
    validationMedianMs: median(r.validation!.map(x => n(x.ms)).filter(x => x >= 0)),
    heat,
    series: {
      keys, prevKeys,
      sales: fill(r.seriesSales!, keys, 'n'), revenue: fill(r.seriesSales!, keys, 'revenue'), uses: fill(r.seriesUses!, keys, 'n'), subs: fill(r.seriesSubs!, keys, 'n'), visits: fill(r.seriesVisits!, keys, 'n'),
      salesPrev: fill(r.seriesSalesPrev!, prevKeys, 'n'), revenuePrev: fill(r.seriesSalesPrev!, prevKeys, 'revenue'), usesPrev: fill(r.seriesUsesPrev!, prevKeys, 'n'), subsPrev: fill(r.seriesSubsPrev!, prevKeys, 'n'), visitsPrev: fill(r.seriesVisitsPrev!, prevKeys, 'n'),
    },
    partners,
    partnerSummary: { total: partners.length, withUse: partners.filter(p => p.uses > 0).length, withOperator: partners.filter(p => p.operators > 0).length, top3Share: totalUses ? top3 / totalUses : 0 },
    offers: r.offers!.map(x => ({ id: String(x.id), title: String(x.title ?? '—'), type: String(x.type ?? ''), partner: String(x.partner), status: String(x.status), uses: n(x.uses), prev: n(x.prev) })),
    categories: r.categories!.map(x => ({ category: String(x.category), n: n(x.n) })),
    editions: r.editions!.map(x => ({
      id: String(x.id), name: String(x.name), city: String(x.city), status: String(x.status), priceCents: n(x.price_cents), validFrom: n(x.valid_from), validUntil: n(x.valid_until),
      sold: n(x.sold), refunded: n(x.refunded), revenue: n(x.revenue), subs: n(x.subs), uses: n(x.uses)
    })),
    promos: r.promos!.map(x => ({ code: String(x.code), n: n(x.n), discount: n(x.discount) })),
    gifts: { issued: n(one('gifts').issued), redeemed: n(one('gifts').redeemed), waiting: n(one('gifts').waiting) },
    health: Object.fromEntries(Object.entries(one('health')).map(([k, v]) => [k, v == null ? null : n(v)])),
  };
}
