import type { Env } from './env';
import { enqueueEmailStmt } from './email';
import { enqueueUserPushStmt } from './push';
import { auditStmt } from './audit';
import { newId, now } from './util';
import { epochToLocalDate, isValidToday, localParts } from '../../shared/schedule';

/**
 * Clientes e engajamento (pedido do Kaue, 11/12/2026).
 * Só trata pessoas que se identificaram (conta criada). Visitante anônimo da venda é só contagem (DEC-040).
 * Canais sem custo por envio: notificação (Web Push, DEC-045) e e-mail na cota gratuita do provedor.
 */
export const DAY = 86400000;
export type Channel = 'PUSH' | 'EMAIL' | 'BOTH';
export const SEGMENTS = ['ativos', 'nunca_usaram', 'inativos', 'vencendo', 'favoritos_hoje', 'checkout', 'sem_compra', 'ids'] as const;
export type Segment = (typeof SEGMENTS)[number];

export type Person = {
  userId: string; email: string; name: string | null; optOut: boolean; devices: number;
  cityId: string | null; city: string | null; timezone: string | null;
  // Assinante
  entId?: string; editionId?: string; validFrom?: number; validUntil?: number; since?: number; source?: string;
  uses: number; lastUse: number | null; saved: number; available: number; favs: number; favToday: number;
  // Pagamento não finalizado / cadastro sem compra
  purchaseId?: string; purchaseStatus?: string; amount?: number; startedAt?: number; attempts?: number; kind?: string; createdAt?: number;
};

type Ent = { ent: string; user_id: string; edition_id: string; city_id: string; valid_from: number; valid_until: number; created_at: number; source: string; email: string; name: string | null; email_opt_out_at: number | null; city: string; timezone: string };

async function devicesByUser(env: Env) {
  const r = await env.DB.prepare('SELECT user_id,COUNT(*) n FROM push_subscriptions GROUP BY user_id').all<{ user_id: string; n: number }>();
  return new Map(r.results.map(x => [x.user_id, x.n]));
}

/** Assinantes com acesso ativo (inclusive os que começam no futuro), com uso, economia e cupons restantes. */
export async function loadSubscribers(env: Env, cityId: string | null, t = now(), editionId: string | null = null): Promise<Person[]> {
  const ents = await env.DB.prepare(
    `SELECT e.id ent,e.user_id,e.edition_id,e.city_id,e.valid_from,e.valid_until,e.created_at,e.source,u.email,u.name,u.email_opt_out_at,c.name city,c.timezone
     FROM entitlements e JOIN users u ON u.id=e.user_id JOIN cities c ON c.id=e.city_id
     WHERE e.status='ACTIVE' AND e.valid_until>? AND u.blocked_at IS NULL ${cityId ? 'AND e.city_id=?' : ''} ${editionId ? 'AND e.edition_id=?' : ''} ORDER BY e.created_at DESC LIMIT 5000`)
    .bind(t, ...(cityId ? [cityId] : []), ...(editionId ? [editionId] : [])).all<Ent>();
  if (!ents.results.length) return [];
  const uses = await env.DB.prepare(
    `SELECT r.entitlement_id ent,r.offer_id,COUNT(*) n,MAX(r.created_at) last,SUM(COALESCE(json_extract(r.snapshot_json,'$.refValueCents'),0)) saved
     FROM redemptions r JOIN entitlements e ON e.id=r.entitlement_id
     WHERE r.reversed_at IS NULL AND e.status='ACTIVE' AND e.valid_until>? GROUP BY r.entitlement_id,r.offer_id`)
    .bind(t).all<{ ent: string; offer_id: string; n: number; last: number; saved: number }>();
  const offers = await env.DB.prepare(
    `SELECT o.id,o.city_id,v.usage_limit,v.days_mask,v.start_min,v.end_min FROM offers o JOIN offer_versions v ON v.id=o.current_version_id WHERE o.status='PUBLISHED'`)
    .all<{ id: string; city_id: string; usage_limit: number; days_mask: number; start_min: number | null; end_min: number | null }>();
  const favs = await env.DB.prepare('SELECT user_id,offer_id FROM favorites').all<{ user_id: string; offer_id: string }>();
  const devices = await devicesByUser(env);

  const usesByEnt = new Map<string, Map<string, number>>();
  const agg = new Map<string, { n: number; last: number; saved: number }>();
  for (const u of uses.results) {
    const m = usesByEnt.get(u.ent) ?? new Map<string, number>(); m.set(u.offer_id, u.n); usesByEnt.set(u.ent, m);
    const a = agg.get(u.ent) ?? { n: 0, last: 0, saved: 0 };
    agg.set(u.ent, { n: a.n + u.n, last: Math.max(a.last, u.last), saved: a.saved + (u.saved ?? 0) });
  }
  const offersByCity = new Map<string, typeof offers.results>();
  for (const o of offers.results) offersByCity.set(o.city_id, [...(offersByCity.get(o.city_id) ?? []), o]);
  const favByUser = new Map<string, Set<string>>();
  for (const f of favs.results) favByUser.set(f.user_id, (favByUser.get(f.user_id) ?? new Set()).add(f.offer_id));
  const todayCache = new Map<string, boolean>();

  return ents.results.map(e => {
    const used = usesByEnt.get(e.ent) ?? new Map<string, number>();
    const cityOffers = offersByCity.get(e.city_id) ?? [];
    const open = cityOffers.filter(o => (used.get(o.id) ?? 0) < o.usage_limit);
    const fav = favByUser.get(e.user_id) ?? new Set<string>();
    const favToday = e.valid_from <= t ? open.filter(o => fav.has(o.id)).filter(o => {
      if (!todayCache.has(o.id)) todayCache.set(o.id, isValidToday(o, t, e.timezone));
      return todayCache.get(o.id);
    }).length : 0;
    const a = agg.get(e.ent);
    return {
      userId: e.user_id, email: e.email, name: e.name, optOut: !!e.email_opt_out_at, devices: devices.get(e.user_id) ?? 0,
      cityId: e.city_id, city: e.city, timezone: e.timezone, entId: e.ent, editionId: e.edition_id, validFrom: e.valid_from, validUntil: e.valid_until,
      since: Math.max(e.valid_from, e.created_at), source: e.source,
      uses: a?.n ?? 0, lastUse: a?.last ?? null, saved: a?.saved ?? 0, available: open.length, favs: cityOffers.filter(o => fav.has(o.id)).length, favToday,
    };
  });
}

/**
 * Pagamentos iniciados e não concluídos de quem estava logado (a compra exige conta). Um por pessoa e edição (o mais recente).
 * Fica de fora: quem acabou comprando (direito na edição, ou presente pago), e tentativas com menos de 30 minutos.
 */
export async function loadCheckouts(env: Env, cityId: string | null, days: number, t = now(), editionId: string | null = null): Promise<Person[]> {
  const rows = await env.DB.prepare(
    `SELECT p.id,p.user_id,p.edition_id,p.kind,p.status,p.amount_cents,p.created_at,u.email,u.name,u.email_opt_out_at,ed.city_id,c.name city,c.timezone,
      (SELECT COUNT(*) FROM purchases p2 WHERE p2.user_id=p.user_id AND p2.edition_id=p.edition_id AND p2.kind=p.kind) attempts
     FROM purchases p JOIN users u ON u.id=p.user_id JOIN editions ed ON ed.id=p.edition_id JOIN cities c ON c.id=ed.city_id
     WHERE p.status IN ('CREATED','PENDING','EXPIRED','FAILED') AND p.created_at>=? AND p.created_at<=? AND u.blocked_at IS NULL ${cityId ? 'AND ed.city_id=?' : ''} ${editionId ? 'AND p.edition_id=?' : ''}
      AND p.created_at=(SELECT MAX(p3.created_at) FROM purchases p3 WHERE p3.user_id=p.user_id AND p3.edition_id=p.edition_id AND p3.kind=p.kind)
      AND NOT (p.kind='SELF' AND EXISTS(SELECT 1 FROM entitlements e WHERE e.user_id=p.user_id AND e.edition_id=p.edition_id))
      AND NOT EXISTS(SELECT 1 FROM purchases p4 WHERE p4.user_id=p.user_id AND p4.edition_id=p.edition_id AND p4.kind=p.kind AND p4.status IN ('CONFIRMED','REVIEW','REFUNDED','CANCELLED'))
     ORDER BY p.created_at DESC LIMIT 2000`)
    .bind(t - Math.max(1, days) * DAY, t - 30 * 60000, ...(cityId ? [cityId] : []), ...(editionId ? [editionId] : []))
    .all<{ id: string; user_id: string; edition_id: string; kind: string; status: string; amount_cents: number; created_at: number; email: string; name: string | null; email_opt_out_at: number | null; city_id: string; city: string; timezone: string; attempts: number }>();
  const devices = await devicesByUser(env);
  return rows.results.map(r => ({
    userId: r.user_id, email: r.email, name: r.name, optOut: !!r.email_opt_out_at, devices: devices.get(r.user_id) ?? 0,
    cityId: r.city_id, city: r.city, timezone: r.timezone, editionId: r.edition_id,
    purchaseId: r.id, purchaseStatus: r.status, amount: r.amount_cents, startedAt: r.created_at, attempts: r.attempts, kind: r.kind,
    uses: 0, lastUse: null, saved: 0, available: 0, favs: 0, favToday: 0,
  }));
}

/** Criaram conta (entraram com e-mail/Google) e nunca começaram uma compra nem receberam acesso. Atendentes e admins ficam de fora. */
export async function loadNoPurchase(env: Env, days: number, t = now()): Promise<Person[]> {
  const rows = await env.DB.prepare(
    `SELECT u.id,u.email,u.name,u.email_opt_out_at,u.created_at FROM users u
     WHERE u.blocked_at IS NULL ${days > 0 ? 'AND u.created_at>=?' : ''}
      AND NOT EXISTS(SELECT 1 FROM purchases p WHERE p.user_id=u.id) AND NOT EXISTS(SELECT 1 FROM entitlements e WHERE e.user_id=u.id)
      AND NOT EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=u.id AND r.revoked_at IS NULL)
     ORDER BY u.created_at DESC LIMIT 2000`)
    .bind(...(days > 0 ? [t - days * DAY] : [])).all<{ id: string; email: string; name: string | null; email_opt_out_at: number | null; created_at: number }>();
  const devices = await devicesByUser(env);
  return rows.results.map(r => ({
    userId: r.id, email: r.email, name: r.name, optOut: !!r.email_opt_out_at, devices: devices.get(r.id) ?? 0, cityId: null, city: null, timezone: null,
    createdAt: r.created_at, uses: 0, lastUse: null, saved: 0, available: 0, favs: 0, favToday: 0,
  }));
}

/** Filtro dos assinantes. `days`: nunca usaram = acesso começou há pelo menos X dias; inativos = sem uso há X dias; vencendo = acaba em até X dias. */
export function filterSubscribers(list: Person[], segment: Segment, days: number, t = now()): Person[] {
  switch (segment) {
    case 'nunca_usaram': return list.filter(p => p.uses === 0 && (p.validFrom ?? 0) <= t && t - (p.since ?? 0) >= days * DAY);
    case 'inativos': return list.filter(p => p.uses > 0 && (p.lastUse ?? 0) <= t - days * DAY);
    case 'vencendo': return list.filter(p => (p.validFrom ?? 0) <= t && (p.validUntil ?? 0) - t <= days * DAY && p.available > 0);
    case 'favoritos_hoje': return list.filter(p => p.favToday > 0);
    default: return list;
  }
}

export async function loadSegment(env: Env, q: { segment: Segment; days: number; cityId: string | null; editionId?: string | null; ids?: string[] }, t = now()): Promise<Person[]> {
  const ed = q.editionId ?? null;
  if (q.segment === 'checkout') return loadCheckouts(env, q.cityId, q.days || 30, t, ed);
  // Conta sem compra não tem cidade nem campanha: a lista é a mesma com qualquer filtro.
  if (q.segment === 'sem_compra') return loadNoPurchase(env, q.days, t);
  const subs = await loadSubscribers(env, q.cityId, t, ed);
  if (q.segment === 'ids') {
    // Seleção manual na lista: pode misturar assinantes, pagamentos não finalizados e cadastros sem compra.
    const want = new Set(q.ids ?? []);
    const found = new Map<string, Person>();
    for (const p of subs) if (want.has(p.userId) && !found.has(p.userId)) found.set(p.userId, p);
    if (found.size < want.size) for (const p of [...await loadCheckouts(env, q.cityId, 90, t, ed), ...await loadNoPurchase(env, 0, t)]) if (want.has(p.userId) && !found.has(p.userId)) found.set(p.userId, p);
    return [...found.values()];
  }
  return filterSubscribers(subs, q.segment, q.days, t);
}

// ---------- Mensagens ----------
export const brlText = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export function linkFor(origin: string, p: Person) {
  return p.purchaseId && p.editionId ? `${origin}/#/comprar/${p.editionId}${p.kind === 'GIFT' ? '/presente' : ''}` : p.entId ? `${origin}/#/conta` : `${origin}/`;
}
/** Troca as variáveis do modelo. Sem nome cadastrado, "{nome}" some junto com a vírgula que o acompanha. */
export function renderText(tpl: string, p: Person, origin: string, t = now()): string {
  const first = (p.name ?? '').trim().split(/\s+/)[0] ?? '';
  const days = p.validUntil ? Math.max(0, Math.ceil((p.validUntil - t) / DAY)) : 0;
  let s = tpl;
  const cap = !first && /^\s*\{nome\}/i.test(tpl);
  if (!first) s = s.replace(/^\s*\{nome\}\s*,\s*/i, '').replace(/,\s*\{nome\}/gi, '').replace(/\{nome\}\s*,?\s*/gi, '');
  s = s.replace(/\{nome\}/gi, first).replace(/\{cidade\}/gi, p.city ?? '').replace(/\{cupons\}/gi, String(p.available))
    .replace(/\{economia\}/gi, brlText(p.saved)).replace(/\{dias\}/gi, String(days)).replace(/\{favoritos_hoje\}/gi, String(p.favToday))
    .replace(/\{link\}/gi, linkFor(origin, p));
  s = s.replace(/[ \t]{2,}/g, ' ').replace(/\s+([,.!?])/g, '$1').trim();
  return cap ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export function campaignEmail(title: string, body: string, link: string, unsubscribe: string, cta: string) {
  const text = [title, '', body, '', `${cta}: ${link}`, '', 'Clube do Rolê', `Não quer mais receber novidades e lembretes por e-mail? ${unsubscribe}`].join('\n');
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#140d0a"><h2 style="color:#e5481c">${esc(title)}</h2>`
    + body.split(/\n+/).map(p => `<p>${esc(p)}</p>`).join('')
    + `<p><a href="${esc(link)}" style="display:inline-block;background:#e5481c;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:bold">${esc(cta)}</a></p>`
    + `<p style="color:#6a5d55;font-size:12px">Clube do Rolê · <a href="${esc(unsubscribe)}" style="color:#6a5d55">Não quero mais receber novidades por e-mail</a></p></div>`;
  return { text, html };
}

// Token de descadastro: HMAC do id da conta, sem expirar (o link precisa funcionar em e-mails antigos).
async function hmacKey(env: Env) {
  let secret = env.DATA_ENC_KEY;
  if (!secret || secret.length < 32) {
    if (env.APP_ENV !== 'local') throw new Error('DATA_ENC_KEY_MISSING');
    secret = 'local-only-development-key-not-for-real-data';
  }
  return crypto.subtle.importKey('raw', new TextEncoder().encode(`unsub:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}
export async function unsubscribeToken(env: Env, userId: string): Promise<string> {
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(env), new TextEncoder().encode(userId)));
  return btoa(String.fromCharCode(...sig.slice(0, 18))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export async function checkUnsubscribeToken(env: Env, userId: string, token: string): Promise<boolean> {
  const want = await unsubscribeToken(env, userId);
  if (want.length !== token.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ token.charCodeAt(i);
  return diff === 0;
}

/** Origem pública do site para links em mensagens enviadas pelo agendador (sem requisição): APP_ORIGIN ou a última vista no painel. */
export async function siteOrigin(env: Env): Promise<string> {
  if (env.APP_ORIGIN) return env.APP_ORIGIN.replace(/\/$/, '');
  const r = await env.DB.prepare("SELECT value FROM settings WHERE key='app_origin'").first<{ value: string }>();
  return r?.value ?? 'http://localhost:8788';
}
export function rememberOriginStmt(env: Env, origin: string) {
  return env.DB.prepare("INSERT INTO settings(key,value,updated_at) VALUES('app_origin',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").bind(origin, now());
}

export type SendInput = {
  source: 'MANUAL' | 'AUTO'; automation?: string | null; segment: string; cityId: string | null; channel: Channel;
  title: string; body: string; people: Person[]; createdBy: string | null; origin: string; extraStmts?: D1PreparedStatement[];
};
export type SendResult = { campaignId: string; recipients: number; push: number; email: number; skippedOptOut: number; unreachable: number };

/** Monta e enfileira a mensagem personalizada de cada pessoa. A entrega sai pela fila (push a cada 5 min; e-mail dentro do limite diário). */
export async function sendCampaign(env: Env, i: SendInput, t = now()): Promise<SendResult> {
  const id = newId('cmp');
  const wantPush = i.channel !== 'EMAIL', wantMail = i.channel !== 'PUSH';
  const stmts: D1PreparedStatement[] = [];
  let recipients = 0, push = 0, email = 0, skippedOptOut = 0, unreachable = 0;
  const seen = new Set<string>();
  for (const p of i.people) {
    if (seen.has(p.userId)) continue;
    seen.add(p.userId);
    const title = renderText(i.title, p, i.origin, t).slice(0, 80), body = renderText(i.body, p, i.origin, t).slice(0, 600);
    const link = linkFor(i.origin, p);
    let reached = false;
    if (wantPush && p.devices > 0) {
      stmts.push(enqueueUserPushStmt(env.DB, p.userId, `cmp:${id}`, { title: title.slice(0, 60), body: body.slice(0, 180), url: link.replace(i.origin, '') || '/', tag: 'clube' }, t));
      push += p.devices; reached = true;
    }
    if (wantMail) {
      if (p.optOut) skippedOptOut++;
      else {
        const unsub = `${i.origin}/api/email/sair?u=${encodeURIComponent(p.userId)}&s=${await unsubscribeToken(env, p.userId)}`;
        const m = campaignEmail(title, body, link, unsub, p.purchaseId ? 'Concluir minha compra' : p.entId ? 'Abrir o clube' : 'Conhecer o clube');
        stmts.push(enqueueEmailStmt(env.DB, 'CAMPAIGN_EMAIL', `cmp:${id}:${p.userId}`, {
          to: p.email, subject: title, ...m,
          headers: { 'List-Unsubscribe': `<${unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
        }));
        email++; reached = true;
      }
    }
    if (reached) { recipients++; stmts.push(env.DB.prepare('INSERT OR IGNORE INTO contact_log(user_id,campaign_id,at) VALUES(?,?,?)').bind(p.userId, id, t)); }
    else unreachable++;
  }
  const head = [
    env.DB.prepare('INSERT INTO campaigns(id,source,automation,segment,city_id,channel,title,body,recipients,push_queued,email_queued,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(id, i.source, i.automation ?? null, i.segment, i.cityId, i.channel, i.title, i.body, recipients, push, email, i.createdBy, t),
    ...(i.source === 'MANUAL' && i.createdBy ? [auditStmt(env.DB, i.createdBy, 'CAMPAIGN_SENT', 'campaign', id, { segment: i.segment, channel: i.channel, recipients, title: i.title })] : []),
  ];
  const all = [...head, ...stmts, ...(i.extraStmts ?? [])];
  for (let k = 0; k < all.length; k += 90) await env.DB.batch(all.slice(k, k + 90));
  return { campaignId: id, recipients, push, email, skippedOptOut, unreachable };
}

// ---------- Lembretes automáticos (ferramentas de motivação) ----------
export const AUTO_KEYS = ['primeiro', 'saudade', 'favoritos', 'fim', 'economia', 'checkout'] as const;
export type AutoKey = (typeof AUTO_KEYS)[number];
export type AutoItem = { on: boolean; param: number; channel: Channel; templateId: string };
export type AutoConfig = { hour: number; minDays: number; items: Record<AutoKey, AutoItem> };
export const AUTO_DEFAULT: AutoConfig = {
  hour: 18, minDays: 3,
  items: {
    primeiro: { on: false, param: 7, channel: 'BOTH', templateId: 'tpl_primeiro' },
    saudade: { on: false, param: 30, channel: 'BOTH', templateId: 'tpl_saudade' },
    favoritos: { on: false, param: 4, channel: 'PUSH', templateId: 'tpl_favoritos' },
    fim: { on: false, param: 30, channel: 'BOTH', templateId: 'tpl_fim' },
    economia: { on: false, param: 1, channel: 'PUSH', templateId: 'tpl_economia' },
    checkout: { on: false, param: 24, channel: 'EMAIL', templateId: 'tpl_checkout' },
  },
};
export async function loadAutoConfig(env: Env): Promise<AutoConfig> {
  const r = await env.DB.prepare("SELECT value FROM settings WHERE key='automations'").first<{ value: string }>();
  if (!r) return structuredClone(AUTO_DEFAULT);
  try {
    const v = JSON.parse(r.value) as Partial<AutoConfig>;
    return { hour: v.hour ?? AUTO_DEFAULT.hour, minDays: v.minDays ?? AUTO_DEFAULT.minDays, items: Object.fromEntries(AUTO_KEYS.map(k => [k, { ...AUTO_DEFAULT.items[k], ...(v.items?.[k] ?? {}) }])) as AutoConfig['items'] };
  } catch { return structuredClone(AUTO_DEFAULT); }
}

/** Quem cada regra alcança hoje, com a chave que impede repetir. Exportada para a prévia do painel e para os testes. */
export function autoTargets(key: AutoKey, param: number, subs: Person[], checkouts: Person[], t: number, tz: string): Array<{ p: Person; key: string }> {
  const local = epochToLocalDate(t, tz);
  switch (key) {
    case 'primeiro': return filterSubscribers(subs, 'nunca_usaram', param, t).map(p => ({ p, key: `primeiro:${p.entId}` }));
    case 'saudade': return filterSubscribers(subs, 'inativos', param, t).map(p => ({ p, key: `saudade:${p.entId}:${p.lastUse}` }));
    case 'fim': return filterSubscribers(subs, 'vencendo', param, t).map(p => ({ p, key: `fim:${p.entId}` }));
    case 'favoritos': return localParts(t, tz).day === param ? subs.filter(p => p.favToday > 0).map(p => ({ p, key: `fav:${p.userId}:${local}` })) : [];
    case 'economia': return Number(local.slice(8, 10)) === param ? subs.filter(p => p.saved > 0 && (p.validFrom ?? 0) <= t).map(p => ({ p, key: `eco:${p.userId}:${local.slice(0, 7)}` })) : [];
    case 'checkout': return checkouts.filter(p => (p.startedAt ?? t) <= t - param * 3600000 && (p.startedAt ?? 0) >= t - 7 * DAY).map(p => ({ p, key: `checkout:${p.purchaseId}` }));
  }
}

/**
 * Roda uma vez por dia por cidade, na hora local escolhida no painel (o agendador chama a cada 5 min).
 * Respeita o intervalo mínimo entre lembretes para a mesma pessoa e nunca repete a mesma chave.
 */
export async function runAutomations(env: Env, t = now(), force = false): Promise<number> {
  const cfg = await loadAutoConfig(env);
  const enabled = AUTO_KEYS.filter(k => cfg.items[k].on);
  if (!enabled.length) return 0;
  const cities = await env.DB.prepare('SELECT id,name,timezone FROM cities WHERE active=1').all<{ id: string; name: string; timezone: string }>();
  const origin = await siteOrigin(env);
  let total = 0;
  for (const c of cities.results) {
    const local = epochToLocalDate(t, c.timezone);
    if (!force && Math.floor(localParts(t, c.timezone).minutes / 60) !== cfg.hour) continue;
    const flag = `auto_run:${c.id}`.slice(0, 64);
    const ran = await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(flag).first<{ value: string }>();
    if (!force && ran?.value === local) continue;
    await env.DB.prepare('INSERT INTO settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at').bind(flag, local, t).run();
    const subs = await loadSubscribers(env, c.id, t);
    const checkouts = enabled.includes('checkout') ? await loadCheckouts(env, c.id, 8, t) : [];
    const recent = await env.DB.prepare('SELECT DISTINCT user_id FROM contact_log WHERE at>?').bind(t - cfg.minDays * DAY).all<{ user_id: string }>();
    const blocked = new Set(recent.results.map(r => r.user_id));
    for (const k of enabled) {
      const item = cfg.items[k];
      const tpl = await env.DB.prepare('SELECT title,body FROM message_templates WHERE id=?').bind(item.templateId).first<{ title: string; body: string }>();
      if (!tpl) continue;
      const cand = autoTargets(k, item.param, subs, checkouts, t, c.timezone).filter(x => !blocked.has(x.p.userId));
      if (!cand.length) continue;
      const keys = cand.map(x => x.key);
      const done = new Set<string>();
      for (let j = 0; j < keys.length; j += 90) {
        const part = keys.slice(j, j + 90);
        const r = await env.DB.prepare(`SELECT key FROM automation_sent WHERE key IN (${part.map(() => '?').join(',')})`).bind(...part).all<{ key: string }>();
        r.results.forEach(x => done.add(x.key));
      }
      const go = cand.filter(x => !done.has(x.key));
      if (!go.length) continue;
      const res = await sendCampaign(env, {
        source: 'AUTO', automation: k, segment: `auto:${k}`, cityId: c.id, channel: item.channel, title: tpl.title, body: tpl.body,
        people: go.map(x => x.p), createdBy: null, origin,
        extraStmts: go.map(x => env.DB.prepare('INSERT OR IGNORE INTO automation_sent(key,user_id,at) VALUES(?,?,?)').bind(x.key, x.p.userId, t)),
      }, t);
      go.forEach(x => blocked.add(x.p.userId));
      total += res.recipients;
    }
  }
  return total;
}
