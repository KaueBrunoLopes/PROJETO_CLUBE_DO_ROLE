import { z } from 'zod';
import type { Env } from '../lib/env';
import { body, clientIp, fail, json } from '../lib/http';
import type { Auth } from '../lib/auth';
import { auditStmt } from '../lib/audit';
import { requireTurnstile } from '../lib/turnstile';
import { rateLimit } from '../lib/ratelimit';
import { newId, normalizeEmail, now, sha256 } from '../lib/util';

/** "Quero ser parceiro" (rodapé da página de vendas): estabelecimento deixa contato para o clube retornar. */

const opt = (max: number) => z.string().trim().max(max).optional().transform(v => (v ? v : null));
const Lead = z.object({
  city: z.string().max(64),
  business: z.string().trim().min(2).max(120),
  contactName: z.string().trim().min(2).max(120),
  // Telefone/WhatsApp: guarda só dígitos (com DDD).
  phone: z.string().trim().max(30).transform(v => v.replace(/\D/g, '')).refine(v => v.length >= 10 && v.length <= 13, 'Telefone inválido'),
  email: z.string().trim().max(254).optional().transform(v => (v ? v : null)).refine(v => v === null || z.string().email().safeParse(v).success, 'E-mail inválido'),
  instagram: z.string().trim().max(60).optional()
    .transform(v => (v ?? '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/^@/, '').replace(/\/.*$/, ''))
    .refine(v => v === '' || /^[A-Za-z0-9._]{1,30}$/.test(v), 'Instagram inválido').transform(v => v || null),
  segment: opt(60),
  message: opt(500),
  consent: z.literal(true),
  turnstileToken: z.string().max(4096).optional(),
});

export async function createPartnerLead(env: Env, request: Request) {
  const i = await body(request, Lead);
  const ip = clientIp(request);
  await rateLimit(env.DB, `plead:${await sha256(ip)}`, 3, 3600000);
  await requireTurnstile(env, i.turnstileToken, ip);
  const city = await env.DB.prepare('SELECT id FROM cities WHERE slug=? AND active=1').bind(i.city).first<{ id: string }>();
  if (!city) fail(404, 'CITY_NOT_FOUND');
  const t = now();
  await env.DB.prepare('INSERT INTO partner_leads(id,city_id,business,contact_name,phone,email,instagram,segment,message,consent_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(newId('pl'), city!.id, i.business, i.contactName, i.phone, i.email ? normalizeEmail(i.email) : null, i.instagram, i.segment, i.message, t, t, t).run();
  return json({ ok: true });
}

type Ctx = { env: Env; request: Request; auth: Auth; url: URL };
type Row = { id: string; city: string; business: string; contact_name: string; phone: string; email: string | null; instagram: string | null; segment: string | null; message: string | null; status: string; created_at: number };

const LIST = `SELECT l.id,c.name city,l.business,l.contact_name,l.phone,l.email,l.instagram,l.segment,l.message,l.status,l.created_at
  FROM partner_leads l JOIN cities c ON c.id=l.city_id`;

export async function listPartnerLeads({ env, url }: Ctx) {
  const all = url.searchParams.get('all') === '1';
  const rows = await env.DB.prepare(`${LIST} ${all ? '' : "WHERE l.status<>'ARCHIVED'"} ORDER BY l.created_at DESC LIMIT 500`).all<Row>();
  return json({ leads: rows.results });
}

export async function setPartnerLeadStatus({ env, request, auth }: Ctx, id: string) {
  const i = await body(request, z.object({ status: z.enum(['NEW', 'CONTACTED', 'ARCHIVED']) }));
  const r = await env.DB.prepare('UPDATE partner_leads SET status=?,updated_at=? WHERE id=?').bind(i.status, now(), id).run();
  if (!r.meta.changes) fail(404, 'NOT_FOUND');
  await env.DB.batch([auditStmt(env.DB, auth.user.id, 'PARTNER_LEAD_STATUS', 'partner_lead', id, i)]);
  return json({ ok: true });
}

/** Apagar de vez (pedido do titular dos dados ou contato sem interesse). */
export async function deletePartnerLead({ env, auth }: Ctx, id: string) {
  const r = await env.DB.prepare('DELETE FROM partner_leads WHERE id=?').bind(id).run();
  if (!r.meta.changes) fail(404, 'NOT_FOUND');
  await env.DB.batch([auditStmt(env.DB, auth.user.id, 'PARTNER_LEAD_DELETED', 'partner_lead', id, {})]);
  return json({ ok: true });
}

const cell = (v: string | null) => `"${(v ?? '').replace(/"/g, '""').replace(/[\r\n]+/g, ' ')}"`;
export async function exportPartnerLeads({ env, auth }: Ctx) {
  const rows = await env.DB.prepare(`${LIST} ORDER BY l.created_at`).all<Row>();
  await env.DB.batch([auditStmt(env.DB, auth.user.id, 'PARTNER_LEADS_EXPORTED', 'partner_lead', '*', { n: rows.results.length })]);
  const head = 'cidade,estabelecimento,responsavel,whatsapp,email,instagram,segmento,mensagem,situacao,enviado_em';
  const csv = [head, ...rows.results.map(r => [r.city, r.business, r.contact_name, r.phone, r.email, r.instagram, r.segment, r.message, r.status].map(cell).join(',') + `,${new Date(r.created_at).toISOString()}`)].join('\r\n');
  return new Response(`\uFEFF${csv}\r\n`, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="interessados-parceria.csv"' } });
}
