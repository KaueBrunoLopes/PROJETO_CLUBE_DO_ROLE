import { z } from 'zod';
import type { Env } from '../lib/env';
import { appOrigin } from '../lib/env';
import { body, clientIp, fail, json } from '../lib/http';
import type { Auth } from '../lib/auth';
import { auditStmt } from '../lib/audit';
import { requireTurnstile } from '../lib/turnstile';
import { rateLimit } from '../lib/ratelimit';
import { enqueueEmailStmt, layout } from '../lib/email';
import { editionOnSale, type Edition } from '../lib/billing';
import { newId, normalizeEmail, now, sha256 } from '../lib/util';

/** Página de vendas (DEC-049..054): lista "Avise-me" e parâmetros editáveis no painel. */

/** DEC-052 (A7): visitante deixa o e-mail para ser avisado quando a venda abrir. Consentimento explícito. */
export async function joinWaitlist(env: Env, request: Request) {
  const i = await body(request, z.object({
    city: z.string().max(64), email: z.string().trim().email().max(254), consent: z.literal(true), turnstileToken: z.string().max(4096).optional(),
  }));
  const ip = clientIp(request);
  // Limite por IP guardado só como hash, na janela do rate limit (não fica associado ao e-mail).
  await rateLimit(env.DB, `waitlist:${await sha256(ip)}`, 5, 3600000);
  await requireTurnstile(env, i.turnstileToken, ip);
  const city = await env.DB.prepare('SELECT id FROM cities WHERE slug=? AND active=1').bind(i.city).first<{ id: string }>();
  if (!city) fail(404, 'CITY_NOT_FOUND');
  const t = now();
  // Repetir o mesmo e-mail não duplica nem revela se ele já estava na lista.
  await env.DB.prepare('INSERT INTO sale_waitlist(id,city_id,email,consent_at,created_at) VALUES(?,?,?,?,?) ON CONFLICT(city_id,email) DO NOTHING')
    .bind(newId('wl'), city!.id, normalizeEmail(i.email), t, t).run();
  return json({ ok: true });
}

type Ctx = { env: Env; request: Request; auth: Auth; url: URL };

async function setting(env: Env, key: string, fallback: string) {
  return (await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(key).first<{ value: string }>())?.value ?? fallback;
}

export async function getSaleSettings({ env }: Ctx) {
  const lists = await env.DB.prepare('SELECT c.id city_id,c.name city,COUNT(w.id) n,MIN(w.created_at) first_at FROM cities c LEFT JOIN sale_waitlist w ON w.city_id=c.id GROUP BY c.id ORDER BY c.name')
    .all<{ city_id: string; city: string; n: number; first_at: number | null }>();
  return json({
    settings: { instagram: await setting(env, 'club_instagram', ''), showTotal: (await setting(env, 'sale_show_total', '1')) === '1', priceHook: await setting(env, 'sale_price_hook', '') },
    waitlist: lists.results,
  });
}

/** Perfil do Instagram: letras, números, ponto e sublinhado (regra do próprio Instagram), até 30. */
const INSTAGRAM = /^[A-Za-z0-9._]{1,30}$/;
export async function setSaleSettings({ env, request, auth }: Ctx) {
  const i = await body(request, z.object({
    instagram: z.string().trim().max(60).transform(v => v.replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/^@/, '').replace(/\/.*$/, '')).refine(v => v === '' || INSTAGRAM.test(v), 'Perfil inválido'),
    showTotal: z.boolean(),
    priceHook: z.string().trim().max(60).optional().default(''),
  }));
  const up = (k: string, v: string) => env.DB.prepare('INSERT INTO settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at').bind(k, v, now());
  await env.DB.batch([up('club_instagram', i.instagram), up('sale_show_total', i.showTotal ? '1' : '0'), up('sale_price_hook', i.priceHook), auditStmt(env.DB, auth.user.id, 'SALE_SETTINGS', 'settings', 'sale', i)]);
  return json({ ok: true, settings: i });
}

/** Exporta a lista da cidade em CSV (só e-mail e data). */
export async function exportWaitlist({ env, url, auth }: Ctx) {
  const cityId = url.searchParams.get('city') ?? '';
  const rows = await env.DB.prepare('SELECT email,created_at FROM sale_waitlist WHERE city_id=? ORDER BY created_at').bind(cityId).all<{ email: string; created_at: number }>();
  await env.DB.batch([auditStmt(env.DB, auth.user.id, 'WAITLIST_EXPORTED', 'city', cityId, { n: rows.results.length })]);
  const csv = ['email,inscrito_em', ...rows.results.map(r => `${r.email.replace(/[",\r\n]/g, '')},${new Date(r.created_at).toISOString()}`)].join('\r\n');
  return new Response(`\uFEFF${csv}\r\n`, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="avise-me.csv"' } });
}

/**
 * Avisa a lista de que a venda abriu e APAGA os e-mails avisados (uso único, DEC-052).
 * Só funciona com edição à venda na cidade. Envio pela fila de e-mail (cota gratuita), em lotes.
 */
export async function notifyWaitlist({ env, request, auth }: Ctx) {
  const i = await body(request, z.object({ cityId: z.string().max(64) }));
  const city = await env.DB.prepare('SELECT id,name FROM cities WHERE id=?').bind(i.cityId).first<{ id: string; name: string }>();
  if (!city) fail(404, 'CITY_NOT_FOUND');
  const eds = await env.DB.prepare("SELECT * FROM editions WHERE city_id=? AND status='PUBLISHED'").bind(city!.id).all<Edition>();
  if (!eds.results.some(e => editionOnSale(e))) fail(409, 'EDITION_NOT_ON_SALE');
  const origin = appOrigin(env, request);
  const subject = `As vendas do Clube do Rolê ${city!.name} abriram`;
  const msg = layout(subject, [
    'Olá! Você pediu para ser avisado quando as vendas do Clube do Rolê abrissem. Chegou a hora.',
    `Garanta seu acesso em ${origin}/`,
    'Este foi o único aviso: seu e-mail foi apagado da lista depois deste envio.',
  ]);
  let total = 0;
  for (;;) {
    const rows = await env.DB.prepare('SELECT id,email FROM sale_waitlist WHERE city_id=? LIMIT 40').bind(city!.id).all<{ id: string; email: string }>();
    if (!rows.results.length) break;
    await env.DB.batch(rows.results.flatMap(r => [
      enqueueEmailStmt(env.DB, 'WAITLIST_OPEN', `waitlist:${city!.id}:${r.email}:${new Date().toISOString().slice(0, 10)}`, { to: r.email, subject, ...msg }),
      env.DB.prepare('DELETE FROM sale_waitlist WHERE id=?').bind(r.id),
    ]));
    total += rows.results.length;
  }
  await env.DB.batch([auditStmt(env.DB, auth.user.id, 'WAITLIST_NOTIFIED', 'city', city!.id, { n: total })]);
  return json({ ok: true, queued: total });
}
